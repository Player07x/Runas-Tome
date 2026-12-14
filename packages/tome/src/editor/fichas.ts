/**
 * Fichas de RPG no editor: inserir, converter a seleção (a magia no formato antigo), trocar o tipo e editar os campos.
 * O `.md` continua com o callout de sempre (`> [!magia] Nome`), o mesmo que o Codex e o Obsidian leem.
 */
import type { Node } from "prosemirror-model"
import { NodeSelection, TextSelection, type Command, type EditorState } from "prosemirror-state"
import { converterEmFicha, MODELOS, tipoDaFicha, type CampoFicha, type TipoFicha } from "../nucleo/fichas"
import { lerMarkdown } from "../nucleo/markdown/ler"
import { escreverBloco } from "../nucleo/markdown/escrever"
import { inserirBloco } from "./comandos"

export type EstadoFicha = {
  /** O tipo do callout; `statblock` é o da migração, desenhado como a criatura. */
  tipo: TipoFicha | "statblock"
  campos: CampoFicha[]
  /** A ficha já tem a linha de campos (sem ela, salvar os campos cria a linha). */
  temCampos: boolean
}

/** A ficha em volta do cursor (ou os campos selecionados): a posição da caixa e o nó dos campos, se houver. */
function fichaDe(estado: EditorState): { pos: number; caixa: Node; campos?: { pos: number; no: Node } } | null {
  const s = estado.selection
  if (s instanceof NodeSelection && s.node.type.name === "ficha_campos") {
    const $p = s.$from
    return { pos: $p.before(), caixa: $p.parent, campos: { pos: s.from, no: s.node } }
  }
  const $p = s.$from
  for (let d = $p.depth; d > 0; d--) {
    const no = $p.node(d)
    if (no.type.name !== "caixa" || !tipoDaFicha(no.attrs.tipo)) continue
    const pos = $p.before(d)
    const segundo = no.childCount > 1 ? no.child(1) : null
    const campos = segundo?.type.name === "ficha_campos" ? { pos: pos + 1 + no.child(0).nodeSize, no: segundo } : undefined
    return { pos, caixa: no, campos }
  }
  return null
}

export function estadoFicha(estado: EditorState): EstadoFicha | undefined {
  const f = fichaDe(estado)
  const tipo = f && tipoDaFicha(f.caixa.attrs.tipo)
  if (!f || !tipo) return undefined
  const lista = f.campos?.no.attrs.campos
  return { tipo, campos: Array.isArray(lista) ? lista as CampoFicha[] : [], temCampos: !!f.campos }
}

export function mesmaFicha(a: EstadoFicha | undefined, b: EstadoFicha | undefined): boolean {
  return a === b || !!a && !!b && a.tipo === b.tipo && a.temCampos === b.temCampos && JSON.stringify(a.campos) === JSON.stringify(b.campos)
}

/** Uma ficha nova do tipo, com nome, campos e texto de exemplo; o nome fica selecionado para escrever por cima. */
export function inserirFicha(tipo: TipoFicha): Command {
  return (estado, dispatch) => {
    const { nodes } = estado.schema
    const modelo = MODELOS[tipo]
    const ficha = nodes.caixa.create({ tipo }, [
      nodes.caixa_titulo.create(null, estado.schema.text(modelo.nome)),
      nodes.ficha_campos.create({ campos: modelo.campos }),
      nodes.paragrafo.create(null, estado.schema.text(modelo.texto)),
    ])
    const feito = inserirBloco(estado, ficha)
    if (!feito) return false
    if (dispatch) {
      const titulo = feito.inicio + 2
      dispatch(feito.tr.setSelection(TextSelection.create(feito.tr.doc, titulo, titulo + modelo.nome.length)).scrollIntoView())
    }
    return true
  }
}

/** Troca o tipo da ficha (magia, runa, criatura…). */
export function mudarTipoDaFicha(tipo: TipoFicha): Command {
  return (estado, dispatch) => {
    const f = fichaDe(estado)
    if (!f) return false
    if (f.caixa.attrs.tipo !== tipo) dispatch?.(estado.tr.setNodeAttribute(f.pos, "tipo", tipo))
    return true
  }
}

/** Grava os campos da ficha (o inspetor). Sem a linha de campos, ela é criada logo depois do título. */
export function definirCampos(campos: readonly CampoFicha[]): Command {
  return (estado, dispatch) => {
    const f = fichaDe(estado)
    if (!f) return false
    const limpos = campos.map(c => ({ rotulo: c.rotulo.trim(), valor: c.valor.trim() })).filter(c => c.rotulo)
    if (!dispatch) return true
    const tr = estado.tr
    if (f.campos) tr.setNodeMarkup(f.campos.pos, undefined, { ...f.campos.no.attrs, campos: limpos })
    else tr.insert(f.pos + 1 + f.caixa.child(0).nodeSize, estado.schema.nodes.ficha_campos.create({ campos: limpos }))
    dispatch(tr)
    return true
  }
}

/**
 * “Converter em ficha”, como no Codex: os blocos selecionados com a magia no formato antigo (nome em negrito, custo e
 * tipo embaixo, outros campos e o texto) viram a ficha. `false` se a seleção não tem esse formato.
 */
export function converterSelecaoEmFicha(tipo?: TipoFicha): Command {
  return (estado, dispatch) => {
    const { $from, $to } = estado.selection
    const faixa = $from.blockRange($to, no => no.type.name === "grupo")
    if (!faixa) return false
    const blocos: Node[] = []
    for (let i = faixa.startIndex; i < faixa.endIndex; i++) blocos.push(faixa.parent.child(i))
    const md = blocos.map(b => escreverBloco(b)).filter((x): x is string => x !== null).join("\n\n")
    const ficha = converterEmFicha(md, tipo)
    if (!ficha) return false
    const nos = lerMarkdown(ficha).doc.content.toJSON() as unknown[]
    if (!dispatch) return true
    const novos = nos.map(j => estado.schema.nodeFromJSON(j))
    const tr = estado.tr.replaceWith(faixa.start, faixa.end, novos)
    dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(faixa.start + 2))).scrollIntoView())
    return true
  }
}
