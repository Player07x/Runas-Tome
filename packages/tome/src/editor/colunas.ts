import type { Node } from "prosemirror-model"
import { TextSelection, type Command, type EditorState, type Transaction } from "prosemirror-state"
import { closeHistory } from "prosemirror-history"
import { esquema } from "../nucleo/esquema"
import { escreverSecao, lerColunas, lerEstilos, lerSecao, mesmasColunas, type Colunas, type MarcaSecao, type PaginaTema } from "../nucleo/estilos"
import { definirPagina, paginaDoTema } from "./pagina"
import { COLUNAS_PADRAO } from "../paginas/documento"

/**
 * Colunas por seção, como no Word. As colunas do documento ficam no tema; um parágrafo ou título do topo com `secao`
 * abre uma seção contínua com as colunas dele, e a seção vai até o próximo bloco com `secao`. Assim uma página pode
 * ter uma parte em uma coluna, outra em duas e outra em três.
 */
export type AlcanceColunas = "secao" | "selecao" | "daqui" | "documento"
export type EstadoColunas = { colunas: Colunas; temSelecao: boolean; podeMarcar: boolean }

const nos = esquema.nodes
const marcavel = (no: Node) => no.type.name === nos.paragrafo.name || no.type.name === nos.titulo.name
const doDocumento = (doc: Node) => lerEstilos(doc.attrs.tomeEstilos).tema.colunas ?? COLUNAS_PADRAO
type Topo = { no: Node; pos: number }

/** Os blocos do topo do texto, na ordem; no editor eles moram dentro dos grupos (`DocumentoDaVista`). */
function blocosDoTopo(doc: Node): Topo[] {
  const r: Topo[] = []
  doc.forEach((no, offset) => {
    if (no.type.name === "grupo") no.forEach((filho, o) => { r.push({ no: filho, pos: offset + 1 + o }) })
    else r.push({ no, pos: offset })
  })
  return r
}

function indiceEm(topo: Topo[], pos: number): number {
  let a = 0, b = topo.length - 1
  while (a < b) {
    const m = (a + b + 1) >> 1
    if (topo[m].pos <= pos) a = m
    else b = m - 1
  }
  return a
}

/** A seção do bloco `i`: o bloco onde ela começa (`-1`: no começo, pelo tema) e as colunas que valem nela. */
function colunasNo(doc: Node, topo: Topo[], i: number): { colunas: Colunas; marca: number } {
  let marca = -1
  for (let k = Math.min(i, topo.length - 1); k >= 0; k--) {
    const m = marcavel(topo[k].no) ? lerSecao(topo[k].no.attrs.secao) : undefined
    if (!m) continue
    if (marca < 0) marca = k
    // Uma seção de página nova sem colunas próprias continua com as da seção de antes.
    if (m.colunas) return { colunas: m.colunas, marca }
  }
  return { colunas: doDocumento(doc), marca }
}

/** O marcador do bloco com as colunas `c` (sem elas, só a quebra de seção que já houver ali). */
export function comColunas(antigo: unknown, c: Colunas | null): Record<string, unknown> | null {
  const m = lerSecao(antigo)
  return escreverSecao({ ...m, colunas: c ?? undefined })
}

/** As colunas que valem no bloco do topo em `pos` e o bloco onde a seção dele começa (`-1`: no começo, pelo tema). */
export function colunasEm(doc: Node, pos: number): { colunas: Colunas; marca: number } {
  const topo = blocosDoTopo(doc)
  return colunasNo(doc, topo, indiceEm(topo, pos))
}

/** Os blocos do topo que a seleção pega: o fim no começo de um bloco não conta esse bloco. */
function blocosDaSelecao(estado: EditorState, topo: Topo[]): [number, number] {
  const { from, to, $to, empty } = estado.selection
  const i = indiceEm(topo, from)
  let j = indiceEm(topo, to)
  if (!empty && j > i && $to.parentOffset === 0 && $to.depth > 0) j--
  return [i, Math.max(i, j)]
}

export function estadoColunas(estado: EditorState): EstadoColunas {
  const topo = blocosDoTopo(estado.doc)
  const [i] = blocosDaSelecao(estado, topo)
  return { colunas: colunasNo(estado.doc, topo, i).colunas, temSelecao: !estado.selection.empty, podeMarcar: !!topo[i] && marcavel(topo[i].no) }
}

