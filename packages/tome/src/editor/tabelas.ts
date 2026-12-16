/**
 * Comandos de tabela. A grade (células mescladas, linhas e colunas) vem do prosemirror-tables; o que é do Tome fica
 * aqui: a célula tem um só parágrafo, a primeira linha é o cabeçalho do Markdown e o alinhamento de cada coluna mora
 * na tabela (`alinhamentos`, que vai para a linha `| :--- |` do `.md`).
 */
import { Fragment, type Node } from "prosemirror-model"
import { NodeSelection, Selection, TextSelection, type Command, type EditorState, type Transaction } from "prosemirror-state"
import { inserirBloco } from "./comandos"
import {
  LADOS, bordasDaCelula, cor, estiloDaTabela, largurasDaTabela, verticalDaCelula,
  type AlinhamentoVertical, type BordasCelula, type EstiloTabela, type Lado,
} from "../nucleo/tabelas"
import {
  CellSelection, TableMap, addColumnAfter, cellAround, addColumnBefore, addRowAfter, addRowBefore, deleteColumn, deleteRow,
  deleteTable, goToNextCell, isInTable, selectedRect, splitCell,
} from "prosemirror-tables"

export type AlinhamentoColuna = "esquerda" | "centro" | "direita" | null
export const LIMITE_TABELA = 50

/** A tabela em volta da seleção: posição, nó e o mapa da grade. */
function tabelaDe(estado: EditorState) {
  if (!isInTable(estado)) return null
  const $p = estado.selection instanceof CellSelection ? estado.selection.$anchorCell : estado.selection.$from
  for (let d = $p.depth; d > 0; d--) {
    const no = $p.node(d)
    if (no.type.name === "tabela") return { pos: $p.before(d), no, mapa: TableMap.get(no) }
  }
  return null
}

/** A primeira linha é o cabeçalho do Markdown; as outras são corpo. Ajusta as células depois de mexer nas linhas. */
function ajustarCabecalho(tr: Transaction, pos: number) {
  const tabela = tr.doc.nodeAt(pos)
  if (tabela?.type.name !== "tabela") return
  const { celula, cabecalho } = tr.doc.type.schema.nodes
  let p = pos + 1
  tabela.forEach((linha, _o, r) => {
    let q = p + 1
    linha.forEach(c => {
      const tipo = r === 0 ? cabecalho : celula
      if (c.type !== tipo) tr.setNodeMarkup(q, tipo, c.attrs, c.marks)
      q += c.nodeSize
    })
    p += linha.nodeSize
  })
}

/** Roda um comando da biblioteca e acerta o cabeçalho e o alinhamento das colunas na mesma transação. */
/** O que acontece com uma lista por coluna (alinhamentos, larguras) quando as colunas mudam; null na coluna nova. */
type Colunas = <T>(antes: (T | null)[], esquerda: number, direita: number) => (T | null)[]

function naTabela(comando: Command, colunas?: Colunas): Command {
  return (estado, dispatch) => {
    const t = tabelaDe(estado)
    if (!t) return false
    const rect = selectedRect(estado)
    let feito: Transaction | undefined
    if (!comando(estado, tr => { feito = tr })) return false
    if (!dispatch || !feito) return true
    const tr = feito
    const pos = tr.mapping.map(t.pos, 1)
    const tabela = tr.doc.nodeAt(pos)
    if (tabela?.type.name === "tabela") {
      ajustarCabecalho(tr, pos)
      if (colunas) {
        const largura = TableMap.get(tabela).width
        const antes = Array.from({ length: t.mapa.width }, (_v, i) => (t.no.attrs.alinhamentos as AlinhamentoColuna[])[i] ?? null)
        const novos = colunas(antes, rect.left, rect.right).slice(0, largura)
        while (novos.length < largura) novos.push(null)
        tr.setNodeAttribute(pos, "alinhamentos", novos)
        // As larguras escolhidas seguem as colunas: a nova entra com a média das outras.
        const fracoes = largurasDaTabela(t.no.attrs.larguras, t.mapa.width)
        if (fracoes) {
          const media = fracoes.reduce((a, b) => a + b, 0) / t.mapa.width
          const mudadas = colunas<number>(fracoes, rect.left, rect.right).slice(0, largura).map(f => f ?? media)
          tr.setNodeAttribute(pos, "larguras", largurasDaTabela(mudadas, largura))
        }
      }
    }
    dispatch(tr.scrollIntoView())
    return true
  }
}

