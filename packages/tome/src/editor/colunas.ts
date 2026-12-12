import type { Node } from "prosemirror-model"
import type { Command, EditorState, Transaction } from "prosemirror-state"
import { esquema } from "../nucleo/esquema"
import { lerColunas, lerEstilos, mesmasColunas, type Colunas } from "../nucleo/estilos"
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

function colunasNo(doc: Node, topo: Topo[], i: number): { colunas: Colunas; marca: number } {
  for (let k = Math.min(i, topo.length - 1); k >= 0; k--) {
    const c = marcavel(topo[k].no) ? lerColunas(topo[k].no.attrs.secao) : undefined
    if (c) return { colunas: c, marca: k }
  }
  return { colunas: doDocumento(doc), marca: -1 }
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
    const marcar = (k: number, valor: Colunas | null) => { tr.setNodeAttribute(topo[k].pos, "secao", valor) }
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
          if (marcavel(no) && lerColunas(no.attrs.secao)) break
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
