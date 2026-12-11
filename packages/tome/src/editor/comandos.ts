import type { Node } from "prosemirror-model"
import { baseKeymap } from "prosemirror-commands"
import { type Command, EditorState, Selection, TextSelection, type Transaction } from "prosemirror-state"
import { Mapping } from "prosemirror-transform"

// No primeiro (ou último) lugar de texto de um grupo, o Backspace (ou o Delete) junta os dois grupos e roda o comando
// padrão como no documento do núcleo, sem grupos: parágrafos se juntam, e listas, citações e tabelas saem como sairiam
// lá. A divisão dos grupos grandes (dividirGrupos) devolve depois o tamanho dos grupos.
export function juntarNaDivisa(dir: -1 | 1): Command {
  return (estado, dispatch) => {
    const cursor = estado.selection instanceof TextSelection ? estado.selection.$cursor : null
    if (!cursor || cursor.depth < 2) return false
    const i = cursor.index(0)
    if (dir < 0 ? i === 0 : i === estado.doc.childCount - 1) return false
    const pos = dir < 0 ? cursor.before(1) : cursor.after(1)
    if (Selection.findFrom(estado.doc.resolve(pos), -dir, true)?.head !== cursor.pos) return false
    const tr = estado.tr.join(pos)
    const juntos = EditorState.create({ doc: tr.doc, selection: tr.selection })
    let feito: Transaction | undefined
    if (!baseKeymap[dir < 0 ? "Backspace" : "Delete"](juntos, t => { feito = t }) || !feito) return false
    for (const passo of feito.steps) tr.step(passo)
    dispatch?.(tr.setSelection(feito.selection.map(tr.doc, new Mapping())).scrollIntoView())
    return true
  }
}

const MAXIMO_DO_GRUPO = 48, TAMANHO_DO_GRUPO = 32

// Um grupo que passou de 48 blocos (digitação, colagem ou junção na divisa) volta a grupos de 32.
export function dividirGrupos(trs: readonly Transaction[], estado: EditorState): Transaction | null {
  if (!trs.some(t => t.docChanged)) return null
  const grandes: { offset: number; grupo: Node }[] = []
  estado.doc.forEach((grupo, offset) => { if (grupo.childCount > MAXIMO_DO_GRUPO) grandes.push({ offset, grupo }) })
  if (!grandes.length) return null
  const tr = estado.tr
  for (const { offset, grupo } of grandes.reverse()) {
    const cortes: number[] = []
    let pos = offset + 1
    grupo.forEach((bloco, _, i) => { if (i && i % TAMANHO_DO_GRUPO === 0) cortes.push(pos); pos += bloco.nodeSize })
    for (const corte of cortes.reverse()) tr.split(corte)
  }
  return tr
}

/**
 * Põe um bloco no lugar do cursor: num parágrafo vazio solto, no lugar dele; senão, depois do bloco do grupo em que o
 * cursor está. Devolve a transação e onde o bloco começa.
 */
export function inserirBloco(estado: EditorState, no: Node): { tr: Transaction; inicio: number } | null {
  const { $from } = estado.selection
  const vazio = $from.parent.type.name === "paragrafo" && !$from.parent.content.size && $from.depth === 2
  const tr = estado.tr
  let inicio: number
  if (vazio) {
    inicio = $from.before()
    tr.replaceWith(inicio, $from.after(), no)
  } else {
    inicio = $from.depth >= 2 ? $from.after(2) : $from.pos
    tr.insert(inicio, no)
  }
  return tr.doc.nodeAt(inicio)?.type === no.type ? { tr, inicio } : null
}
