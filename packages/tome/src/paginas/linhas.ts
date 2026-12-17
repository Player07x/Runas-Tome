/**
 * Quebrar um parágrafo em linhas. O Tome decide cada quebra (a meta da fase 0, ponto 1): a tela e o PDF pintam as
 * mesmas linhas, e nenhuma linha pintada passa da largura que recebeu.
 *
 * Primeiro o parágrafo é analisado uma vez (onde pode quebrar e quanto mede cada pedaço); depois as linhas saem uma
 * a uma, cada uma com a sua largura. Larguras diferentes por linha são o texto em volta de uma imagem e a capitular.
 * A escolha é a do navegador: cada linha leva o máximo que cabe (primeiro que cabe), com hífen onde a palavra deixa.
 */
import type { VisualImagem } from "../nucleo/imagens"
import type { Hifenizador } from "./hifenizar"
import type { Medidor } from "./medir"

/** Um átomo do documento (imagem, nota, fórmula) ocupa uma posição; no texto do bloco ele é este caractere. */
export const ATOMO = "￼"

export type Alinhamento = "esquerda" | "centro" | "direita" | "justificado"

/**
 * Um trecho do bloco com uma fonte só. Os trechos cobrem o texto do bloco, em ordem e sem buraco. Um átomo tem
 * `rotulo` (o que se pinta, como o número da nota) ou `largura` (uma imagem na linha).
 */
export type Trecho = {
  de: number
  ate: number
  fonte: string
  /** Para quem pinta: as marcas do trecho (negrito, link…), a cor e o deslocamento da linha de base. */
  marcas?: readonly string[]
  cor?: string | null
  deslocamento?: number
  rotulo?: string
  largura?: number
  imagem?: { src: string; alt: string; altura: number; visual?: VisualImagem | null; quadro?: { largura: number; altura: number } }
  /** Átomo grudado na palavra de antes (a chamada de nota): não abre quebra antes dele. */
  colado?: boolean
}

export type Capitular = { linhas: number; fonte: string; largura: number }

export type Paragrafo = {
  texto: string
  trechos: readonly Trecho[]
  alinhamento: Alinhamento
  hifenizar: boolean
  /** Recuo da primeira linha, em px. */
  recuo: number
  capitular?: Capitular | null
}

/** Onde a linha `k` do parágrafo pode ir: começo (relativo à coluna) e largura. */
export type Faixa = { x: number; largura: number }

/** Um pedaço de uma linha com uma fonte só. `x` é relativo à coluna; `largura`, o que se vê (sem espaços do fim). */
export type Peca = { de: number; ate: number; texto: string; x: number; largura: number; trecho: number; hifen: boolean; capitular?: boolean }

export type Fim = "espaco" | "hifen" | "explicito" | "forcada" | "fim" | "emergencia"

export type Linha = {
  /** Índice da linha no parágrafo. */
  k: number
  de: number
  ate: number
  /** A faixa que a linha recebeu. */
  x: number
  largura: number
  /** Largura do que se vê, sem justificar. */
  natural: number
  /** Espaço somado a cada espaço da linha para justificar (CSS `word-spacing`). */
  extra: number
  pecas: Peca[]
  fim: Fim
}

// Tipos de pedaço e de quebra (arrays tipados: um livro tem centenas de milhares de pedaços).
const TEXTO = 0, ESPACO = 1, ATOM = 2, QUEBRA = 3
const NAO = 0, Q_ESPACO = 1, Q_HIFEN = 2, Q_EXPLICITO = 3, Q_FORCADA = 4
const NOME_DA_QUEBRA: Fim[] = ["fim", "espaco", "hifen", "explicito", "forcada"]
const FOLGA = 0.01

export type Analise = {
  n: number
  de: Int32Array
  ate: Int32Array
  trecho: Int32Array
  tipo: Uint8Array
  w: Float64Array
  /** Quebra permitida depois do pedaço. */
  quebra: Uint8Array
  /** Pedaço que começa em cada posição do texto (-1 se nenhum). */
  inicio: Int32Array
}

