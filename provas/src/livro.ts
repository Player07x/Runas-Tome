/**
 * O livro das provas 2 e 4: a página, o esquema do documento, os estilos de bloco, a paginação (em que página e
 * altura fica cada linha) e o livro de teste. O editor (editar.ts) e a impressão (imprimir.ts) usam os mesmos.
 */
import { Schema, type Node as PMNode } from "prosemirror-model"
import { type Fonte } from "./fontes"
import { blocos, type Bloco, type Run } from "./texto"
import { TEXTO_TESTE } from "./texto-teste"
import { comporBloco, type Linha } from "./compor"

// ---------- página (A5 a 96 dpi) ----------
export const PAG = { largura: 559, altura: 794, cima: 64, baixo: 72, esq: 60, dir: 60, vao: 24 }
export const COLUNA = PAG.largura - PAG.esq - PAG.dir
export const UTIL = PAG.altura - PAG.cima - PAG.baixo
export const absY = (pagina: number, y: number) => pagina * (PAG.altura + PAG.vao) + PAG.cima + y
// ---------- esquema ----------
export const schema = new Schema({
  nodes: {
    doc: { content: "block+ | grupo+" },
    grupo: {
      content: "block+",
      toDOM: () => ["div", { class: "grupo-pm" }, 0],
      parseDOM: [{ tag: "div.grupo-pm" }],
    },
    paragraph: {
      group: "block", content: "inline*", attrs: { tipo: { default: "paragrafo" } },
      toDOM: n => ["p", { "data-tipo": n.attrs.tipo }, 0], parseDOM: [{ tag: "p" }],
    },
    heading: {
      group: "block", content: "inline*", attrs: { level: { default: 1 } }, defining: true,
      toDOM: n => [`h${n.attrs.level}`, 0], parseDOM: [1, 2, 3].map(l => ({ tag: `h${l}`, attrs: { level: l } })),
    },
    text: { group: "inline" },
  },
  marks: {
    strong: { toDOM: () => ["strong", 0], parseDOM: [{ tag: "strong" }, { tag: "b" }] },
    em: { toDOM: () => ["em", 0], parseDOM: [{ tag: "em" }, { tag: "i" }] },
  },
})

// ---------- estilos de bloco ----------
export const CORPO: Fonte = { nome: "EB Garamond", familia: '"EB Garamond"', tamanho: 15, rica: true }
export type Estilo = { fonte: Fonte; lh: number; antes: number; depois: number; recuo: number; justificar: boolean; hifenizar: boolean; negrito: boolean }
export const ESTILOS: Record<string, Estilo> = {
  h1: { fonte: { ...CORPO, tamanho: 26 }, lh: 32, antes: 28, depois: 14, recuo: 0, justificar: false, hifenizar: false, negrito: true },
  h2: { fonte: { ...CORPO, tamanho: 20 }, lh: 26, antes: 20, depois: 8, recuo: 0, justificar: false, hifenizar: false, negrito: true },
  h3: { fonte: { ...CORPO, tamanho: 17 }, lh: 22, antes: 14, depois: 4, recuo: 0, justificar: false, hifenizar: false, negrito: true },
  paragrafo: { fonte: CORPO, lh: 21, antes: 0, depois: 0, recuo: 22, justificar: true, hifenizar: true, negrito: false },
  outro: { fonte: CORPO, lh: 21, antes: 4, depois: 4, recuo: 0, justificar: true, hifenizar: true, negrito: false },
}
export const estiloDe = (n: PMNode): Estilo =>
  n.type.name === "heading" ? ESTILOS[`h${Math.min(3, n.attrs.level)}`] : n.attrs.tipo === "paragrafo" ? ESTILOS.paragrafo : ESTILOS.outro

export function runsDe(n: PMNode, e: Estilo): Run[] {
  const out: Run[] = []
  n.forEach(c => out.push({ texto: c.text ?? "", negrito: e.negrito || c.marks.some(m => m.type.name === "strong"), italico: c.marks.some(m => m.type.name === "em") }))
  return out
}

const linhasCache = new WeakMap<PMNode, Linha[]>()
export function linhasDe(n: PMNode): Linha[] {
  let l = linhasCache.get(n)
  if (!l) {
    const e = estiloDe(n)
    l = comporBloco(runsDe(n, e), { fonte: e.fonte, largura: COLUNA, recuo: e.recuo, justificar: e.justificar, hifenizar: e.hifenizar })
    linhasCache.set(n, l)
  }
  return l
}

