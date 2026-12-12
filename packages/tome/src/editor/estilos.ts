import { closeHistory } from "prosemirror-history"
import type { Command } from "prosemirror-state"
import { catalogoEstilos, lerEstilo, lerEstilos, type TemaDocumento, type TipoEstilo } from "../nucleo/estilos"
import { blocosSelecionados } from "./formatacao"

export function aplicarEstiloParagrafo(id: string): Command {
  return (estado, dispatch) => {
    if (!catalogoEstilos(lerEstilos(estado.doc.attrs.tomeEstilos), "paragrafo").some(e => e.id === id)) return false
    const nivel = /^titulo-([1-6])$/.exec(id)
    const tipo = nivel ? estado.schema.nodes.titulo : estado.schema.nodes.paragrafo
    const tr = estado.tr
    let aplicavel = false
    blocosSelecionados(estado, (no, pos) => {
      if (no.type.name !== "paragrafo" && no.type.name !== "titulo") return
      const p = estado.doc.resolve(pos)
      if (no.type !== tipo && !p.parent.canReplaceWith(p.index(), p.index() + 1, tipo)) return
      aplicavel = true
      // Título N vem do nível do Markdown; guardado no auxiliar, ficaria errado se o nível mudasse no Obsidian.
      const estilo = id === "normal" || nivel ? null : id
      if (no.type === tipo && no.attrs.estilo === estilo && (!nivel || no.attrs.nivel === Number(nivel[1]))) return
      tr.setNodeMarkup(pos, tipo, { ...no.attrs, estilo, ...(nivel ? { nivel: Number(nivel[1]) } : {}) })
    })
    if (tr.docChanged) dispatch?.(tr)
    return aplicavel
  }
}

export function aplicarEstiloCaractere(id: string | null): Command {
  return (estado, dispatch) => {
    const { selection: { from, to, empty, $from }, schema } = estado
    if (id && !catalogoEstilos(lerEstilos(estado.doc.attrs.tomeEstilos), "caractere").some(e => e.id === id)) return false
    const tipo = schema.marks.estilo_nome
    if (empty && !$from.parent.type.allowsMarkType(tipo)) return false
    const tr = estado.tr
    if (empty) {
      if (id) tr.addStoredMark(tipo.create({ id }))
      else tr.removeStoredMark(tipo)
    } else if (id) tr.addMark(from, to, tipo.create({ id }))
    else tr.removeMark(from, to, tipo)
    dispatch?.(tr)
    return true
  }
}

export function salvarEstilo(tipo: TipoEstilo, valores: unknown): Command {
  return (estado, dispatch) => {
    const novo = lerEstilo(valores)
    if (!novo) return false
    const config = lerEstilos(estado.doc.attrs.tomeEstilos)
    const outros = config[tipo].filter(e => e.id !== novo.id)
    dispatch?.(closeHistory(estado.tr).setDocAttribute("tomeEstilos", { ...config, [tipo]: [...outros, novo] }))
    return true
  }
}

export function trocarTema(tema: TemaDocumento): Command {
  return (estado, dispatch) => {
    const config = lerEstilos(estado.doc.attrs.tomeEstilos)
    // As colunas do documento não são do tema de fontes e cores: ficam como estão, a menos que venham no tema novo.
    const novo = Object.hasOwn(tema, "colunas") ? tema : { ...tema, colunas: config.tema.colunas }
    dispatch?.(closeHistory(estado.tr).setDocAttribute("tomeEstilos", lerEstilos({ ...config, tema: novo })))
    return true
  }
}
