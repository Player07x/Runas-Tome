/**
 * Apoio dos testes do núcleo (não entra no pacote): sorteio repetível, formatação sorteada e a simulação de edições
 * feitas no `.md` por fora do Tome (no Obsidian, num merge do git), a mesma da Prova 3 da fase 0.
 */
import { Fragment, type Mark, type Node } from "prosemirror-model"
import { esquema } from "./esquema"
import { projetar } from "./markdown/escrever"
import { lerMarkdown } from "./markdown/ler"
import { abrirPar, salvarPar } from "./par"
import { blocosDeTexto, textoDoBloco } from "./texto"

export type Sorteio = ReturnType<typeof sorteio>

/** Sorteio repetível (mulberry32). */
export function sorteio(semente: number) {
  let s = semente >>> 0
  const r = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  return { r, int: (n: number) => Math.floor(r() * n), um: <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)] }
}

/** Troca cada bloco de texto por `f(bloco)`. */
export function mapearBlocos(doc: Node, f: (bloco: Node, i: number) => Node): Node {
  let i = 0
  const andar = (no: Node): Node => {
    if (no.isTextblock) return f(no, i++)
    if (no.isLeaf) return no
    const filhos: Node[] = []
    no.forEach(c => filhos.push(andar(c)))
    return no.type.create(no.attrs, filhos, no.marks)
  }
  return andar(doc)
}

/** Põe a marca no trecho [de, ate) do bloco de texto. */
export function marcar(bloco: Node, de: number, ate: number, marca: Mark): Node {
  const meio: Node[] = []
  bloco.content.cut(de, ate).forEach(f => meio.push(f.mark(marca.addToSet(f.marks))))
  return bloco.copy(bloco.content.cut(0, de).append(Fragment.fromArray(meio)).append(bloco.content.cut(ate)))
}

export const comAttrs = (bloco: Node, attrs: Record<string, unknown>) => bloco.type.create({ ...bloco.attrs, ...attrs }, bloco.content, bloco.marks)

/** O documento sem os ids (para comparar o que se vê). */
export function semIds(no: Node): Node {
  if (no.isText) return no
  const filhos: Node[] = []
  no.forEach(f => filhos.push(semIds(f)))
  return no.type.create("id" in no.attrs ? { ...no.attrs, id: null } : no.attrs, filhos, no.marks)
}

/** Estilo de parágrafo em metade dos blocos e um trecho marcado em 70% dos que têm 3 palavras ou mais. */
export function formatarSorteado(doc: Node, rng: Sorteio): Node {
  const M = esquema.marks
  return mapearBlocos(doc, b => {
    let novo = rng.r() < 0.5 ? comAttrs(b, { estilo: rng.um(["Corpo", "Citação", "Abertura"]) }) : b
    const t = textoDoBloco(b)
    const palavras = [...t.matchAll(/\S+/g)]
    if (palavras.length >= 3 && rng.r() < 0.7) {
      const a = rng.int(palavras.length), z = Math.min(palavras.length - 1, a + rng.int(4))
      novo = marcar(novo, palavras[a].index!, palavras[z].index! + palavras[z][0].length, rng.um([M.sublinhado.create(), M.estilo_texto.create({ cor: rng.um(["ouro", "coral"]) })]))
    }
    return novo
  })
}

type Edicao = "trocar palavra" | "acrescentar frase" | "apagar palavra" | "apagar bloco" | "inserir bloco" | "mover bloco"
const EDICOES: Edicao[] = ["trocar palavra", "acrescentar frase", "apagar palavra", "apagar bloco", "inserir bloco", "mover bloco"]

export type Conferencia = {
  blocos: number
  /** Blocos que ninguém mexeu e que perderam ou mudaram de formatação (tem de ser 0). */
  intocadosPerderam: number
  /** Blocos apagados cuja formatação foi parar em outro bloco (tem de ser 0). */
  apagadosComFormatacao: number
  /** O texto do documento aberto difere do `.md` (tem de ser 0: o texto vem sempre do `.md`). */
  textoMudou: number
  mexidos: number
  mexidosPerderam: number
}

/**
 * Formata o capítulo por sorteio, salva o par, edita `quantos` blocos do `.md` salvo como alguém no Obsidian (troca,
 * acrescenta e apaga palavras; apaga, insere e move blocos), abre de novo com o auxiliar antigo e confere.
 * Só edita blocos de primeiro nível que são um bloco de texto só (parágrafos e títulos) com 3 palavras ou mais.
 */
