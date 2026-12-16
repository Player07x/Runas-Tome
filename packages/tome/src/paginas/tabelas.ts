import { moverLinha, type CompositorDeTexto } from "./compor-texto"
import type { Medidor } from "./medir"
import type { BlocoTabela, BlocoTexto, CelulaTabela } from "./modelo"
import type { CelulaPosta, LinhaTabelaPosta } from "./resultado"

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
    // Larguras escolhidas (arrastando a divisa ou distribuindo): frações da largura inteira, sem medir o conteúdo.
    const larguras = bloco.larguras?.length === n ? bloco.larguras.map(f => f * largura) : minimo.map((v, i) => alvo < min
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
        const altura = soma(alturas.slice(indice, indice + rs))
        // Alinhamento vertical: a sobra da célula vai para cima (base) ou se divide (meio).
        const sobra = Math.max(0, altura - texto.altura - espaco)
        const desce = bloco.preenchimento + (celula.vertical === "base" ? sobra : celula.vertical === "meio" ? sobra / 2 : 0)
        return { celula, x, y: 0, largura: w, altura, linhas: texto.linhas.map(l => ({ ...l, y: l.y + desce })) }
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

/** As cores do papel que a aparência usa: quem pinta (o editor ou a página pronta) diz quais são as suas. */
export type TonsDaTabela = { linha: string; faixa: string; destaque: string }
/** Cada lado: a cor da borda, ou null sem borda. `fundo`: a cor de fundo, ou null. */
export type AparenciaCelula = { fundo: string | null; cima: string | null; baixo: string | null; esquerda: string | null; direita: string | null }

/**
 * Como a célula aparece: o estilo da tabela dá as bordas e o fundo, e o que foi escolhido na própria célula vem por
 * cima. Uma divisa entre duas células aparece se qualquer uma das duas a tiver (os comandos de borda mudam as duas).
 */
export function aparenciaDaCelula(linha: LinhaTabelaPosta, celula: CelulaPosta, tons: TonsDaTabela): AparenciaCelula {
  const b = linha.bloco, c = celula.celula
  const corDaLinha = b.borda ?? tons.linha
  const estilo = b.semBordas ? "sem-bordas" : b.estilo ?? (b.listrada ? "listrada" : "grade")
  const horizontal = estilo !== "sem-bordas", vertical = estilo !== "sem-bordas" && estilo !== "simples"
  const lado = (escolhido: boolean | string | undefined, padrao: boolean) =>
    escolhido === undefined ? (padrao ? corDaLinha : null) : escolhido === false ? null : escolhido === true ? corDaLinha : escolhido
  const corpo = linha.indice - b.cabecalhos
  const fundoDoEstilo = estilo === "destaque" && c.cabecalho ? tons.destaque : estilo === "listrada" && !c.cabecalho && corpo % 2 === 0 ? tons.faixa : null
  return {
    fundo: c.fundo ?? fundoDoEstilo,
    cima: lado(c.bordas?.cima, horizontal), baixo: lado(c.bordas?.baixo, horizontal),
    esquerda: lado(c.bordas?.esquerda, vertical), direita: lado(c.bordas?.direita, vertical),
  }
}