function mudarDocumento(tr: Transaction, doc: Node, c: Colunas) {
  const config = lerEstilos(doc.attrs.tomeEstilos)
  tr.setDocAttribute("tomeEstilos", lerEstilos({ ...config, tema: { ...config.tema, colunas: c } }))
}

/**
 * Aplica as colunas `c`:
 * - `secao`: à seção do cursor (sem seção marcada antes, às colunas do documento);
 * - `selecao`: só aos blocos selecionados, com uma seção antes e outra depois deles;
 * - `daqui`: do bloco do cursor em diante (até a próxima seção);
 * - `documento`: ao documento inteiro, desfazendo as seções.
 * Uma seção começa num parágrafo ou título do topo do documento; numa lista ou tabela o comando não se aplica.
 */
export function aplicarColunas(c: Colunas, alcance: AlcanceColunas): Command {
  return (estado, dispatch) => {
    const colunas = lerColunas(c)
    if (!colunas) return false
    const doc = estado.doc, tr = estado.tr, topo = blocosDoTopo(doc)
    if (!topo.length) return false
    const [i, j] = blocosDaSelecao(estado, topo)
    const marcar = (k: number, valor: Colunas | null) => { tr.setNodeAttribute(topo[k].pos, "secao", comColunas(topo[k].no.attrs.secao, valor)) }
    if (alcance === "selecao" && estado.selection.empty) alcance = "secao"
    if (alcance === "documento") {
      topo.forEach(({ no }, k) => { if (no.attrs.secao != null) marcar(k, null) })
      mudarDocumento(tr, doc, colunas)
    } else if (alcance === "secao") {
      const { marca } = colunasNo(doc, topo, i)
      if (marca < 0) mudarDocumento(tr, doc, colunas)
      else marcar(marca, colunas)
    } else {
      if (!marcavel(topo[i].no)) return false
      const depois = colunasNo(doc, topo, j).colunas
      // No primeiro bloco, a seção é a do documento: muda o tema em vez de marcar o bloco.
      if (i === 0) {
        if (topo[0].no.attrs.secao != null) marcar(0, null)
        mudarDocumento(tr, doc, colunas)
      } else marcar(i, colunas)
      if (alcance === "selecao") {
        for (let k = i + 1; k <= j; k++) if (topo[k].no.attrs.secao != null) marcar(k, null)
        // Depois da seleção, as colunas de antes voltam (no primeiro parágrafo ou título, se a seção já não muda ali).
        for (let k = j + 1; k < topo.length; k++) {
          const { no } = topo[k]
          if (marcavel(no) && lerSecao(no.attrs.secao)?.colunas) break
          if (!marcavel(no)) continue
          if (!mesmasColunas(depois, colunas)) marcar(k, depois)
          break
        }
      }
    }
    if (!tr.docChanged) return true
    dispatch?.(tr.scrollIntoView())
    return true
  }
}

/** Quebra de seção: a seção seguinte começa numa página nova ou na próxima página ímpar (da direita). */
export type QuebraSecao = "pagina" | "direita"
export type EstadoSecao = {
  /** A quebra de seção no bloco do cursor (`null`: nenhuma). */
  comeca: QuebraSecao | null
  /** A página que vale onde está o cursor: a da seção, se ela tiver uma, ou a do documento. */
  pagina: PaginaTema | undefined
  /** O cursor está numa seção que começa numa página nova (a página pode ser só dela). */
  emSecao: boolean
  /** A seção do cursor tem página própria. */
  propria: boolean
  /** Cabe uma quebra de seção aqui: num parágrafo ou título do topo, depois do primeiro bloco ou no meio dele. */
  podeQuebrar: boolean
}

/** A seção de página do bloco `i`: o último bloco até ele com quebra de seção (`-1`: a do começo do capítulo). */
function secaoDePagina(topo: Topo[], i: number): { marca: number; m?: MarcaSecao } {
  for (let k = Math.min(i, topo.length - 1); k > 0; k--) {
    const m = marcavel(topo[k].no) ? lerSecao(topo[k].no.attrs.secao) : undefined
    if (m?.comeca) return { marca: k, m }
  }
  return { marca: -1 }
}