export const inserirLinhaAcima = naTabela(addRowBefore)
export const inserirLinhaAbaixo = naTabela(addRowAfter)
export const inserirColunaEsquerda = naTabela(addColumnBefore, (a, e) => [...a.slice(0, e), null, ...a.slice(e)])
export const inserirColunaDireita = naTabela(addColumnAfter, (a, _e, d) => [...a.slice(0, d), null, ...a.slice(d)])
export const apagarLinha = naTabela(deleteRow)
export const apagarColuna = naTabela(deleteColumn, (a, e, d) => [...a.slice(0, e), ...a.slice(d)])
export const apagarTabela: Command = (estado, dispatch) => deleteTable(estado, dispatch)

/**
 * Backspace ou Delete com a tabela inteira selecionada (todas as células, ou a tabela como objeto) apaga a tabela, e
 * com linhas ou colunas inteiras, apaga essas linhas ou colunas, como no Word. Com só algumas células, as teclas
 * esvaziam as células (o prosemirror-tables faz isso).
 */
export const apagarSelecaoDeTabela: Command = (estado, dispatch) => {
  const s = estado.selection
  if (s instanceof NodeSelection && s.node.type.name === "tabela") {
    dispatch?.(estado.tr.deleteSelection().scrollIntoView())
    return true
  }
  if (!(s instanceof CellSelection)) return false
  const t = tabelaDe(estado)
  if (!t) return false
  let selecionadas = 0
  s.forEachCell(() => { selecionadas++ })
  if (selecionadas >= t.mapa.map.filter((v, i, a) => a.indexOf(v) === i).length) return deleteTable(estado, dispatch)
  // Linhas ou colunas inteiras selecionadas: as teclas apagam as linhas (ou colunas), como no Word.
  if (s.isRowSelection()) return apagarLinha(estado, dispatch)
  if (s.isColSelection()) return apagarColuna(estado, dispatch)
  return false
}

/**
 * A seleção que entra ou sai de uma tabela pega a tabela inteira, como no Word: arrastar de um parágrafo para dentro
 * de uma célula não deixa a tabela pela metade (o que não se poderia apagar). As pontas vão para o texto mais perto
 * fora da tabela; sem texto desse lado, ficam onde estavam.
 */
export function selecaoSobreTabelas(doc: Node, ancora: number, ponta: number): Selection {
  const tabelaEm = (pos: number) => {
    const $p = doc.resolve(pos)
    for (let d = $p.depth; d > 0; d--) if ($p.node(d).type.name === "tabela") return { de: $p.before(d), ate: $p.after(d) }
    return null
  }
  const ta = tabelaEm(ancora), tp = tabelaEm(ponta)
  if (ta && tp && ta.de === tp.de) {
    const a = cellAround(doc.resolve(ancora)), h = cellAround(doc.resolve(ponta))
    if (a && h && a.pos !== h.pos) return new CellSelection(a, h)
    return TextSelection.between(doc.resolve(ancora), doc.resolve(ponta))
  }
  const fora = (pos: number, t: { de: number; ate: number } | null, outra: number) => {
    if (!t) return pos
    const adiante = outra > pos
    const achado = adiante ? Selection.findFrom(doc.resolve(t.de), -1, true) : Selection.findFrom(doc.resolve(t.ate), 1, true)
    return achado ? achado.head : pos
  }
  const a = fora(ancora, ta, ponta), p = fora(ponta, tp, ancora)
  return TextSelection.between(doc.resolve(a), doc.resolve(p))
}
export const dividirCelula = naTabela(splitCell)