// ---------- paginação ----------
/** Onde o próximo bloco entra: página, altura já usada nela e se a página ainda está vazia. */
export type Lugar = { pagina: number; y: number; vazia: boolean }
export const INICIO: Lugar = { pagina: 0, y: 0, vazia: true }
export const mesmoLugar = (a: Lugar, b: Lugar) => a.pagina === b.pagina && a.y === b.y && a.vazia === b.vazia

/** Um bloco posto: página e altura de cada linha; `topo` e `altura`: a caixa do bloco na pilha de páginas. */
export type Posto = { node: PMNode; linhas: Linha[]; e: Estilo; entra: Lugar; sai: Lugar; pags: number[]; ys: number[]; topo: number; altura: number; dys: string }

export function colocar(node: PMNode, entra: Lugar): Posto {
  const e = estiloDe(node), linhas = linhasDe(node)
  let { pagina, y } = entra
  if (!entra.vazia) y += e.antes
  const pags: number[] = [], ys: number[] = []
  for (let k = 0; k < Math.max(1, linhas.length); k++) {
    if (y + e.lh > UTIL) { pagina++; y = 0 }
    pags.push(pagina); ys.push(y)
    y += e.lh
  }
  const topo = absY(pags[0], ys[0]), fim = absY(pags[pags.length - 1], ys[ys.length - 1]) + e.lh
  return { node, linhas, e, entra, sai: { pagina, y: y + e.depois, vazia: false }, pags, ys, topo, altura: fim - topo, dys: pags.map((p, k) => absY(p, ys[k]) - topo).join(",") }
}

/** As divisões da vista agrupam nós para o ProseMirror. A paginação continua bloco por bloco. */
export function percorrerBlocos(doc: PMNode, f: (no: PMNode, pos: number) => void): void {
  doc.forEach((no, pos) => {
    if (no.type === schema.nodes.grupo) no.forEach((filho, deslocamento) => f(filho, pos + 1 + deslocamento))
    else f(no, pos)
  })
}

/** Pagina o documento inteiro de uma vez (a impressão e a contagem de páginas). */
export function paginar(doc: PMNode): { postos: Posto[]; paginas: number } {
  const postos: Posto[] = []
  let lugar = INICIO
  percorrerBlocos(doc, n => { const b = colocar(n, lugar); postos.push(b); lugar = b.sai })
  return { postos, paginas: lugar.pagina + 1 }
}

// ---------- livro de teste ----------
export function noDe(b: Bloco): PMNode | null {
  const runs = b.runs.map(r => ({ ...r, texto: r.texto.replace(/\s+/g, " ") })).filter(r => r.texto)
  if (!runs.length) return null
  const textos = runs.map(r => schema.text(r.texto, [...(r.negrito ? [schema.marks.strong.create()] : []), ...(r.italico ? [schema.marks.em.create()] : [])]))
  return b.tipo === "titulo"
    ? schema.nodes.heading.create({ level: Math.min(3, b.nivel ?? 1) }, textos)
    : schema.nodes.paragraph.create({ tipo: b.tipo === "paragrafo" ? "paragrafo" : "outro" }, textos)
}

export async function livroDeTeste(paginasAlvo: number, usarDadosLocais = true): Promise<{ doc: PMNode; origem: string; copias: number }> {
  let arquivos: { arquivo: string; md: string }[] = []
  if (usarDadosLocais) {
    try { const r = await fetch("/dados/livros.json"); if (r.ok) arquivos = await r.json() } catch { /* sem dados */ }
  }
  const origem = arquivos.length ? `${arquivos.length} arquivos dos livros do cofre` : "texto de teste"
  if (!arquivos.length) arquivos = [{ arquivo: "teste.md", md: TEXTO_TESTE }]
  const bs = arquivos.flatMap(a => blocos(a.md))
  const um = paginar(schema.nodes.doc.create(null, bs.map(noDe).filter((n): n is PMNode => !!n))).paginas
  const copias = Math.max(1, Math.ceil(paginasAlvo / um))
  // cada cópia com nós novos: no ProseMirror cada bloco do documento é um objeto próprio
  const nos = Array.from({ length: copias }, () => bs.map(noDe).filter((n): n is PMNode => !!n)).flat()
  return { doc: schema.nodes.doc.create(null, nos), origem, copias }
}

