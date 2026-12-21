import { estadoFicha, mesmaFicha, type EstadoFicha } from "./fichas"
import { toggleMark } from "prosemirror-commands"
import type { Mark, Node } from "prosemirror-model"
import type { Command, EditorState } from "prosemirror-state"
import { listaDoCursor } from "./listas"
import { estadoNota, type EstadoNota } from "./notas"
import { estadoReferencia, type EstadoReferencia } from "./referencias"
import { estadoTabela, type EstadoTabela } from "./tabelas"
import { estadoColunas, estadoSecao, mesmaSecao, type EstadoColunas, type EstadoSecao } from "./colunas"
import { mesmasColunas, type PaginaTema } from "../nucleo/estilos"
import { paginaDoTema } from "./pagina"
import { estadoQuebra, type TipoQuebra } from "./quebras"
import { objetoSelecionado, type ObjetoSelecionado } from "./objetos"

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

/** Tira da seleção as marcas da faixa e os estilos de caractere (o texto fica com o estilo do parágrafo). */
export const limparFormatacao: Command = (estado, dispatch) => {
  const { from, to, empty } = estado.selection
  if (empty) return false
  const tr = estado.tr
  for (const { nome } of MARCAS) tr.removeMark(from, to, estado.schema.marks[nome])
  tr.removeMark(from, to, estado.schema.marks.estilo_nome)
  if (!tr.docChanged) return false
  dispatch?.(tr)
  return true
}

export function blocosSelecionados(estado: EditorState, visitar: (no: Node, pos: number) => void) {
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
    if (["nota", "celula", "cabecalho", "item"].includes(local.node(i).type.name)) return false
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
  estiloParagrafo: string
  estiloCaractere: string
  lista?: { numerada: boolean; marcador: string; inicio: number; separador: string; tarefa: boolean | null }
  /** Presente com o cursor (ou a seleção) numa tabela. */
  tabela?: EstadoTabela
  nota: EstadoNota
  referencia: EstadoReferencia
  colunas: EstadoColunas
  /** A página do tema do documento (Configurar página); sem ela, a do manual. */
  pagina: PaginaTema | undefined
  /** A seção de página do cursor (quebras de seção e página própria). */
  secao: EstadoSecao
  /** A quebra antes do parágrafo do cursor; `undefined` quando ali não cabe quebra. */
  quebra: TipoQuebra | null | undefined
  /** Presente com o cursor numa ficha de RPG (ou com os campos dela selecionados). */
  ficha?: EstadoFicha
  /** A imagem (ou forma) selecionada, ou a caixa de texto do cursor. */
  objeto: ObjetoSelecionado | null
}

export function estadoFormatacao(estado: EditorState): EstadoFormatacao {
  const { from, to, empty, $from } = estado.selection
  const comMarca = MARCAS.map(() => false), semMarca = MARCAS.map(() => false)
  let permiteMarcas = false
  let estiloCaractere: string | undefined
  const contar = (marcas: readonly Mark[], bloco: Node) => {
    const nome = estado.schema.marks.estilo_nome.isInSet(marcas)?.attrs.id as string | undefined
    estiloCaractere = estiloCaractere === undefined ? nome ?? "" : estiloCaractere === (nome ?? "") ? estiloCaractere : ""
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
  const f = listaDoCursor(estado)
  const estiloParagrafo = $from.parent.attrs.estilo as string | undefined
  return {
    marcas: comMarca.map((sim, i) => sim && (semMarca[i] ? "mixed" : true)), permiteMarcas, paragrafo,
    estiloParagrafo: estiloParagrafo || ($from.parent.type.name === "titulo" ? "titulo-" + $from.parent.attrs.nivel : "normal"),
    estiloCaractere: estiloCaractere ?? "",
    lista: f ? { numerada: f.no.type.name === "lista_numerada", marcador: f.no.attrs.marcadorVisual ?? "",
      inicio: f.no.attrs.inicio ?? 1, separador: f.no.attrs.separadorVisual ?? f.no.attrs.separador ?? ".", tarefa: f.item?.attrs.tarefa ?? null } : undefined,
    tabela: estadoTabela(estado),
    nota: estadoNota(estado),
    referencia: estadoReferencia(estado),
    colunas: estadoColunas(estado),
    pagina: paginaDoTema(estado.doc.attrs.tomeEstilos),
    secao: estadoSecao(estado),
    quebra: estadoQuebra(estado),
    ficha: estadoFicha(estado),
    objeto: objetoSelecionado(estado),
  }
}

const mesmoObjeto = (a: ObjetoSelecionado | null, b: ObjetoSelecionado | null) => a === b || !!a && !!b && a.no === b.no &&
  a.pos === b.pos && (a.tipo === "imagem" ? b.tipo === "imagem" && a.legenda === b.legenda : b.tipo === "quadro" && a.dentro === b.dentro)

export function mesmaFormatacao(a: EstadoFormatacao | null, b: EstadoFormatacao) {
  return !!a && a.permiteMarcas === b.permiteMarcas && a.marcas.every((v, i) => v === b.marcas[i]) &&
    a.estiloParagrafo === b.estiloParagrafo && a.estiloCaractere === b.estiloCaractere &&
    ATRIBUTOS.every(attr => a.paragrafo[attr] === b.paragrafo[attr]) &&
    a.lista?.numerada === b.lista?.numerada && a.lista?.marcador === b.lista?.marcador &&
    a.lista?.inicio === b.lista?.inicio && a.lista?.separador === b.lista?.separador && a.lista?.tarefa === b.lista?.tarefa &&
    !a.tabela === !b.tabela && a.tabela?.podeMesclar === b.tabela?.podeMesclar && a.tabela?.podeDividir === b.tabela?.podeDividir &&
    a.tabela?.alinhamento === b.tabela?.alinhamento && a.nota.podeInserir === b.nota.podeInserir &&
    a.nota.podeAlternar === b.nota.podeAlternar && a.nota.naNota === b.nota.naNota &&
    a.referencia.mostrar === b.referencia.mostrar && a.referencia.podeAncorar === b.referencia.podeAncorar &&
    a.referencia.podeInserir === b.referencia.podeInserir && a.quebra === b.quebra &&
    mesmasColunas(a.colunas.colunas, b.colunas.colunas) && a.colunas.temSelecao === b.colunas.temSelecao &&
    a.colunas.podeMarcar === b.colunas.podeMarcar && mesmaFicha(a.ficha, b.ficha) &&
    mesmoObjeto(a.objeto, b.objeto) && a.pagina === b.pagina && mesmaSecao(a.secao, b.secao)
}
