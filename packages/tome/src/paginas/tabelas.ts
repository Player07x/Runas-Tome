import { moverLinha, type CompositorDeTexto } from "./compor-texto"
import type { Medidor } from "./medir"
import type { BlocoTabela, BlocoTexto, CelulaTabela } from "./modelo"
import type { LinhaTabelaPosta } from "./resultado"

function medidaIntrinseca(bloco: BlocoTexto, medidor: Medidor): [number, number] {
  let minimo = 0, maximo = 0, palavra = 0, linha = 0
  for (const trecho of bloco.trechos) {
    if (trecho.rotulo !== undefined || trecho.largura !== undefined) {
      const largura = trecho.largura ?? medidor.largura(trecho.rotulo ?? "", trecho.fonte)
      palavra += largura
      linha += largura
      continue
    }
    const texto = bloco.texto.slice(trecho.de, trecho.ate)
    for (const parte of texto.match(/\n| +|[^ \n]+/g) ?? []) {
      if (parte === "\n") {
        maximo = Math.max(maximo, linha)
        minimo = Math.max(minimo, palavra)
        linha = palavra = 0
      } else {
        const largura = medidor.largura(parte, trecho.fonte)
        linha += largura
        if (parte.startsWith(" ")) {
          minimo = Math.max(minimo, palavra)
          palavra = 0
        } else palavra += largura
      }
    }
  }
  return [Math.max(minimo, palavra), Math.max(maximo, linha)]
}

const soma = (numeros: readonly number[]): number => numeros.reduce((a, b) => a + b, 0)
const extensao = (celula: CelulaTabela): number => Math.max(1, Math.floor(celula.colspan))

export class CompositorDeTabelas {
  private tamanhos = new WeakMap<BlocoTabela, Map<number, LinhaTabelaPosta[]>>()

  constructor(private texto: CompositorDeTexto, private medidor: Medidor) {}

  linhas(bloco: BlocoTabela, largura: number): LinhaTabelaPosta[] {
    let cache = this.tamanhos.get(bloco)
    if (!cache) { cache = new Map(); this.tamanhos.set(bloco, cache) }
    const existente = cache.get(largura)
    if (existente) return existente
    const n = Math.max(0, ...bloco.linhas.map(linha => soma(linha.celulas.map(extensao))))
    const minimo = Array<number>(n).fill(0), maximo = Array<number>(n).fill(0)
    const espaco = 2 * bloco.preenchimento
    // As células simples definem as prioridades antes de distribuir as que atravessam várias colunas.
    for (const simples of [true, false]) {
      for (const linha of bloco.linhas) {
        let i = 0
        for (const celula of linha.celulas) {
          const span = extensao(celula)
          if ((span === 1) === simples) {
            let min = 0, max = 0
            for (const paragrafo of celula.blocos) {
              const [a, b] = medidaIntrinseca(paragrafo, this.medidor)
              min = Math.max(min, a)
              max = Math.max(max, b)
            }
            const fim = i + span
            const minExtra = Math.max(0, min + espaco - soma(minimo.slice(i, fim))) / span
            const maxExtra = Math.max(0, max + espaco - soma(maximo.slice(i, fim))) / span
            for (let j = i; j < fim; j++) {
              minimo[j] += minExtra
              maximo[j] = Math.max(minimo[j], maximo[j] + maxExtra)
            }
          }
          i += span
        }
      }
    }
    const min = soma(minimo), max = soma(maximo)
    const alvo = bloco.larguraToda ? largura : Math.min(largura, max)
    const desejado = Math.max(0, alvo - min)
    const flex = max - min
    const larguras = minimo.map((v, i) => alvo < min
      ? v * alvo / min
      : v + (desejado <= flex && flex ? (maximo[i] - v) * desejado / flex : maximo[i] - v + (desejado - flex) / n))

    const linhas = bloco.linhas.map((linha, indice) => {
      let x = 0, i = 0, altura = espaco
      const celulas = linha.celulas.map(celula => {
        const fim = i + extensao(celula)
        const w = soma(larguras.slice(i, fim))
        const compostas = this.texto.empilhar(celula.blocos, x + bloco.preenchimento, Math.max(0, w - espaco))
        const posta = {
          celula, x, y: 0, largura: w, altura: 0,
          linhas: compostas.linhas.map(l => ({ ...l, y: l.y + bloco.preenchimento })),
        }
        altura = Math.max(altura, compostas.altura + espaco)
        i = fim
        x += w
        return posta
      })
      for (const celula of celulas) celula.altura = altura
      return { bloco, indice, repetida: false, x: 0, y: 0, largura: x, altura, celulas }
    })
    cache.set(largura, linhas)
    return linhas
  }
}

export function moverTabela(linha: LinhaTabelaPosta, x: number, y: number, repetida: boolean): LinhaTabelaPosta {
  return {
    ...linha, x, y, repetida,
    celulas: linha.celulas.map(celula => ({
      ...celula, x: celula.x + x, y,
      linhas: celula.linhas.map(l => ({ ...l, y: l.y + y, repetida, linha: moverLinha(l.linha, x) })),
    })),
  }
}