export function editarPorFora(md: string, rng: Sorteio, quantos: number): Conferencia {
  const total: Conferencia = { blocos: 0, intocadosPerderam: 0, apagadosComFormatacao: 0, textoMudou: 0, mexidos: 0, mexidosPerderam: 0 }
  const aberto = abrirPar(md)
  const salvo = salvarPar(formatarSorteado(aberto.doc, rng), aberto.fonte, aberto.aux)
  const antes = abrirPar(salvo.md, salvo.aux).doc
  const porId = new Map(blocosDeTexto(antes).map(b => [b.attrs.id as string, b]))
  const vezes = new Map<string, number>()
  for (const b of blocosDeTexto(antes)) vezes.set(textoDoBloco(b), (vezes.get(textoDoBloco(b)) ?? 0) + 1)
  const lido = lerMarkdown(salvo.md)
  // o id de cada bloco de primeiro nível que é um bloco de texto só
  let k = 0
  const ids = blocosDeTexto(antes).map(b => b.attrs.id as string)
  let partes = lido.fonte.blocos.map(b => {
    const textos = b.nos.reduce((n, no) => n + (no.isTextblock ? 1 : blocosDeTexto(no).length), 0)
    // como na Prova 3, só se editam blocos com 3 palavras ou mais (num título de duas, trocar uma deixa pouco em comum)
    const id = b.nos.length === 1 && b.nos[0].isTextblock && (textoDoBloco(b.nos[0]).match(/\p{L}{3,}/gu)?.length ?? 0) >= 3 ? ids[k] : undefined
    k += textos
    return { md: b.fonte, sep: b.separador, id }
  })
  const mexidos = new Set<string>(), apagados = new Set<string>()
  for (let n = 0; n < quantos * 3 && mexidos.size + apagados.size < quantos; n++) {
    const i = rng.int(partes.length), p = partes[i], ed = rng.um(EDICOES)
    if (!p?.id || mexidos.has(p.id) || apagados.has(p.id)) continue
    const ws = [...p.md.matchAll(/\p{L}{3,}/gu)]
    if (ed === "trocar palavra" && ws.length) { const w = rng.um(ws); partes[i] = { ...p, md: p.md.slice(0, w.index) + "Xilofone" + p.md.slice(w.index! + w[0].length) }; mexidos.add(p.id) }
    if (ed === "acrescentar frase") { partes[i] = { ...p, md: p.md + " Uma frase nova entrou aqui." }; mexidos.add(p.id) }
    if (ed === "apagar palavra" && ws.length) { const w = rng.um(ws); partes[i] = { ...p, md: p.md.slice(0, w.index) + p.md.slice(w.index! + w[0].length).replace(/^ /, "") }; mexidos.add(p.id) }
    if (ed === "apagar bloco") { partes.splice(i, 1); apagados.add(p.id) }
    if (ed === "inserir bloco") partes.splice(i + 1, 0, { md: "Um parágrafo novo, escrito no Obsidian.", sep: "\n\n", id: undefined })
    if (ed === "mover bloco") { const [m] = partes.splice(i, 1); partes.splice(rng.int(partes.length + 1), 0, { ...m, sep: "\n\n" }) }
  }
  partes = partes.filter(p => p.md.trim())
  const editado = lido.fonte.frontmatter + partes.map((p, i) => (i ? (p.sep.includes("\n\n") ? p.sep : "\n\n") : "") + p.md).join("") + "\n"
  const r = abrirPar(editado, salvo.aux)
  if (!projetar(r.doc).eq(projetar(lerMarkdown(editado).doc))) total.textoMudou++
  const depois = new Map(blocosDeTexto(r.doc).map(b => [b.attrs.id as string, b]))
  for (const [id, velho] of porId) {
    total.blocos++
    const gemeo = (vezes.get(textoDoBloco(velho)) ?? 0) > 1
    const novo = depois.get(id)
    if (apagados.has(id)) { if (novo && !gemeo) total.apagadosComFormatacao++; continue }
    if (mexidos.has(id)) {
      total.mexidos++
      if (!novo || novo.attrs.estilo !== velho.attrs.estilo) total.mexidosPerderam++
      continue
    }
    if (gemeo) continue
    // o bloco que ninguém mexeu continua igual, com a mesma formatação
    if (!novo || !novo.eq(velho)) total.intocadosPerderam++
  }
  return total
}

export function somar(a: Conferencia, b: Conferencia): Conferencia {
  const out = { ...a }
  for (const k of Object.keys(b) as (keyof Conferencia)[]) out[k] += b[k]
  return out
}
