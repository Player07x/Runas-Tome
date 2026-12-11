/** Sumário e referências cruzadas. */
import type { Node } from "prosemirror-model"
import { NodeSelection, type Command, type EditorState } from "prosemirror-state"
import { inserirBloco } from "./comandos"

/** Põe um sumário dos títulos do capítulo no cursor (o bloco ```` ```table-of-contents ```` do `.md`). */
export const inserirSumario: Command = (estado, dispatch) => {
  const feito = inserirBloco(estado, estado.schema.nodes.sumario.create())
  if (!feito) return false
  dispatch?.(feito.tr.setSelection(NodeSelection.create(feito.tr.doc, feito.inicio)).scrollIntoView())
  return true
}

export type Mostrar = "titulo" | "pagina" | "ambos"
export type Destino = { pos: number; texto: string; nivel: number | null; ancora: string | null }

/** Os lugares do capítulo a que uma referência pode levar: os títulos e os blocos com âncora (`^id`), em ordem. */
export function listarDestinos(estado: EditorState): Destino[] {
  const lista: Destino[] = []
  estado.doc.descendants((no, pos) => {
    if (no.type.name === "nota") return false
    if (!no.isTextblock) return true
    const ancora = (no.attrs.ancora as string | null) || null
    if (no.type.name === "titulo" || ancora) lista.push({ pos, texto: no.textContent, nivel: no.type.name === "titulo" ? Number(no.attrs.nivel) || 1 : null, ancora })
    return false
  })
  return lista
}

const normal = (s: string) => s.replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-BR")

function novaAncora(estado: EditorState): string {
  const usadas = new Set<string>()
  estado.doc.descendants(no => { if (no.attrs.ancora) usadas.add(String(no.attrs.ancora)); return !no.isTextblock })
  let id: string
  do id = "ref-" + Math.random().toString(36).slice(2, 8)
  while (usadas.has(id))
  return id
}

/**
 * Põe no cursor uma referência ao destino. Um título vira `[[#Título]]` quando o nome o acha sem engano; senão (nome
 * repetido, ou com `#`, `|`, `^`, `[` ou `]`), o título ganha uma âncora e a referência vira `[[#^id]]`.
 */
export function inserirReferencia(destino: Destino, mostrar: Mostrar): Command {
  return (estado, dispatch) => {
    const { referencia } = estado.schema.nodes
    const no = estado.doc.nodeAt(destino.pos)
    if (!no?.isTextblock || no.textContent !== destino.texto) return false
    const { $from } = estado.selection
    if (!$from.parent.inlineContent || !$from.parent.canReplaceWith($from.index(), $from.index(), referencia)) return false
    if (!dispatch) return true
    const tr = estado.tr
    let alvo: string
    const ancora = (no.attrs.ancora as string | null) || null
    const repetido = listarDestinos(estado).some(d => d.pos !== destino.pos && d.nivel !== null && normal(d.texto) === normal(no.textContent))
    if (no.type.name === "titulo" && !ancora && !repetido && no.textContent.trim() && !/[#|^[\]]/.test(no.textContent)) alvo = "#" + no.textContent.trim()
    else {
      const id = ancora ?? novaAncora(estado)
      if (!ancora) tr.setNodeAttribute(destino.pos, "ancora", id)
      alvo = "#^" + id
    }
    tr.replaceSelectionWith(referencia.create({ alvo, mostrar: mostrar === "titulo" ? null : mostrar }), true)
    dispatch(tr.scrollIntoView())
    return true
  }
}

/** A referência selecionada ou encostada no cursor. */
function referenciaNoCursor(estado: EditorState): { no: Node; pos: number } | undefined {
  const sel = estado.selection
  if (sel instanceof NodeSelection) return sel.node.type.name === "referencia" ? { no: sel.node, pos: sel.from } : undefined
  const { $from } = sel
  if ($from.nodeBefore?.type.name === "referencia") return { no: $from.nodeBefore, pos: $from.pos - $from.nodeBefore.nodeSize }
  if ($from.nodeAfter?.type.name === "referencia") return { no: $from.nodeAfter, pos: $from.pos }
}

export function mostrarReferencia(mostrar: Mostrar): Command {
  return (estado, dispatch) => {
    const r = referenciaNoCursor(estado)
    if (!r) return false
    dispatch?.(estado.tr.setNodeAttribute(r.pos, "mostrar", mostrar === "titulo" ? null : mostrar))
    return true
  }
}

/** Dá ao bloco do cursor uma âncora (`^id` no fim dele, no `.md`), para ser destino de referências. */
export const criarAncora: Command = (estado, dispatch) => {
  const { $from } = estado.selection
  const bloco = $from.parent
  if (!bloco.isTextblock || !("ancora" in bloco.attrs) || bloco.attrs.ancora || $from.depth < 1) return false
  dispatch?.(estado.tr.setNodeAttribute($from.before(), "ancora", novaAncora(estado)))
  return true
}

export type EstadoReferencia = { mostrar: Mostrar | null; podeAncorar: boolean; podeInserir: boolean }
export function estadoReferencia(estado: EditorState): EstadoReferencia {
  const r = referenciaNoCursor(estado)
  const { $from } = estado.selection
  return {
    mostrar: r ? (r.no.attrs.mostrar as Mostrar | null) ?? "titulo" : null,
    podeAncorar: criarAncora(estado),
    podeInserir: $from.parent.inlineContent && $from.parent.canReplaceWith($from.index(), $from.index(), estado.schema.nodes.referencia),
  }
}
