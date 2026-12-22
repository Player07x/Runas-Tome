import type { ResolvedPos } from "prosemirror-model"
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

/**
 * A posição do bloco do topo logo depois de `$fim` (o fim de um parágrafo do topo), se ele aceita quebra. No editor,
 * os blocos do topo moram em grupos: o seguinte pode ser o primeiro do próximo grupo.
 */
function blocoSeguinte($fim: ResolvedPos): number | undefined {
  let pos = $fim.pos, no = $fim.nodeAfter
  if (!no && $fim.depth > 0 && $fim.parent.type.name === "grupo") {
    const $grupo = $fim.doc.resolve($fim.after())
    if ($grupo.nodeAfter?.type.name === "grupo") { pos = $grupo.pos + 1; no = $grupo.nodeAfter.firstChild }
  }
  return no?.isTextblock && Object.hasOwn(no.type.spec.attrs ?? {}, "quebraAntes") ? pos : undefined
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
    // No fim do parágrafo, a quebra vai para o seguinte, como no Word: um parágrafo vazio não fica no .md e levaria a
    // quebra embora ao salvar.
    const seguinte = $c.parentOffset > 0 && $c.parentOffset === $c.parent.content.size ? blocoSeguinte(tr.doc.resolve($c.after())) : undefined
    if ($c.parentOffset === 0) tr.setNodeAttribute($c.before(), "quebraAntes", tipo)
    else if (seguinte !== undefined) {
      tr.setNodeAttribute(seguinte, "quebraAntes", tipo)
      tr.setSelection(TextSelection.create(tr.doc, seguinte + 1))
    } else {
      const attrs: Record<string, unknown> = { ...$c.parent.attrs, id: null, ancora: null, secao: null, quebraAntes: tipo }
      if (Object.hasOwn(attrs, "capitular")) attrs.capitular = false
      tr.split($c.pos, 1, [{ type: $c.parent.type, attrs }])
      tr.setSelection(TextSelection.create(tr.doc, $c.pos + 2))
    }
    dispatch(tr.scrollIntoView())
    return true
  }
}