const HIFENS = new Set(["-", "‐", "–", "—", "/"])
const LETRA = /\p{L}/u
const GRAFEMAS = new Intl.Segmenter("pt-BR", { granularity: "grapheme" })
const semHifenDiscreto = (texto: string): string => texto.replace(/\u00ad/g, "")

/** Onde o parágrafo pode quebrar e quanto mede cada pedaço entre duas quebras. */
export function analisar(p: Paragrafo, medidor: Medidor, hifenizador: Hifenizador | null): Analise {
  const t = p.texto, len = t.length
  // quebra[pos]: tipo de quebra permitida antes do caractere `pos`
  const op = new Uint8Array(len + 1)
  const atomo = new Uint8Array(len)
  const colado = new Uint8Array(len)
  for (const tr of p.trechos) if (tr.rotulo !== undefined || tr.largura !== undefined) for (let i = tr.de; i < tr.ate; i++) { atomo[i] = 1; if (tr.colado) colado[i] = 1 }
  for (let i = 0; i < len; i++) {
    const c = t[i]
    if (c === "\n" && !atomo[i]) { op[i + 1] = Q_FORCADA; continue }
    if (c === "\u00ad") op[i + 1] = Q_HIFEN
    if (c === " " && i + 1 < len && t[i + 1] !== " " && !op[i + 1]) op[i + 1] = Q_ESPACO
    if (atomo[i]) {
      if (!colado[i] && i > 0 && t[i - 1] !== " " && !op[i]) op[i] = Q_EXPLICITO
      if (i + 1 < len && t[i + 1] !== " " && !colado[i + 1] && !op[i + 1]) op[i + 1] = Q_EXPLICITO
    } else if (HIFENS.has(c) && i > 0 && i + 1 < len && LETRA.test(t[i - 1]) && LETRA.test(t[i + 1]) && !op[i + 1]) op[i + 1] = Q_EXPLICITO
  }
  if (p.hifenizar && hifenizador) {
    for (const m of t.matchAll(/\p{L}+/gu)) {
      const ini = m.index ?? 0
      for (const k of hifenizador(m[0])) if (!op[ini + k]) op[ini + k] = Q_HIFEN
    }
  }
  // pedaços: cortes nas quebras, nas pontas dos trechos e entre espaço e texto
  const de: number[] = [], ate: number[] = [], trecho: number[] = [], tipo: number[] = [], w: number[] = [], quebra: number[] = []
  const inicio = new Int32Array(len + 1).fill(-1)
  p.trechos.forEach((tr, ti) => {
    if (tr.rotulo !== undefined || tr.largura !== undefined) {
      for (let i = tr.de; i < tr.ate; i++) {
        inicio[i] = de.length
        de.push(i); ate.push(i + 1); trecho.push(ti); tipo.push(ATOM)
        w.push(tr.largura ?? medidor.largura(tr.rotulo ?? "", tr.fonte)); quebra.push(op[i + 1])
      }
      return
    }
    let i = tr.de
    while (i < tr.ate) {
      const c = t[i]
      const cls = c === "\n" ? QUEBRA : c === " " ? ESPACO : TEXTO
      let j = i + 1
      if (cls === ESPACO) while (j < tr.ate && t[j] === " " && !op[j]) j++
      else if (cls === TEXTO) while (j < tr.ate && t[j] !== " " && t[j] !== "\n" && !op[j]) j++
      inicio[i] = de.length
      de.push(i); ate.push(j); trecho.push(ti); tipo.push(cls)
      w.push(cls === QUEBRA ? 0 : medidor.largura(semHifenDiscreto(t.slice(i, j)), tr.fonte)); quebra.push(op[j])
      i = j
    }
  })
  return {
    n: de.length, de: Int32Array.from(de), ate: Int32Array.from(ate), trecho: Int32Array.from(trecho),
    tipo: Uint8Array.from(tipo), w: Float64Array.from(w), quebra: Uint8Array.from(quebra), inicio,
  }
}

