/**
 * Prova 3: o arquivo auxiliar guarda a formatação que o Markdown não tem, presa ao texto por citação (o seletor de
 * citação da W3C Web Annotation: o trecho exato, um pedaço antes e um depois). Quando o .md muda fora do Tome,
 * `reancorar` reencontra cada bloco e cada trecho. O .md nunca é alterado aqui: ele é a fonte do texto.
 *
 * Cada bloco guarda o hash do texto (acha o bloco igual) e uma assinatura das palavras (acha o bloco editado). A
 * assinatura são os hashes das palavras distintas, os 64 menores: num bloco curto é o conjunto inteiro; num longo,
 * uma amostra que estima quanto dois blocos têm em comum. Ela não guarda o texto, só números.
 */
import { blocos } from "./texto"

export type Trecho = { exato: string; antes: string; depois: string; pos: number; estilo: Record<string, string> }
/** `n`: quantas palavras distintas o bloco tem; `palavras`: a assinatura, hashes em base 36 separados por espaço. */
export type BlocoAux = { id: string; hash: string; n: number; palavras: string; estilo?: string; trechos?: Trecho[] }
export type Auxiliar = { formato: "tome-auxiliar/1"; md: string; blocos: BlocoAux[] }
export type Perda = { bloco: string; motivo: "bloco apagado" | "trecho sumiu"; trecho?: string }
export type Reancorado = { aux: Auxiliar; perdas: Perda[]; iguais: number; movidos: number; refeitos: number; novos: number }

const CONTEXTO = 16
const K = 64
/** Para um bloco editado herdar a formatação, metade das palavras do menor dos dois tem de estar no outro. */
const MINIMO = 0.5

function fnv(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return h
}

/** FNV-1a de 32 bits: basta para saber se dois blocos têm o mesmo texto. */
export const hash = (s: string): string => fnv(s).toString(16).padStart(8, "0")

/** O texto de cada bloco, sem marcação: é a ele que a formatação se prende. */
export const textosDoMd = (md: string): string[] => blocos(md).map(b => b.texto)

type Assinatura = { n: number; h: number[] }

/** Os hashes de todas as palavras distintas do bloco, em ordem crescente. */
const palavrasDe = (texto: string): number[] => [...new Set((texto.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map(fnv))].sort((a, b) => a - b)

const guardar = (t: string) => { const h = palavrasDe(t); return { hash: hash(t), n: h.length, palavras: h.slice(0, K).map(x => x.toString(36)).join(" ") } }
const ler = (b: BlocoAux): Assinatura => ({ n: b.n, h: b.palavras ? b.palavras.split(" ").map(x => parseInt(x, 36)) : [] })

/**
 * Quanto dois blocos têm em comum, com cada palavra pesando pela raridade no capítulo: "muito difícil" aparece em
 * dezenas de blocos e quase não conta; o nome da perícia aparece em um e decide. Mede pelos dois lados: quanto do
 * bloco antigo sobrou no novo e quanto do novo veio do antigo. Assim um título curto que aparece dentro de um
 * parágrafo não ganha do próprio parágrafo, e um parágrafo que só ganhou uma frase no fim continua sendo ele.
 * `contido` (sobre o menor dos dois) decide se o par pode existir; `nota` (a média dos dois lados) escolhe entre
 * candidatos. Em blocos com mais de K palavras distintas a conta usa a amostra de baixo (os K menores hashes da união).
 */
function comum(a: Assinatura, b: Assinatura, peso: (h: number) => number): { contido: number; nota: number } {
  if (!a.n || !b.n) return { contido: 0, nota: 0 }
  const sa = new Set(a.h), sb = new Set(b.h)
  const base = a.n <= K && b.n <= K ? [...new Set([...a.h, ...b.h])] : [...new Set([...a.h, ...b.h])].sort((x, y) => x - y).slice(0, K)
  let ab = 0, pa = 0, pb = 0
  for (const x of base) {
    const w = peso(x), emA = sa.has(x), emB = sb.has(x)
    if (emA) pa += w
    if (emB) pb += w
    if (emA && emB) ab += w
  }
  if (!pa || !pb) return { contido: 0, nota: 0 }
  return { contido: ab / Math.min(pa, pb), nota: (ab / pa + ab / pb) / 2 }
}

export function citar(texto: string, ini: number, fim: number, estilo: Record<string, string>): Trecho {
  return { exato: texto.slice(ini, fim), antes: texto.slice(Math.max(0, ini - CONTEXTO), ini), depois: texto.slice(fim, fim + CONTEXTO), pos: ini, estilo }
}

export function criarAuxiliar(md: string, formatar: (texto: string, i: number) => Pick<BlocoAux, "estilo" | "trechos">): Auxiliar {
  const textos = textosDoMd(md)
  return { formato: "tome-auxiliar/1", md: hash(md), blocos: textos.map((t, i) => ({ id: `b${i + 1}`, ...guardar(t), ...formatar(t, i) })) }
}

/** Maior subsequência comum de dois vetores de hashes (blocos que ficaram no mesmo lugar relativo). */
function lcs(a: string[], b: string[]): [number, number][] {
  const n = a.length, m = b.length
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const out: [number, number][] = []
  let i = 0, j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push([i, j]); i++; j++ }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++
    else j++
  }
  return out
}

