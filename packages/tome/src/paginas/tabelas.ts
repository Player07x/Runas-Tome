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
    // A coluna onde cada célula começa: a da grade, ou logo depois da anterior.
    const inicios = bloco.linhas.map(linha => {
      let proxima = 0
      return linha.celulas.map(celula => {
        const i = celula.coluna ?? proxima
        proxima = i + extensao(celula)
        return i
      })
    })
    const n = Math.max(0, ...bloco.linhas.flatMap((linha, r) => linha.celulas.map((celula, k) => inicios[r][k] + extensao(celula))))
    const minimo = Array<number>(n).fill(0), maximo = Array<number>(n).fill(0)
    const espaco = 2 * bloco.preenchimento
    // As células simples definem as prioridades antes de distribuir as que atravessam várias colunas.
    for (const simples of [true, false]) {
      for (const [r, linha] of bloco.linhas.entries()) {
        for (const [k, celula] of linha.celulas.entries()) {
          const span = extensao(celula), i = inicios[r][k]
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
    const xs = larguras.map((_v, i) => soma(larguras.slice(0, i)))
    const total = soma(larguras)

    const compostas = bloco.linhas.map((linha, r) => linha.celulas.map((celula, k) => {
      const i = inicios[r][k], w = soma(larguras.slice(i, i + extensao(celula)))
      return { w, x: xs[i] ?? total, texto: this.texto.empilhar(celula.blocos, (xs[i] ?? total) + bloco.preenchimento, Math.max(0, w - espaco)) }
    }))
    const descer = (r: number, celula: CelulaTabela) => Math.max(1, Math.min(Math.floor(celula.rowspan ?? 1), bloco.linhas.length - r))
    // A altura de cada linha vem das células que não descem; a que desce empurra a última linha que ocupa.
    const alturas = bloco.linhas.map((linha, r) => Math.max(espaco, ...linha.celulas.flatMap((celula, k) =>
      descer(r, celula) === 1 ? [compostas[r][k].texto.altura + espaco] : [])))
    const descendo = bloco.linhas.flatMap((linha, r) => linha.celulas.flatMap((celula, k) => {
      const rs = descer(r, celula)
      return rs > 1 ? [{ r, fim: r + rs, altura: compostas[r][k].texto.altura + espaco }] : []
    })).sort((a, b) => a.fim - b.fim)
    for (const d of descendo) {
      const falta = d.altura - soma(alturas.slice(d.r, d.fim))
      if (falta > 0) alturas[d.fim - 1] += falta
    }

    const linhas = bloco.linhas.map((linha, indice) => {
      let alcance = indice + 1
      const celulas = linha.celulas.map((celula, k) => {
        const rs = descer(indice, celula)
        alcance = Math.max(alcance, indice + rs)
        const { w, x, texto } = compostas[indice][k]
        return {
          celula, x, y: 0, largura: w, altura: soma(alturas.slice(indice, indice + rs)),
          linhas: texto.linhas.map(l => ({ ...l, y: l.y + bloco.preenchimento })),
        }
      })
      return { bloco, indice, repetida: false, x: 0, y: 0, largura: total, altura: alturas[indice], alcance, celulas }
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
