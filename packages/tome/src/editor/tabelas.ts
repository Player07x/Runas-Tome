/**
 * Comandos de tabela. A grade (células mescladas, linhas e colunas) vem do prosemirror-tables; o que é do Tome fica
 * aqui: a célula tem um só parágrafo, a primeira linha é o cabeçalho do Markdown e o alinhamento de cada coluna mora
 * na tabela (`alinhamentos`, que vai para a linha `| :--- |` do `.md`).
 */
import { Fragment, type Node } from "prosemirror-model"
import { NodeSelection, Selection, TextSelection, type Command, type EditorState, type Transaction } from "prosemirror-state"
import { inserirBloco } from "./comandos"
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
function naTabela(comando: Command, colunas?: (antes: AlinhamentoColuna[], esquerda: number, direita: number) => AlinhamentoColuna[]): Command {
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
}

export function estadoTabela(estado: EditorState): EstadoTabela | undefined {
  const t = tabelaDe(estado)
  if (!t) return undefined
  const rect = selectedRect(estado)
  const lista = Array.from({ length: rect.right - rect.left }, (_v, i) => (t.no.attrs.alinhamentos as AlinhamentoColuna[])[rect.left + i] ?? null)
  return {
    podeMesclar: mesclarCelulas(estado),
    podeDividir: dividirCelula(estado),
    alinhamento: lista.every(a => a === lista[0]) ? lista[0] : "",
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
