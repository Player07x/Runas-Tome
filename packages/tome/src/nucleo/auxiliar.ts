/**
 * O auxiliar guarda a formatação que o Markdown não tem, presa ao texto por citação (o seletor de citação da W3C Web
 * Annotation: o trecho exato, um pedaço antes e um depois). Quando o `.md` muda fora do Tome, `reancorar` reencontra
 * cada bloco e cada trecho. O texto vem sempre do `.md`: o auxiliar nunca muda texto (AGENTS.md, regra 4).
 *
 * Cada bloco guarda o hash do texto (acha o bloco igual) e uma assinatura das palavras (acha o bloco editado): os
 * hashes das palavras distintas, os 64 menores. Ela não guarda o texto, só números. O algoritmo é o da Prova 3 da fase 0
 * (docs/fase-0.md), com a regra dos parágrafos gêmeos aceita em 10/12/2026.
 */
import { Fragment, type Mark, type Node } from "prosemirror-model"
import { atributosAux, esquema, marcaAux } from "./esquema"
import { blocosDeTexto, fnv, hash, textoDoBloco } from "./texto"

export const FORMATO = "tome-auxiliar/1"

export type MarcaAux = { tipo: string; attrs?: Record<string, unknown> }
export type Trecho = { exato: string; antes: string; depois: string; pos: number; marcas: MarcaAux[] }
/** Atributos de um átomo (a volta do texto numa imagem), achado pelo tipo, pela chave (o endereço) e pela ordem. */
export type AtomoAux = { tipo: string; chave: string; ordem: number; attrs: Record<string, unknown> }
/** Atributos de quem contém o bloco (a célula da tabela), guardados no primeiro bloco de texto dele. */
export type ContemAux = { tipo: string; attrs: Record<string, unknown> }
/** `n`: quantas palavras distintas o bloco tem; `palavras`: a assinatura, hashes em base 36 separados por espaço. */
export type BlocoAux = {
  id: string
  hash: string
  n: number
  palavras: string
  attrs?: Record<string, unknown>
  contem?: ContemAux[]
  trechos?: Trecho[]
  atomos?: AtomoAux[]
}
/** O auxiliar de um capítulo. Chaves que esta versão não conhece são mantidas como estão. */
export type Auxiliar = { formato: typeof FORMATO; md: string; blocos: BlocoAux[]; [extra: string]: unknown }

export type Perda = {
  bloco: string
  motivo: "bloco apagado" | "trecho sumiu" | "gêmeos com formatação diferente"
  trecho?: string
}
export type Reancorado = { aux: Auxiliar; perdas: Perda[]; iguais: number; movidos: number; refeitos: number; novos: number }

const CONTEXTO = 16
const K = 64
/** Para um bloco editado herdar a formatação, metade das palavras do menor dos dois tem de estar no outro. */
const MINIMO = 0.5

// ---------- assinatura ----------

type Assinatura = { n: number; h: number[] }