/** Cria a tabela no lugar do cursor: a primeira linha é o cabeçalho, como no Markdown. */
export function inserirTabela(linhas: number, colunas: number): Command {
  return (estado, dispatch) => {
    if (!Number.isInteger(linhas) || !Number.isInteger(colunas) || linhas < 2 || colunas < 1 ||
      linhas > LIMITE_TABELA || colunas > LIMITE_TABELA || isInTable(estado)) return false
    const { tabela, linha, celula, cabecalho, paragrafo } = estado.schema.nodes
    const nova = tabela.create({ alinhamentos: Array(colunas).fill(null) }, Array.from({ length: linhas }, (_v, r) =>
      linha.create(null, Array.from({ length: colunas }, () => (r ? celula : cabecalho).create(null, paragrafo.create())))))
    const feito = inserirBloco(estado, nova)
    if (!feito) return false
    if (dispatch) dispatch(feito.tr.setSelection(TextSelection.create(feito.tr.doc, feito.inicio + 4)).scrollIntoView())
    return true
  }
}

/** Tab: próxima célula; na última, uma linha nova. Shift+Tab: célula anterior. Fora da tabela, não faz nada. */
export function proximaCelula(direcao: 1 | -1): Command {
  return (estado, dispatch, view) => {
    if (!isInTable(estado)) return false
    if (goToNextCell(direcao)(estado, dispatch, view)) return true
    if (direcao < 0) return true
    let feito: Transaction | undefined
    if (!inserirLinhaAbaixo(estado, tr => { feito = tr }) || !feito) return false
    const tr = feito
    // `apply` usa o mesmo documento da transação, então a seleção da linha nova serve nela.
    goToNextCell(1)(estado.apply(tr), proxima => { tr.setSelection(proxima.selection) })
    dispatch?.(tr.scrollIntoView())
    return true
  }
}

/**
 * Mescla as células selecionadas. O texto das outras vai para a primeira, separado por quebras de linha. A tabela é
 * remontada: uma linha que ficaria sem células some, e os `rowspan` que a atravessavam diminuem.
 */
export const mesclarCelulas: Command = (estado, dispatch) => {
  const sel = estado.selection
  if (!(sel instanceof CellSelection) || sel.$anchorCell.pos === sel.$headCell.pos) return false
  const rect = selectedRect(estado), { map, table, tableStart } = rect
  const dentro = new Set(map.cellsInRect(rect))
  // Não dá para mesclar se uma célula mesclada sai do retângulo.
  for (const pos of dentro) {
    const r = map.findCell(pos)
    if (r.left < rect.left || r.right > rect.right || r.top < rect.top || r.bottom > rect.bottom) return false
  }
  if (!dispatch) return true
  const { quebra } = estado.schema.nodes
  const primeira = map.map[rect.top * map.width + rect.left]
  let conteudo = Fragment.empty
  // Na ordem de leitura: linha a linha, da esquerda para a direita.
  for (const pos of [...dentro].sort((a, b) => a - b)) {
    if (pos === primeira) continue
    const paragrafo = table.nodeAt(pos)!.firstChild!
    if (!paragrafo.content.size) continue
    conteudo = (conteudo.size ? conteudo.addToEnd(quebra.create()) : conteudo).append(paragrafo.content)
  }
  // Cada linha com as células que ficam, e quantas linhas somem dentro da área de cada célula.
  const linhas: { linha: Node; celulas: { pos: number; no: Node }[] }[] = []
  table.forEach((linha, o) => {
    const celulas: { pos: number; no: Node }[] = []
    linha.forEach((no, q) => { const pos = o + 1 + q; if (pos === primeira || !dentro.has(pos)) celulas.push({ pos, no }) })
    linhas.push({ linha, celulas })
  })
  const somem = linhas.map(l => l.celulas.length === 0)
  const novas: Node[] = []
  let novaPos = 0
  linhas.forEach((l, r) => {
    if (somem[r]) return
    const celulas = l.celulas.map(({ pos, no }) => {
      const area = map.findCell(pos)
      const altura = (pos === primeira ? rect.bottom : area.bottom) - area.top
      const fora = somem.slice(area.top, area.top + altura).filter(Boolean).length
      if (pos !== primeira) return fora ? no.type.create({ ...no.attrs, rowspan: altura - fora }, no.content, no.marks) : no
      const paragrafo = no.firstChild!
      const texto = conteudo.size ? (paragrafo.content.size ? paragrafo.content.addToEnd(quebra.create()).append(conteudo) : conteudo) : paragrafo.content
      return no.type.create({ ...no.attrs, colspan: rect.right - rect.left, rowspan: altura - fora }, paragrafo.copy(texto), no.marks)
    })
    if (r === rect.top) {
      novaPos = novas.reduce((s, n) => s + n.nodeSize, 0) + 1
      for (const { pos } of l.celulas) { if (pos === primeira) break; novaPos += table.nodeAt(pos)!.nodeSize }
    }
    novas.push(l.linha.copy(Fragment.fromArray(celulas)))
  })
  const tr = estado.tr.replaceWith(tableStart - 1, tableStart - 1 + table.nodeSize, table.copy(Fragment.fromArray(novas)))
  ajustarCabecalho(tr, tableStart - 1)
  tr.setSelection(new CellSelection(tr.doc.resolve(tableStart + novaPos)))
  dispatch(tr.scrollIntoView())
  return true
}