/** Quantos caracteres do fim de `a` batem com o fim de `b` (ou do começo, se `doComeco`). */
function bate(a: string, b: string, doComeco: boolean): number {
  let n = 0
  const max = Math.min(a.length, b.length)
  while (n < max && (doComeco ? a[n] === b[n] : a[a.length - 1 - n] === b[b.length - 1 - n])) n++
  return n
}

/** Todas as posições de `agulha` em `texto`. */
function posicoes(texto: string, agulha: string): number[] {
  const out: number[] = []
  for (let i = texto.indexOf(agulha); i >= 0; i = texto.indexOf(agulha, i + 1)) out.push(i)
  return out
}

/**
 * Acha o trecho no texto novo e devolve [início, fim]. Primeiro procura o texto exato: vale a ocorrência com mais
 * contexto igual, e no empate a mais perto da posição antiga. Se o texto exato sumiu (a edição caiu dentro do trecho),
 * procura o contexto: o que vinha antes e o que vinha depois continuam lá, e o trecho é o que ficou entre eles, como
 * num editor em que se troca uma palavra no meio de um negrito e o negrito continua.
 */
export function reachar(t: Trecho, texto: string): [number, number] | null {
  if (!t.exato) return null
  let melhor: number | null = null, nota = -1
  for (const i of posicoes(texto, t.exato)) {
    const antes = texto.slice(Math.max(0, i - CONTEXTO), i), depois = texto.slice(i + t.exato.length, i + t.exato.length + CONTEXTO)
    const n = bate(t.antes, antes, false) + bate(t.depois, depois, true) - Math.abs(i - t.pos) / 1e6
    if (n > nota) { nota = n; melhor = i }
  }
  if (melhor !== null) return [melhor, melhor + t.exato.length]
  // pelo contexto: pelo menos 8 caracteres de cada lado (ou a ponta do bloco, se o trecho estava nela)
  for (const lado of [CONTEXTO, 8]) {
    const antes = t.antes.slice(-lado), depois = t.depois.slice(0, lado)
    if ((antes && antes.length < Math.min(8, t.antes.length)) || (depois && depois.length < Math.min(8, t.depois.length))) continue
    const inicios = antes ? posicoes(texto, antes).map(i => i + antes.length) : t.pos === 0 ? [0] : []
    let achou: [number, number] | null = null, dist = Infinity
    for (const a of inicios) {
      const b = depois ? texto.indexOf(depois, a + 1) : texto.length
      if (b < 0 || b - a < 1 || b - a > 2 * t.exato.length + 24) continue
      const d = Math.abs(a - t.pos)
      if (d < dist) { dist = d; achou = [a, b] }
    }
    if (achou) return achou
  }
  return null
}