const contarEspacos = (s: string) => { let n = 0; for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 32) n++; return n }

/**
 * As linhas do parágrafo a partir da posição `de` (a linha `k0`), cada uma na faixa que `faixa(k)` der. Para em
 * `limite` linhas, se houver.
 */
export function quebrar(p: Paragrafo, a: Analise, medidor: Medidor, faixa: (k: number) => Faixa, de = 0, k0 = 0, limite = Infinity): Linha[] {
  const len = p.texto.length
  const out: Linha[] = []
  const cap = p.capitular && p.texto.length > 0 ? p.capitular : null
  if (len === 0) {
    const f = faixa(k0)
    return [{ k: k0, de: 0, ate: 0, x: f.x, largura: f.largura, natural: 0, extra: 0, pecas: [], fim: "fim" }]
  }
  const fimDaCapitular = cap ? GRAFEMAS.segment(p.texto).containing(0)?.segment.length ?? 1 : 0
  let pos = de, k = k0
  while (pos < len && out.length < limite) {
    const f = faixa(k)
    // a capitular ocupa o primeiro caractere e as primeiras linhas
    const comCap = cap && k < cap.linhas
    const ini = cap && pos === 0 ? fimDaCapitular : pos
    const recuo = (k === 0 && pos === 0 ? p.recuo : 0) + (comCap ? cap.largura : 0)
    const max = f.largura - recuo
    let linha = ini === len
      ? pecasDe(p, medidor, ini, ini, "fim")
      : montar(p, a, medidor, ini, max)
    // a medida do pedaço inteiro manda: se a soma das palavras enganou, a linha volta uma quebra
    for (let tentativa = 0; tentativa < 3 && linha.natural > max + 0.5 && linha.fim !== "emergencia"; tentativa++) linha = montar(p, a, medidor, ini, max - (linha.natural - max) - FOLGA * 10)
    const pecas = linha.pecas
    if (cap && pos === 0) pecas.unshift({ de: 0, ate: fimDaCapitular, texto: p.texto.slice(0, fimDaCapitular), x: 0, largura: cap.largura, trecho: trechoEm(p, 0), hifen: false, capitular: true })
    // alinhamento e justificação
    const sobra = max - linha.natural
    const ultima = linha.fim === "fim" || linha.fim === "forcada"
    let extra = 0, dx = 0
    if (p.alinhamento === "justificado" && !ultima) {
      const espacos = pecas.reduce((s, pc) => s + (pc.capitular ? 0 : contarEspacos(pc.texto.slice(0, visivelAte(pc, linha.visivel) - pc.de))), 0)
      if (espacos) extra = Math.max(-0.5, sobra / espacos)
    } else if (p.alinhamento === "centro") dx = Math.max(0, sobra / 2)
    else if (p.alinhamento === "direita") dx = Math.max(0, sobra)
    let x = f.x + recuo + dx
    for (const pc of pecas) {
      if (pc.capitular) { pc.x = f.x; continue }
      pc.x = x
      const vis = visivelAte(pc, linha.visivel) - pc.de
      x += pc.largura + (extra ? contarEspacos(pc.texto.slice(0, vis)) * extra : 0)
    }
    out.push({ k, de: pos, ate: linha.ate, x: f.x, largura: f.largura, natural: linha.natural + recuo, extra, pecas, fim: linha.fim })
    pos = linha.ate
    k++
  }
  return out
}

const visivelAte = (pc: Peca, visivel: number) => Math.max(pc.de, Math.min(pc.ate, visivel))

function trechoEm(p: Paragrafo, pos: number): number {
  for (let i = 0; i < p.trechos.length; i++) if (pos >= p.trechos[i].de && pos < p.trechos[i].ate) return i
  return 0
}