export function alinharColuna(alinhamento: AlinhamentoColuna): Command {
  return (estado, dispatch) => {
    const t = tabelaDe(estado)
    if (!t) return false
    const rect = selectedRect(estado)
    const atuais = Array.from({ length: t.mapa.width }, (_v, i) => (t.no.attrs.alinhamentos as AlinhamentoColuna[])[i] ?? null)
    const novos = atuais.map((a, i) => i >= rect.left && i < rect.right ? alinhamento : a)
    if (novos.every((a, i) => a === atuais[i])) return true
    dispatch?.(estado.tr.setNodeAttribute(t.pos, "alinhamentos", novos))
    return true
  }
}

export type EstadoTabela = {
  podeMesclar: boolean
  podeDividir: boolean
  /** O alinhamento das colunas selecionadas; "" quando é diferente entre elas. */
  alinhamento: AlinhamentoColuna | ""
  estilo: EstiloTabela
  /** O fundo das células selecionadas; "" quando é diferente entre elas. */
  fundo: string | null | ""
  vertical: AlinhamentoVertical | ""
  repetirCabecalho: boolean
  ajuste: "conteudo" | "pagina" | "larguras" | null
  corBorda: string | null
}

export function estadoTabela(estado: EditorState): EstadoTabela | undefined {
  const t = tabelaDe(estado)
  if (!t) return undefined
  const rect = selectedRect(estado)
  const lista = Array.from({ length: rect.right - rect.left }, (_v, i) => (t.no.attrs.alinhamentos as AlinhamentoColuna[])[rect.left + i] ?? null)
  const celulas = celulasSelecionadas(estado)?.celulas ?? []
  const unico = <T,>(valores: T[]): T | "" => valores.every(v => v === valores[0]) ? valores[0] : ""
  const ajuste = t.no.attrs.ajuste
  return {
    podeMesclar: mesclarCelulas(estado),
    podeDividir: dividirCelula(estado),
    alinhamento: lista.every(a => a === lista[0]) ? lista[0] : "",
    estilo: estiloDaTabela(t.no.attrs.estilo) ?? "grade",
    fundo: unico(celulas.map(c => cor(c.no.attrs.fundo))),
    vertical: unico(celulas.map(c => verticalDaCelula(c.no.attrs.vertical) ?? "topo")),
    repetirCabecalho: t.no.attrs.repetirCabecalho !== false,
    ajuste: largurasDaTabela(t.no.attrs.larguras, t.mapa.width) ? "larguras" : ajuste === "conteudo" || ajuste === "pagina" ? ajuste : null,
    corBorda: cor(t.no.attrs.corBorda),
  }
}