/** Os hashes de todas as palavras distintas do bloco, em ordem crescente. */
const palavrasDe = (texto: string): number[] =>
  [...new Set((texto.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map(fnv))].sort((a, b) => a - b)

const assinar = (t: string) => {
  const h = palavrasDe(t)
  return { hash: hash(t), n: h.length, palavras: h.slice(0, K).map(x => x.toString(36)).join(" ") }
}
const ler = (b: BlocoAux): Assinatura => ({ n: b.n, h: b.palavras ? b.palavras.split(" ").map(x => parseInt(x, 36)) : [] })

/**
 * Quanto dois blocos têm em comum, com cada palavra pesando pela raridade no capítulo. Mede pelos dois lados: quanto do
 * bloco antigo sobrou no novo e quanto do novo veio do antigo. `contido` (sobre o menor dos dois) decide se o par pode
 * existir; `nota` (a média dos dois lados) escolhe entre candidatos.
 */
function comum(a: Assinatura, b: Assinatura, peso: (h: number) => number): { contido: number; nota: number } {
  if (!a.n || !b.n) return { contido: 0, nota: 0 }
  const sa = new Set(a.h), sb = new Set(b.h)
  const uniao = [...new Set([...a.h, ...b.h])]
  const base = a.n <= K && b.n <= K ? uniao : uniao.sort((x, y) => x - y).slice(0, K)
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

// ---------- trechos ----------

export function citar(texto: string, ini: number, fim: number, marcas: MarcaAux[]): Trecho {
  return { exato: texto.slice(ini, fim), antes: texto.slice(Math.max(0, ini - CONTEXTO), ini), depois: texto.slice(fim, fim + CONTEXTO), pos: ini, marcas }
}

function bate(a: string, b: string, doComeco: boolean): number {
  let n = 0
  const max = Math.min(a.length, b.length)
  while (n < max && (doComeco ? a[n] === b[n] : a[a.length - 1 - n] === b[b.length - 1 - n])) n++
  return n
}

function posicoes(texto: string, agulha: string): number[] {
  const out: number[] = []
  for (let i = texto.indexOf(agulha); i >= 0; i = texto.indexOf(agulha, i + 1)) out.push(i)
  return out
}

/**
 * Acha o trecho no texto novo. Primeiro o texto exato (vale a ocorrência com mais contexto igual e, no empate, a mais
 * perto da posição antiga); se ele sumiu, o contexto: o que ficou entre o antes e o depois, como num editor em que se
 * troca uma palavra no meio de um negrito e o negrito continua.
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

// ---------- do documento para o auxiliar ----------

const padrao = (no: Node, a: string) => no.type.spec.attrs?.[a]?.default ?? null
const igual = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y)

/** Os atributos do auxiliar que fogem do padrão. */
function attrsAux(no: Node): Record<string, unknown> | null {
  const out: Record<string, unknown> = {}
  for (const a of atributosAux(no.type.name)) if (!igual(no.attrs[a], padrao(no, a))) out[a] = no.attrs[a]
  return Object.keys(out).length ? out : null
}

const marcaParaAux = (m: Mark): MarcaAux => (Object.keys(m.attrs).length ? { tipo: m.type.name, attrs: { ...m.attrs } } : { tipo: m.type.name })

/** Trechos com marcas do auxiliar: cada intervalo contínuo de cada marca, juntando os de mesmo intervalo. */
function trechosDe(bloco: Node, texto: string): Trecho[] {
  const abertas = new Map<string, { marca: Mark; de: number }>()
  const intervalos: { de: number; ate: number; marca: Mark }[] = []
  let pos = 0
  const fechar = (chaveM: string, ate: number) => { const a = abertas.get(chaveM)!; intervalos.push({ de: a.de, ate, marca: a.marca }); abertas.delete(chaveM) }
  bloco.forEach(f => {
    const aqui = new Map(f.marks.filter(m => marcaAux(m.type.name)).map(m => [JSON.stringify(m.toJSON()), m] as const))
    for (const k of [...abertas.keys()]) if (!aqui.has(k)) fechar(k, pos)
    for (const [k, m] of aqui) if (!abertas.has(k)) abertas.set(k, { marca: m, de: pos })
    pos += f.nodeSize
  })
  for (const k of [...abertas.keys()]) fechar(k, pos)
  const porIntervalo = new Map<string, Trecho>()
  for (const iv of intervalos.sort((a, b) => a.de - b.de || a.ate - b.ate)) {
    const k = `${iv.de}:${iv.ate}`
    const t = porIntervalo.get(k) ?? citar(texto, iv.de, iv.ate, [])
    t.marcas.push(marcaParaAux(iv.marca))
    porIntervalo.set(k, t)
  }
  return [...porIntervalo.values()]
}

/** O endereço do átomo. Uma imagem embutida (a forma, em `data:`) entra pelo hash, para o auxiliar não repetir o SVG. */
function chaveAtomo(f: Node): string {
  const k = String(f.attrs.src ?? f.attrs.alvo ?? f.attrs.tex ?? "")
  return k.startsWith("data:") ? "data:" + hash(k) : k
}

function atomosDe(bloco: Node): AtomoAux[] {
  const out: AtomoAux[] = []
  const vistos = new Map<string, number>()
  bloco.forEach(f => {
    if (f.isText || !f.isAtom) return
    const k = `${f.type.name}\u0000${chaveAtomo(f)}`
    const ordem = vistos.get(k) ?? 0
    vistos.set(k, ordem + 1)
    const attrs = attrsAux(f)
    if (attrs) out.push({ tipo: f.type.name, chave: chaveAtomo(f), ordem, attrs })
  })
  return out
}

/** A formatação de cada bloco de texto e de quem o contém, na ordem dos blocos de texto do documento. */
export function formatacoes(doc: Node): { bloco: Node; contem: ContemAux[] }[] {
  const out: { bloco: Node; contem: ContemAux[] }[] = []
  // os atributos de quem contém vão no primeiro bloco de texto dentro dele
  const andar = (no: Node, acima: ContemAux[]) => {
    if (no.isTextblock) { out.push({ bloco: no, contem: acima }); return }
    const a = no.type.name === "doc" ? null : attrsAux(no)
    let pendentes = a ? [...acima, { tipo: no.type.name, attrs: a }] : acima
    no.forEach(f => {
      const antes = out.length
      andar(f, pendentes)
      if (out.length > antes) pendentes = []
    })
  }
  andar(doc, [])
  return out
}

/**
 * O bloco do auxiliar de um bloco de texto do documento. `texto` é o texto do bloco como o `.md` salvo o guarda; se
 * for diferente do texto do bloco (o Markdown não guardou algo igual), os trechos são procurados de novo nele.
 */
export function blocoAux(id: string, bloco: Node, contem: ContemAux[], texto = textoDoBloco(bloco)): BlocoAux {
  const b: BlocoAux = { id, ...assinar(texto) }
  const attrs = attrsAux(bloco)
  if (attrs) b.attrs = attrs
  if (contem.length) b.contem = contem
  const original = textoDoBloco(bloco)
  const trechos = trechosDe(bloco, original).flatMap(t => {
    if (original === texto) return [t]
    const p = reachar(t, texto)
    return p ? [citar(texto, p[0], p[1], t.marcas)] : []
  })
  if (trechos.length) b.trechos = trechos
  const atomos = atomosDe(bloco)
  if (atomos.length) b.atomos = atomos
  return b
}

/** Monta o auxiliar de um documento cujos blocos de texto já têm `id`, com o texto igual ao do `.md` salvo. */
export function criarAuxiliar(doc: Node, md: string, extra: Record<string, unknown> = {}): Auxiliar {
  return {
    ...extra,
    formato: FORMATO,
    md: hash(md),
    blocos: formatacoes(doc).map(({ bloco, contem }) => blocoAux(String(bloco.attrs.id), bloco, contem)),
  }
}

// ---------- do auxiliar para o documento ----------

const criarMarca = (m: MarcaAux): Mark | null => esquema.marks[m.tipo]?.create(m.attrs ?? null) ?? null

/** Põe a marca no intervalo [de, ate) do conteúdo de um bloco de texto. */
function marcar(bloco: Node, de: number, ate: number, marca: Mark): Fragment {
  if (!bloco.type.allowsMarkType(marca.type)) return bloco.content
  const out: Node[] = []
  let pos = 0
  bloco.forEach(f => {
    const fim = pos + f.nodeSize
    if (fim <= de || pos >= ate) out.push(f)
    else if (f.isText) {
      const a = Math.max(de, pos) - pos, b = Math.min(ate, fim) - pos
      if (a > 0) out.push(f.cut(0, a))
      out.push(f.cut(a, b).mark(marca.addToSet(f.marks)))
      if (b < f.text!.length) out.push(f.cut(b))
    } else out.push(f.mark(marca.addToSet(f.marks)))
    pos = fim
  })
  return Fragment.fromArray(out)
}

function aplicarBloco(bloco: Node, b: BlocoAux): Node {
  let no = bloco.type.create({ ...bloco.attrs, ...filtrar(bloco, b.attrs), id: b.id }, bloco.content, bloco.marks)
  for (const t of b.trechos ?? []) {
    for (const m of t.marcas) {
      const marca = criarMarca(m)
      if (marca) no = no.copy(marcar(no, t.pos, t.pos + t.exato.length, marca))
    }
  }
  if (b.atomos?.length) {
    const vistos = new Map<string, number>()
    const filhos: Node[] = []
    no.forEach(f => {
      if (f.isText || !f.isAtom) { filhos.push(f); return }
      const k = `${f.type.name}\u0000${chaveAtomo(f)}`
      const ordem = vistos.get(k) ?? 0
      vistos.set(k, ordem + 1)
      const a = b.atomos!.find(x => x.tipo === f.type.name && x.chave === chaveAtomo(f) && x.ordem === ordem)
      filhos.push(a ? f.type.create({ ...f.attrs, ...filtrar(f, a.attrs) }, f.content, f.marks) : f)
    })
    no = no.copy(Fragment.fromArray(filhos))
  }
  return no
}

/** Só os atributos que o tipo do nó tem e que vão para o auxiliar (um auxiliar estranho não muda o resto). */
function filtrar(no: Node, attrs: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (!attrs) return out
  for (const a of atributosAux(no.type.name)) if (a in attrs) out[a] = attrs[a]
  return out
}

/**
 * Aplica o auxiliar a um documento lido do `.md`. `blocos[i]` vale para o i-ésimo bloco de texto (use `reancorar`
 * antes, se o `.md` mudou).
 */
export function aplicarAuxiliar(doc: Node, blocos: BlocoAux[]): Node {
  let i = 0
  const andar = (no: Node): Node => {
    if (no.isTextblock) { const b = blocos[i++]; return b ? aplicarBloco(no, b) : no }
    if (no.isLeaf) return no
    const inicio = i
    const filhos: Node[] = []
    no.forEach(f => filhos.push(andar(f)))
    // os atributos de quem contém estão no primeiro bloco de texto dentro dele
    const c = i > inicio ? blocos[inicio]?.contem?.find(x => x.tipo === no.type.name) : undefined
    return no.type.create(c ? { ...no.attrs, ...filtrar(no, c.attrs) } : no.attrs, Fragment.fromArray(filhos), no.marks)
  }
  return andar(doc)
}

// ---------- reancorar ----------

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

/** A formatação de um bloco, sem o id e sem a assinatura: para saber se dois gêmeos estavam iguais. */
const formatacao = (b: BlocoAux) => JSON.stringify([b.attrs ?? null, b.contem ?? null, (b.trechos ?? []).map(t => [t.pos, t.exato, t.marcas]), b.atomos ?? null])

/**
 * Reencontra os blocos do auxiliar nos blocos de texto de um documento lido de um `.md` que mudou fora do Tome.
 * Devolve um auxiliar com um bloco para cada bloco de texto do documento, na mesma ordem.
 */
export function reancorar(aux: Auxiliar, doc: Node): Reancorado {
  const novosBlocos = blocosDeTexto(doc)
  const novos = novosBlocos.map(textoDoBloco)
  const hn = novos.map(hash), ha = aux.blocos.map(b => b.hash)
  const par = new Map<number, number>() // índice antigo → índice novo
  for (const [i, j] of lcs(ha, hn)) par.set(i, j)
  const usados = new Set(par.values())
  let movidos = 0, refeitos = 0
  // 1. blocos movidos: mesmo texto, fora da ordem
  for (let i = 0; i < ha.length; i++) {
    if (par.has(i)) continue
    const j = hn.findIndex((h, k) => h === ha[i] && !usados.has(k))
    if (j >= 0) { par.set(i, j); usados.add(j); movidos++ }
  }
  const perdas: Perda[] = []
  // 1b. gêmeos (blocos com o mesmo texto): se sobrou um número diferente dos dois lados, não dá para saber qual foi
  //     apagado ou criado. Se os gêmeos tinham a mesma formatação, tanto faz; se não, eles perdem a formatação e o
  //     Tome avisa (decisão de 10/12/2026).
  const semFormatacao = new Set<number>() // índices novos que ficam sem a formatação
  const grupos = new Map<string, number[]>()
  ha.forEach((h, i) => grupos.set(h, [...(grupos.get(h) ?? []), i]))
  for (const [h, antigos] of grupos) {
    const qtdNovos = hn.filter(x => x === h).length
    if ((antigos.length < 2 && qtdNovos < 2) || antigos.length === qtdNovos) continue
    if (new Set(antigos.map(i => formatacao(aux.blocos[i]))).size === 1) continue
    for (const i of antigos) {
      const j = par.get(i)
      if (j === undefined) continue
      semFormatacao.add(j)
      perdas.push({ bloco: aux.blocos[i].id, motivo: "gêmeos com formatação diferente" })
    }
  }
  const iguais = par.size - movidos
  // 2. blocos editados: cada antigo sem par só concorre aos novos sem par entre os mesmos vizinhos. Os pares saem da
  //    maior nota para a menor; empate é dúvida, e na dúvida nenhum dos dois herda a formatação.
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
  // 3. a formatação vai para o bloco novo; os trechos e os átomos são procurados de novo se o texto mudou
  const porNovo = new Map<number, BlocoAux>()
  aux.blocos.forEach((b, i) => {
    const j = par.get(i)
    if (j === undefined) { perdas.push({ bloco: b.id, motivo: "bloco apagado" }); return }
    const texto = novos[j]
    const novo: BlocoAux = { id: b.id, ...assinar(texto) }
    if (semFormatacao.has(j)) { porNovo.set(j, novo); return }
    if (b.attrs) novo.attrs = b.attrs
    if (b.contem) novo.contem = b.contem
    const trechos: Trecho[] = []
    for (const t of b.trechos ?? []) {
      const p = b.hash === hn[j] ? [t.pos, t.pos + t.exato.length] : reachar(t, texto)
      if (p === null) perdas.push({ bloco: b.id, motivo: "trecho sumiu", trecho: t.exato })
      else trechos.push(citar(texto, p[0], p[1], t.marcas))
    }
    if (trechos.length) novo.trechos = trechos
    const atomos: AtomoAux[] = []
    const presentes = new Map<string, number>()
    novosBlocos[j].forEach(f => { if (!f.isText && f.isAtom) { const k = `${f.type.name}\u0000${chaveAtomo(f)}`; presentes.set(k, (presentes.get(k) ?? 0) + 1) } })
    for (const a of b.atomos ?? []) {
      if ((presentes.get(`${a.tipo}\u0000${a.chave}`) ?? 0) > a.ordem) atomos.push(a)
      else perdas.push({ bloco: b.id, motivo: "trecho sumiu", trecho: a.chave })
    }
    if (atomos.length) novo.atomos = atomos
    porNovo.set(j, novo)
  })
  let n = Math.max(0, ...aux.blocos.map(b => Number(b.id.slice(1)) || 0)), criados = 0
  const blocos = novos.map((t, j) => porNovo.get(j) ?? (criados++, { id: `b${++n}`, ...assinar(t) }))
  const { formato: _f, md: _m, blocos: _b, ...extra } = aux
  return { aux: { ...extra, formato: FORMATO, md: aux.md, blocos }, perdas, iguais, movidos, refeitos, novos: criados }
}
