import { toggleMark } from "prosemirror-commands"
import type { Mark, Node } from "prosemirror-model"
import type { Command, EditorState } from "prosemirror-state"

export const MARCAS = [
  { nome: "negrito", rotulo: "Negrito", atalho: "Mod-b" },
  { nome: "italico", rotulo: "Itálico", atalho: "Mod-i" },
  { nome: "sublinhado", rotulo: "Sublinhado", atalho: "Mod-u" },
  { nome: "tachado", rotulo: "Tachado", atalho: "Mod-Shift-x" },
  { nome: "destaque", rotulo: "Destaque", atalho: "Mod-Shift-h" },
  { nome: "codigo", rotulo: "Código", atalho: "Mod-Shift-e" },
] as const

type NomeMarca = typeof MARCAS[number]["nome"]
export type AtributoParagrafo = "alinhamento" | "recuo" | "entrelinha" | "espacoAntes" | "espacoDepois" | "capitular"
type Valor = string | number | boolean | null
const ATRIBUTOS = ["alinhamento", "recuo", "entrelinha", "espacoDepois", "capitular", "espacoAntes"] as const

const LIMITES = { recuo: [0, 30], entrelinha: [1, 3], espacoAntes: [0, 48], espacoDepois: [0, 48] } as const
const ALINHAMENTOS = ["esquerda", "centro", "direita", "justificado"]

export function alternarMarca(nome: NomeMarca): Command {
  return (estado, dispatch) => toggleMark(estado.schema.marks[nome])(estado, dispatch)
}

function blocosSelecionados(estado: EditorState, visitar: (no: Node, pos: number) => void) {
  const { doc, selection: { from, to, empty, $from } } = estado
  if (empty) {
    if ($from.depth && $from.parent.isTextblock) visitar($from.parent, $from.before())
  } else {
    doc.nodesBetween(from, to, (no, pos) => {
      if (!no.isTextblock) return
      if ((from < pos + no.nodeSize - 1 && to > pos + 1) || no.content.size === 0) visitar(no, pos)
      return false
    })
  }
}

function aceitaAtributo(estado: EditorState, no: Node, pos: number, attr: AtributoParagrafo): boolean {
  if (!Object.hasOwn(no.type.spec.attrs ?? {}, attr)) return false
  if (attr !== "capitular") return true
  const local = estado.doc.resolve(pos)
  for (let i = local.depth; i > 0; i--) {
    if (["nota", "celula", "cabecalho"].includes(local.node(i).type.name)) return false
  }
  return true
}

export function formatarParagrafo(attr: AtributoParagrafo, valor: Valor): Command {
  return (estado, dispatch) => {
    if (attr === "alinhamento" && valor !== null && (typeof valor !== "string" || !ALINHAMENTOS.includes(valor))) return false
    if (attr === "capitular" && typeof valor !== "boolean") return false
    if (attr !== "alinhamento" && attr !== "capitular" && valor !== null) {
      const [min, max] = LIMITES[attr]
      if (typeof valor !== "number" || !Number.isFinite(valor) || valor < min || valor > max) return false
    }
    const tr = dispatch ? estado.tr : undefined
    let aceito = false
    blocosSelecionados(estado, (no, pos) => {
      if (!aceitaAtributo(estado, no, pos, attr)) return
      aceito = true
      if (no.attrs[attr] !== valor) tr?.setNodeAttribute(pos, attr, valor)
    })
    if (tr?.docChanged) dispatch?.(tr)
    return aceito
  }
}

export type EstadoFormatacao = {
  marcas: readonly (boolean | "mixed")[]
  permiteMarcas: boolean
  paragrafo: Partial<Record<AtributoParagrafo, Valor>>
}

export function estadoFormatacao(estado: EditorState): EstadoFormatacao {
  const { from, to, empty, $from } = estado.selection
  const comMarca = MARCAS.map(() => false), semMarca = MARCAS.map(() => false)
  let permiteMarcas = false
  const contar = (marcas: readonly Mark[], bloco: Node) => {
    MARCAS.forEach(({ nome }, i) => {
      const tipo = estado.schema.marks[nome]
      if (!bloco.type.allowsMarkType(tipo)) return
      permiteMarcas = true
      if (tipo.isInSet(marcas)) comMarca[i] = true
      else semMarca[i] = true
    })
  }
  if (empty) contar(estado.storedMarks ?? $from.marks(), $from.parent)
  else estado.doc.nodesBetween(from, to, (no, _pos, pai) => {
    if (no.isInline && pai) contar(no.marks, pai)
  })
  const paragrafo: EstadoFormatacao["paragrafo"] = {}
  blocosSelecionados(estado, (no, pos) => {
    for (const attr of ATRIBUTOS) {
      if (!aceitaAtributo(estado, no, pos, attr)) continue
      if (!Object.hasOwn(paragrafo, attr)) paragrafo[attr] = no.attrs[attr] as Valor
      else if (paragrafo[attr] !== no.attrs[attr]) paragrafo[attr] = ""
    }
  })
  return { marcas: comMarca.map((sim, i) => sim && (semMarca[i] ? "mixed" : true)), permiteMarcas, paragrafo }
}

export function mesmaFormatacao(a: EstadoFormatacao | null, b: EstadoFormatacao) {
  return !!a && a.permiteMarcas === b.permiteMarcas && a.marcas.every((v, i) => v === b.marcas[i]) &&
    ATRIBUTOS.every(attr => a.paragrafo[attr] === b.paragrafo[attr])
}