/** Enter numa célula: a célula tem um parágrafo só, então a linha nova é uma quebra (`<br>` no `.md`). */
export const quebraNaCelula: Command = (estado, dispatch) => {
  const { $from } = estado.selection
  if (!(estado.selection instanceof TextSelection) || $from.depth < 2) return false
  const celula = $from.node(-1).type.spec.tableRole
  if (celula !== "cell" && celula !== "header_cell") return false
  dispatch?.(estado.tr.replaceSelectionWith(estado.schema.nodes.quebra.create()).scrollIntoView())
  return true
}

// ---------- aparência: estilo, fundo, bordas, alinhamento vertical, larguras ----------

type CelulaSelecionada = { pos: number; no: Node; area: { left: number; right: number; top: number; bottom: number } }

/** As células da seleção (ou a célula do cursor), com a posição no documento e a área na grade. */
function celulasSelecionadas(estado: EditorState) {
  if (!isInTable(estado)) return null
  const rect = selectedRect(estado)
  const celulas: CelulaSelecionada[] = rect.map.cellsInRect(rect).map(rel => ({
    pos: rect.tableStart + rel, no: rect.table.nodeAt(rel)!, area: rect.map.findCell(rel),
  }))
  return { rect, celulas }
}

/** Muda atributos de células: cada posição recebe os atributos novos por cima dos que tem. */
function mudarCelulas(estado: EditorState, mudar: (c: CelulaSelecionada) => Record<string, unknown> | null): Transaction | null {
  const sel = celulasSelecionadas(estado)
  if (!sel) return null
  const tr = estado.tr
  for (const c of sel.celulas) {
    const attrs = mudar(c)
    if (attrs) tr.setNodeMarkup(c.pos, null, { ...c.no.attrs, ...attrs }, c.no.marks)
  }
  return tr
}

/** O sombreamento (cor de fundo) das células selecionadas; null tira. */
export function sombrearCelulas(valor: string | null): Command {
  return (estado, dispatch) => {
    if (valor !== null && !cor(valor)) return false
    const tr = mudarCelulas(estado, () => ({ fundo: valor }))
    if (!tr) return false
    dispatch?.(tr)
    return true
  }
}

export function alinharVertical(valor: AlinhamentoVertical): Command {
  return (estado, dispatch) => {
    const tr = mudarCelulas(estado, () => ({ vertical: valor === "topo" ? null : valor }))
    if (!tr) return false
    dispatch?.(tr)
    return true
  }
}

export type TipoBorda = "todas" | "externas" | "internas" | "nenhuma" | Lado | "estilo"

/**
 * Bordas como no Word, sobre as células selecionadas: todas, só as de fora, só as de dentro, nenhuma ou um lado (o de
 * fora da seleção). Uma divisa é de duas células: a célula vizinha do outro lado recebe o mesmo, para "nenhuma" tirar a
 * linha de verdade. "estilo" volta às bordas do estilo da tabela.
 */
