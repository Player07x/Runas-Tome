/**
 * Notas de rodapé. A chamada (`[^rótulo]`) fica no texto; a definição (`[^rótulo]: texto`) fica no fim do capítulo,
 * como o Obsidian e o Codex as guardam. Na página, o motor numera as notas na ordem das chamadas.
 */
import type { Node, ResolvedPos } from "prosemirror-model"
import { Plugin, Selection, TextSelection, type Command, type EditorState, type Transaction } from "prosemirror-state"

const naLinha = (no: Node) => no.attrs.texto != null

/** A definição em volta da posição, se houver. */
function notaEmVolta($p: ResolvedPos): { no: Node; pos: number } | undefined {
  for (let d = $p.depth; d > 0; d--) if ($p.node(d).type.name === "nota") return { no: $p.node(d), pos: $p.before(d) }
}

/** A chamada logo antes ou logo depois do cursor. */
function chamadaNoCursor(estado: EditorState): Node | undefined {
  const { $from } = estado.selection
  const perto = [$from.nodeBefore, $from.nodeAfter, estado.selection.empty ? null : estado.doc.nodeAt(estado.selection.from)]
  return perto.find((no): no is Node => no?.type.name === "nota_ref" && !naLinha(no))
}

function definicoes(doc: Node, rotulo: string): { no: Node; pos: number }[] {
  const lista: { no: Node; pos: number }[] = []
  doc.descendants((no, pos) => {
    if (no.type.name === "nota" && no.attrs.rotulo === rotulo) lista.push({ no, pos })
    return !no.isTextblock && no.type.name !== "nota"
  })
  return lista
}

/** Põe a chamada no fim da seleção e a definição vazia no fim do capítulo, com o cursor nela (como no Word). */
export const inserirNota: Command = (estado, dispatch) => {
  if (!(estado.selection instanceof TextSelection)) return false
  const { nota, nota_ref, paragrafo } = estado.schema.nodes
  const $fim = estado.selection.$to
  if (notaEmVolta($fim) || !$fim.parent.canReplaceWith($fim.index(), $fim.index(), nota_ref)) return false
  if (!dispatch) return true
  let maior = 0
  const usados = new Set<string>()
  estado.doc.descendants(no => {
    if (no.type === nota || no.type === nota_ref && !naLinha(no)) {
      const r = String(no.attrs.rotulo)
      usados.add(r)
      if (/^\d{1,9}$/.test(r)) maior = Math.max(maior, Number(r))
    }
    return true
  })
  let n = maior + 1
  while (usados.has(String(n))) n++
  const rotulo = String(n)
  const tr = estado.tr.insert($fim.pos, nota_ref.create({ rotulo }))
  const ultimo = tr.doc.lastChild!
  const fim = ultimo.type.name === "grupo" ? tr.doc.content.size - 1 : tr.doc.content.size
  tr.insert(fim, nota.create({ rotulo }, paragrafo.create()))
  dispatch(tr.setSelection(TextSelection.create(tr.doc, fim + 2)).scrollIntoView())
  return true
}

/** Da chamada para o texto da nota, e do texto da nota de volta para a (primeira) chamada. */
export const alternarNota: Command = (estado, dispatch) => {
  const emVolta = notaEmVolta(estado.selection.$from)
  if (emVolta) {
    const rotulo = String(emVolta.no.attrs.rotulo)
    let alvo: number | undefined
    estado.doc.descendants((no, pos) => {
      if (alvo !== undefined) return false
      if (no.type.name === "nota") return false
      if (no.type.name === "nota_ref" && !naLinha(no) && no.attrs.rotulo === rotulo) alvo = pos + no.nodeSize
      return true
    })
    if (alvo === undefined) return false
    dispatch?.(estado.tr.setSelection(TextSelection.create(estado.doc, alvo)).scrollIntoView())
    return true
  }
  const chamada = chamadaNoCursor(estado)
  const definicao = chamada && definicoes(estado.doc, String(chamada.attrs.rotulo))[0]
  if (!definicao) return false
  const destino = Selection.findFrom(estado.doc.resolve(definicao.pos + 1), 1)
  if (!destino) return false
  dispatch?.(estado.tr.setSelection(destino).scrollIntoView())
  return true
}

export type EstadoNota = { podeInserir: boolean; podeAlternar: boolean; naNota: boolean }
// Roda a cada mudança de seleção: não percorre o documento (procurar a chamada de uma nota percorreria).
export function estadoNota(estado: EditorState): EstadoNota {
  const naNota = !!notaEmVolta(estado.selection.$from)
  return { podeInserir: inserirNota(estado), podeAlternar: naNota || !!chamadaNoCursor(estado), naNota }
}

/**
 * Apagar a última chamada de uma nota apaga a definição, como no Word. Recortar e arrastar não apagam: a chamada
 * vai ser colada em outro lugar.
 */
export function limparDefinicoes(trs: readonly Transaction[], estado: EditorState): Transaction | null {
  const apagados = new Set<string>()
  for (const tr of trs) {
    const evento = tr.getMeta("uiEvent")
    if (!tr.docChanged || evento === "cut" || evento === "drop") continue
    tr.steps.forEach((passo, i) => passo.getMap().forEach((de, ate) => {
      if (ate > de) tr.docs[i].nodesBetween(de, ate, no => {
        if (no.type.name === "nota_ref" && !naLinha(no)) apagados.add(String(no.attrs.rotulo))
        return no.type.name !== "nota"
      })
    }))
  }
  if (!apagados.size) return null
  estado.doc.descendants(no => {
    if (no.type.name === "nota_ref") apagados.delete(String(no.attrs.rotulo))
    return apagados.size > 0 && no.type.name !== "nota"
  })
  if (!apagados.size) return null
  const tr = estado.tr
  const alvos = [...apagados].flatMap(r => definicoes(estado.doc, r)).sort((a, b) => b.pos - a.pos)
  for (const { no, pos } of alvos) tr.deleteRange(pos, pos + no.nodeSize)
  return tr.docChanged ? tr : null
}

export const pluginNotas = () => new Plugin({ appendTransaction: (trs, _antes, depois) => limparDefinicoes(trs, depois) })
