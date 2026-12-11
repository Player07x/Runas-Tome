/** Sumário e referências cruzadas. */
import { NodeSelection, type Command } from "prosemirror-state"
import { inserirBloco } from "./comandos"

/** Põe um sumário dos títulos do capítulo no cursor (o bloco ```` ```table-of-contents ```` do `.md`). */
export const inserirSumario: Command = (estado, dispatch) => {
  const feito = inserirBloco(estado, estado.schema.nodes.sumario.create())
  if (!feito) return false
  dispatch?.(feito.tr.setSelection(NodeSelection.create(feito.tr.doc, feito.inicio)).scrollIntoView())
  return true
}