/** Uma linha a partir de `ini` com no máximo `max` px: até onde vai, o que se vê e as peças medidas inteiras. */
function montar(p: Paragrafo, a: Analise, medidor: Medidor, ini: number, max: number): { ate: number; visivel: number; natural: number; pecas: Peca[]; fim: Fim } {
  const len = p.texto.length
  let j = a.inicio[ini]
  if (j < 0) { // a linha começa no meio de um pedaço (só na quebra de emergência): acha o pedaço
    j = 0
    while (j < a.n && a.ate[j] <= ini) j++
  }
  let acc = 0, fimEspacos = 0, melhor = -1, tipoMelhor = NAO
  const parcial = a.de[j] < ini
  for (let i = j; i < a.n; i++) {
    const largura = i === j && parcial ? medidor.largura(semHifenDiscreto(p.texto.slice(ini, a.ate[i])), p.trechos[a.trecho[i]].fonte) : a.w[i]
    if (a.tipo[i] === ESPACO) fimEspacos += largura
    else fimEspacos = 0
    acc += largura
    const visivel = acc - fimEspacos
    const q = a.quebra[i], ultimo = i === a.n - 1
    if (q || ultimo) {
      const hifen = q === Q_HIFEN ? medidor.largura("-", p.trechos[a.trecho[i]].fonte) : 0
      if (visivel + hifen <= max + FOLGA) { melhor = i; tipoMelhor = ultimo && !q ? NAO : q }
      if (q === Q_FORCADA) break
    }
    if (visivel > max + FOLGA && melhor >= 0) break
  }
  if (melhor < 0) return emergencia(p, a, medidor, ini, j, max)
  const ate = melhor + 1 < a.n ? a.de[melhor + 1] : len
  return pecasDe(p, medidor, ini, ate, NOME_DA_QUEBRA[tipoMelhor])
}

/** Nenhuma quebra cabe (uma palavra mais larga que a coluna): parte onde der, ao menos um caractere. */
function emergencia(p: Paragrafo, a: Analise, medidor: Medidor, ini: number, j: number, max: number) {
  if (a.tipo[j] === ATOM) return pecasDe(p, medidor, ini, ini + 1, "emergencia")
  const fonte = p.trechos[a.trecho[j]].fonte
  const segmentos = GRAFEMAS.segment(p.texto)
  const proximo = (pos: number): number => {
    const item = segmentos.containing(pos)
    return item ? item.index + item.segment.length : pos + 1
  }
  let fim = proximo(ini)
  while (fim < a.ate[j]) {
    const ate = proximo(fim)
    if (medidor.largura(semHifenDiscreto(p.texto.slice(ini, ate)), fonte) > max + FOLGA) break
    fim = ate
  }
  return pecasDe(p, medidor, ini, fim, "emergencia")
}

/** As peças de [ini, ate), uma por trecho, medidas inteiras (o que o navegador desenha). */
function pecasDe(p: Paragrafo, medidor: Medidor, ini: number, ate: number, fim: Fim) {
  const t = p.texto
  // o que se vê: sem os espaços e a quebra forçada do fim
  let visivel = ate
  while (visivel > ini && (t[visivel - 1] === " " || (t[visivel - 1] === "\n" && fim === "forcada"))) visivel--
  const pecas: Peca[] = []
  let natural = 0
  p.trechos.forEach((tr, ti) => {
    const de = Math.max(ini, tr.de), fimTr = Math.min(ate, tr.ate)
    if (fimTr <= de) return
    const vis = Math.min(fimTr, visivel)
    let largura = 0
    if (vis > de) largura = tr.largura ?? medidor.largura(tr.rotulo ?? semHifenDiscreto(t.slice(de, vis)), tr.fonte)
    natural += largura
    pecas.push({ de, ate: fimTr, texto: t.slice(de, fimTr), x: 0, largura, trecho: ti, hifen: false })
  })
  if (fim === "hifen") {
    const u = [...pecas].reverse().find(pc => pc.largura > 0)
    if (u) { const h = medidor.largura("-", p.trechos[u.trecho].fonte); u.largura += h; u.hifen = true; natural += h }
  }
  return { ate, visivel, natural, pecas, fim }
}