export function estadoSecao(estado: EditorState): EstadoSecao {
  const topo = blocosDoTopo(estado.doc), documento = paginaDoTema(estado.doc.attrs.tomeEstilos)
  if (!topo.length) return { comeca: null, pagina: documento, emSecao: false, propria: false, podeQuebrar: false }
  const [i] = blocosDaSelecao(estado, topo)
  const { marca, m } = secaoDePagina(topo, i)
  const { $from } = estado.selection
  return {
    comeca: marca === i ? m!.comeca! : null, pagina: m?.pagina ?? documento, emSecao: marca >= 0, propria: !!m?.pagina,
    podeQuebrar: marcavel(topo[i].no) && (i > 0 || $from.parentOffset > 0 && $from.parent === topo[i].no),
  }
}

export const mesmaSecao = (a: EstadoSecao, b: EstadoSecao) => a.comeca === b.comeca && a.pagina === b.pagina &&
  a.emSecao === b.emSecao && a.propria === b.propria && a.podeQuebrar === b.podeQuebrar

/**
 * Quebra de seção, como no Word: no meio do parágrafo, divide ali e a parte de baixo abre a seção nova; no começo, a
 * seção começa no próprio parágrafo; no fim, começa no parágrafo seguinte (um parágrafo vazio não fica no .md e
 * levaria a seção embora ao salvar). `null` tira a quebra de seção do bloco do cursor (as colunas dele ficam).
 */
export function quebraDeSecao(tipo: QuebraSecao | null): Command {
  return (estado, dispatch) => {
    let tr = estado.tr
    if (tipo !== null && !estado.selection.empty) tr = tr.deleteSelection()
    const $c = tr.selection.$from
    let topo = blocosDoTopo(tr.doc)
    let i = indiceEm(topo, $c.pos)
    if (!topo[i] || !marcavel(topo[i].no) || $c.parent !== topo[i].no) return false
    if (tipo === null) {
      const m = lerSecao(topo[i].no.attrs.secao)
      if (!m?.comeca) return false
      if (dispatch) dispatch(tr.setNodeAttribute(topo[i].pos, "secao", escreverSecao({ colunas: m.colunas })))
      return true
    }
    if ($c.parentOffset > 0) {
      if (!dispatch) return true
      const seguinte = topo[i + 1]
      if ($c.parentOffset === $c.parent.content.size && seguinte && marcavel(seguinte.no)) {
        tr.setSelection(TextSelection.create(tr.doc, seguinte.pos + 1))
        i += 1
      } else {
        const attrs: Record<string, unknown> = { ...$c.parent.attrs, id: null, ancora: null, secao: null, quebraAntes: null }
        if (Object.hasOwn(attrs, "capitular")) attrs.capitular = false
        tr.split($c.pos, 1, [{ type: $c.parent.type, attrs }])
        tr.setSelection(TextSelection.create(tr.doc, $c.pos + 2))
        topo = blocosDoTopo(tr.doc)
        i = indiceEm(topo, tr.selection.from)
      }
    } else if (i === 0) return false
    if (!dispatch) return true
    const m = lerSecao(topo[i].no.attrs.secao)
    // A quebra de página do parágrafo sobraria: a seção já começa numa página nova.
    tr.setNodeAttribute(topo[i].pos, "secao", escreverSecao({ ...m, comeca: tipo })).setNodeAttribute(topo[i].pos, "quebraAntes", null)
    dispatch(tr.scrollIntoView())
    return true
  }
}

/**
 * Configurar página na seção do cursor: grava a página na quebra de seção de onde ela começa (`undefined` volta à
 * página do documento). Fora de uma seção de página nova, vale para o documento inteiro.
 */
export function definirPaginaDaSecao(pagina: PaginaTema | undefined): Command {
  return (estado, dispatch) => {
    const topo = blocosDoTopo(estado.doc)
    const [i] = blocosDaSelecao(estado, topo)
    const { marca, m } = secaoDePagina(topo, i)
    if (marca < 0) return definirPagina(pagina)(estado, dispatch)
    dispatch?.(closeHistory(estado.tr).setNodeAttribute(topo[marca].pos, "secao", escreverSecao({ ...m, pagina })))
    return true
  }
}
