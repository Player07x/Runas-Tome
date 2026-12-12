import { TextSelection, type Command, type EditorState } from "prosemirror-state"
import { blocosSelecionados } from "./formatacao"

/** Quebras antes do parágrafo: página nova, coluna nova ou página da direita (ímpar). Ficam no auxiliar. */
export type TipoQuebra = "pagina" | "coluna" | "direita"

/** O parágrafo do cursor, se está no topo do texto (fora de listas, tabelas e caixas) e aceita quebra. */
function paragrafoDoTopo(estado: EditorState) {
  const { $from } = estado.selection
  if (!$from.depth || !$from.parent.isTextblock || !Object.hasOwn($from.parent.type.spec.attrs ?? {}, "quebraAntes")) return
  const pai = $from.node($from.depth - 1)
  return pai.type.name === "grupo" || $from.depth === 1 ? $from : undefined
}

/** A quebra do parágrafo do cursor (`null`: nenhuma); `undefined` quando ali não cabe quebra. */
export function estadoQuebra(estado: EditorState): TipoQuebra | null | undefined {
  const $p = paragrafoDoTopo(estado)
  return $p ? ($p.parent.attrs.quebraAntes as TipoQuebra | null) ?? null : undefined
}

/**
 * Como no Word: no meio do parágrafo, divide ali e a parte de baixo começa depois da quebra; no começo, a quebra vai
 * antes do parágrafo. `null` tira as quebras dos parágrafos selecionados.
 */
export function inserirQuebraDe(tipo: TipoQuebra | null): Command {
  return (estado, dispatch) => {
    if (tipo === null) {
      const tr = estado.tr
      blocosSelecionados(estado, (no, pos) => { if (no.attrs.quebraAntes != null) tr.setNodeAttribute(pos, "quebraAntes", null) })
      if (!tr.docChanged) return false
      dispatch?.(tr)
      return true
    }
    const $p = paragrafoDoTopo(estado)
    if (!$p) return false
    if (!dispatch) return true
    const tr = estado.tr
    if (!estado.selection.empty) tr.deleteSelection()
    const $c = tr.selection.$from
    if ($c.parentOffset === 0) tr.setNodeAttribute($c.before(), "quebraAntes", tipo)
    else {
      const attrs: Record<string, unknown> = { ...$c.parent.attrs, id: null, ancora: null, secao: null, quebraAntes: tipo }
      if (Object.hasOwn(attrs, "capitular")) attrs.capitular = false
      tr.split($c.pos, 1, [{ type: $c.parent.type, attrs }])
      tr.setSelection(TextSelection.create(tr.doc, $c.pos + 2))
    }
    dispatch(tr.scrollIntoView())
    return true
  }
}