export function bordasDasCelulas(tipo: TipoBorda): Command {
  return (estado, dispatch) => {
    const sel = celulasSelecionadas(estado)
    if (!sel) return false
    if (!dispatch) return true
    const { rect, celulas } = sel
    const { map, table, tableStart } = rect
    const novas = new Map<number, BordasCelula | null>()
    const atual = (pos: number) => novas.has(pos) ? novas.get(pos)! : bordasDaCelula(table.nodeAt(pos - tableStart)!.attrs.bordas)
    const por = (pos: number, lado: Lado, valor: boolean | undefined) => {
      const b = { ...(atual(pos) ?? {}) }
      if (valor === undefined) delete b[lado]
      else b[lado] = valor
      novas.set(pos, Object.keys(b).length ? b : null)
    }
    const oposto: Record<Lado, Lado> = { cima: "baixo", baixo: "cima", esquerda: "direita", direita: "esquerda" }
    /** As células do outro lado de um lado da área. */
    const vizinhas = (a: CelulaSelecionada["area"], lado: Lado): number[] => {
      const out = new Set<number>()
      if (lado === "cima" && a.top > 0) for (let c = a.left; c < a.right; c++) out.add(map.map[(a.top - 1) * map.width + c])
      if (lado === "baixo" && a.bottom < map.height) for (let c = a.left; c < a.right; c++) out.add(map.map[a.bottom * map.width + c])
      if (lado === "esquerda" && a.left > 0) for (let r = a.top; r < a.bottom; r++) out.add(map.map[r * map.width + a.left - 1])
      if (lado === "direita" && a.right < map.width) for (let r = a.top; r < a.bottom; r++) out.add(map.map[r * map.width + a.right])
      return [...out].map(rel => tableStart + rel)
    }
    for (const c of celulas) {
      const a = c.area
      const fora: Record<Lado, boolean> = { cima: a.top === rect.top, baixo: a.bottom === rect.bottom, esquerda: a.left === rect.left, direita: a.right === rect.right }
      for (const lado of LADOS) {
        const valor: boolean | undefined | null =
          tipo === "todas" ? true : tipo === "nenhuma" ? false : tipo === "estilo" ? undefined :
          tipo === "externas" ? (fora[lado] ? true : null) : tipo === "internas" ? (fora[lado] ? null : true) :
          tipo === lado && fora[lado] ? true : null
        if (valor === null) continue
        por(c.pos, lado, valor)
        // A vizinha de fora da seleção divide a divisa: recebe o mesmo, exceto ao voltar ao estilo.
        if (fora[lado] && valor !== undefined) for (const v of vizinhas(a, lado)) por(v, oposto[lado], valor)
      }
    }
    const tr = estado.tr
    for (const [pos, bordas] of novas) {
      const no = tr.doc.nodeAt(pos)!
      tr.setNodeMarkup(pos, null, { ...no.attrs, bordas }, no.marks)
    }
    dispatch(tr)
    return true
  }
}

/** Muda atributos da tabela em volta do cursor. */
function naPropriaTabela(attrs: (no: Node, colunas: number) => Record<string, unknown>): Command {
  return (estado, dispatch) => {
    const t = tabelaDe(estado)
    if (!t) return false
    dispatch?.(estado.tr.setNodeMarkup(t.pos, null, { ...t.no.attrs, ...attrs(t.no, t.mapa.width) }, t.no.marks))
    return true
  }
}

export const estiloDeTabela = (estilo: EstiloTabela): Command => naPropriaTabela(() => ({ estilo: estilo === "grade" ? null : estilo }))
export const corDaBorda = (valor: string | null): Command => naPropriaTabela(() => ({ corBorda: valor && cor(valor) ? valor : null }))
export const alternarRepetirCabecalho: Command = naPropriaTabela(no => ({ repetirCabecalho: no.attrs.repetirCabecalho === false }))

/**
 * Ajuste como no Word: ao conteúdo (a tabela só fica tão larga quanto o texto pede), à página (ocupa a largura toda)
 * ou distribuir (todas as colunas com a mesma largura, na largura toda).
 */
export function ajustarTabela(modo: "conteudo" | "pagina" | "distribuir"): Command {
  return naPropriaTabela((_no, colunas) => modo === "distribuir"
    ? { ajuste: null, larguras: Array(colunas).fill(1 / colunas) }
    : { ajuste: modo, larguras: null })
}

/** As larguras das colunas da tabela em `pos` (frações; o arrasto da divisa usa isto). */
export function definirLarguras(pos: number, larguras: number[]): Command {
  return (estado, dispatch) => {
    const no = estado.doc.nodeAt(pos)
    if (no?.type.name !== "tabela") return false
    const fracoes = largurasDaTabela(larguras, TableMap.get(no).width)
    if (!fracoes) return false
    dispatch?.(estado.tr.setNodeMarkup(pos, null, { ...no.attrs, larguras: fracoes, ajuste: null }, no.marks))
    return true
  }
}