export function reancorar(aux: Auxiliar, novoMd: string): Reancorado {
  const novos = textosDoMd(novoMd)
  const hn = novos.map(hash), ha = aux.blocos.map(b => b.hash)
  const par = new Map<number, number>() // índice antigo → índice novo
  for (const [i, j] of lcs(ha, hn)) par.set(i, j)
  const usados = new Set(par.values())
  const iguais = par.size
  let movidos = 0, refeitos = 0
  // 1. blocos movidos: mesmo texto, fora da ordem
  for (let i = 0; i < ha.length; i++) {
    if (par.has(i)) continue
    const j = hn.findIndex((h, k) => h === ha[i] && !usados.has(k))
    if (j >= 0) { par.set(i, j); usados.add(j); movidos++ }
  }
  // 2. blocos editados: cada antigo sem par só concorre aos novos sem par entre os mesmos vizinhos (os que ficaram em
  //    ordem; um vizinho movido não serve de marco). Os pares saem da maior nota para a menor, para um bloco apagado
  //    não tomar o lugar do vizinho editado. Empate é dúvida, e na dúvida nenhum dos dois herda a formatação.
  const exatos = new Map(lcs(ha, hn))
  const todas = novos.map(palavrasDe)
  const sigNovos: Assinatura[] = todas.map(h => ({ n: h.length, h: h.slice(0, K) }))
  const df = new Map<number, number>()
  for (const hs of todas) for (const x of hs) df.set(x, (df.get(x) ?? 0) + 1)
  const peso = (x: number) => Math.log((novos.length + 1) / ((df.get(x) ?? 0) + 1)) + 0.1
  const pares: { i: number; j: number; nota: number }[] = []
  for (let i = 0; i < ha.length; i++) {
    if (par.has(i)) continue
    let lo = -1, hi = novos.length
    for (let k = i - 1; k >= 0; k--) if (exatos.has(k)) { lo = exatos.get(k)!; break }
    for (let k = i + 1; k < ha.length; k++) if (exatos.has(k)) { hi = exatos.get(k)!; break }
    const sig = ler(aux.blocos[i])
    for (let j = lo + 1; j < hi; j++) {
      if (usados.has(j)) continue
      const { contido, nota } = comum(sig, sigNovos[j], peso)
      if (contido >= MINIMO) pares.push({ i, j, nota })
    }
  }
  pares.sort((a, b) => b.nota - a.nota)
  const duvida = new Set<number>()
  for (const [k, p] of pares.entries()) {
    if (par.has(p.i) || usados.has(p.j) || duvida.has(p.i)) continue
    const rival = pares.slice(k + 1).find(q => q.nota > p.nota - 1e-9 && !par.has(q.i) && !usados.has(q.j) && !duvida.has(q.i) && (q.i === p.i) !== (q.j === p.j))
    if (rival) { duvida.add(p.i).add(rival.i); usados.add(p.j).add(rival.j); continue }
    par.set(p.i, p.j); usados.add(p.j); refeitos++
  }
  // 3. a formatação vai para o bloco novo; os trechos são procurados de novo se o texto mudou
  const perdas: Perda[] = []
  const porNovo = new Map<number, BlocoAux>()
  aux.blocos.forEach((b, i) => {
    const j = par.get(i)
    if (j === undefined) { perdas.push({ bloco: b.id, motivo: "bloco apagado" }); return }
    const texto = novos[j]
    const trechos: Trecho[] = []
    for (const t of b.trechos ?? []) {
      const p = b.hash === hn[j] ? [t.pos, t.pos + t.exato.length] : reachar(t, texto)
      if (p === null) perdas.push({ bloco: b.id, motivo: "trecho sumiu", trecho: t.exato })
      else trechos.push(citar(texto, p[0], p[1], t.estilo))
    }
    porNovo.set(j, { id: b.id, ...guardar(texto), ...(b.estilo ? { estilo: b.estilo } : {}), ...(trechos.length ? { trechos } : {}) })
  })
  let n = Math.max(0, ...aux.blocos.map(b => Number(b.id.slice(1)) || 0)), novosBlocos = 0
  const blocosAux = novos.map((t, j) => porNovo.get(j) ?? (novosBlocos++, { id: `b${++n}`, ...guardar(t) }))
  return { aux: { formato: aux.formato, md: hash(novoMd), blocos: blocosAux }, perdas, iguais, movidos, refeitos, novos: novosBlocos }
}
