/**
 * Os comandos das imagens, das formas e das caixas de texto: inserir, mudar o tamanho, o lugar, a volta do texto, o
 * recorte, o giro e a aparência. A imagem é o átomo `imagem` (sozinha num parágrafo, ela é um bloco na coluna); a forma
 * é uma imagem com o SVG embutido no `src`; a caixa de texto é o callout `> [!quadro]`.
 */
import type { Node } from "prosemirror-model"
import { NodeSelection, Plugin, PluginKey, TextSelection, type Command, type EditorState, type Transaction } from "prosemirror-state"
import {
  formaPadrao, infoForma, lerForma, lerQuadro, QUADRO_PADRAO, srcDaForma, TIPO_QUADRO,
  type Forma, type FormaQuadro, type Quadro, type TipoForma,
} from "../nucleo/formas"
import { lerRecorte, lerVisual, normalizarGiro, voltaEfetiva, type Borda, type Filtro, type Livre, type Mascara, type Recorte, type VisualImagem, type Volta } from "../nucleo/imagens"
import { inserirBloco } from "./comandos"

export type PosicaoImagem = "esquerda" | "centro" | "direita" | "largo" | null

export type ImagemSelecionada = {
  tipo: "imagem"
  pos: number
  no: Node
  /** Sozinha no parágrafo: um bloco na coluna (pode ter legenda, posição e volta). */
  sozinha: boolean
  visual: VisualImagem
  volta: Volta
  forma: Forma | null
  posicao: PosicaoImagem
  largura: number | null
  altura: number | null
  alt: string
  /** O parágrafo logo depois é a legenda dela. */
  legenda: boolean
}
export type QuadroSelecionado = {
  tipo: "quadro"
  pos: number
  no: Node
  quadro: Quadro
  /** O cursor está no texto dela (a caixa não está selecionada inteira). */
  dentro: boolean
}
export type ObjetoSelecionado = ImagemSelecionada | QuadroSelecionado

const POSICOES = new Set(["esquerda", "centro", "direita", "largo"])
const ESTILO_LEGENDA = "legenda"
const LEGENDA = /^Figura \d+/u
const ehQuadro = (no: Node) => no.type.name === "caixa" && no.attrs.tipo === TIPO_QUADRO

function legendaDepois(estado: EditorState, paragrafo: number): boolean {
  const $p = estado.doc.resolve(paragrafo)
  const depois = $p.parent.maybeChild($p.index() + 1)
  return !!depois && depois.type.name === "paragrafo" && depois.attrs.estilo === ESTILO_LEGENDA
}

function imagemSelecionada(estado: EditorState): ImagemSelecionada | null {
  const sel = estado.selection
  if (!(sel instanceof NodeSelection) || sel.node.type.name !== "imagem") return null
  const no = sel.node, $pos = estado.doc.resolve(sel.from)
  const sozinha = $pos.parent.type.name === "paragrafo" && $pos.parent.childCount === 1
  const visual = lerVisual(no.attrs), posicao = POSICOES.has(no.attrs.posicao) ? no.attrs.posicao as PosicaoImagem : null
  return {
    tipo: "imagem", pos: sel.from, no, sozinha, visual, volta: voltaEfetiva(visual, posicao), forma: lerForma(no.attrs.forma), posicao,
    largura: typeof no.attrs.largura === "number" ? no.attrs.largura : null,
    altura: typeof no.attrs.altura === "number" ? no.attrs.altura : null,
    alt: String(no.attrs.alt ?? ""), legenda: sozinha && legendaDepois(estado, $pos.before()),
  }
}

function quadroSelecionado(estado: EditorState): QuadroSelecionado | null {
  const sel = estado.selection
  if (sel instanceof NodeSelection && ehQuadro(sel.node)) return { tipo: "quadro", pos: sel.from, no: sel.node, quadro: lerQuadro(sel.node.attrs.quadro), dentro: false }
  const { $from } = sel
  for (let d = $from.depth; d > 0; d--) {
    const no = $from.node(d)
    if (ehQuadro(no)) return { tipo: "quadro", pos: $from.before(d), no, quadro: lerQuadro(no.attrs.quadro), dentro: true }
  }
  return null
}

/** A imagem selecionada (inteira) ou a caixa de texto em que o cursor está. */
export function objetoSelecionado(estado: EditorState): ObjetoSelecionado | null {
  return imagemSelecionada(estado) ?? quadroSelecionado(estado)
}

// ---------- inserir ----------

export type NovaImagem = { src: string; alt?: string; largura?: number | null; altura?: number | null; wiki?: boolean }

/** Insere a imagem como um bloco (o parágrafo vazio do cursor vira a imagem) e a deixa selecionada. */
export function inserirImagem(imagem: NovaImagem, extras: Record<string, unknown> = {}): Command {
  return (estado, dispatch) => {
    const { nodes } = estado.schema
    const atomo = nodes.imagem.create({
      src: imagem.src, alt: imagem.alt ?? "", wiki: imagem.wiki ?? !imagem.src.startsWith("data:"),
      largura: imagem.largura ? Math.round(imagem.largura) : null, altura: imagem.altura ? Math.round(imagem.altura) : null, ...extras,
    })
    const feito = inserirBloco(estado, nodes.paragrafo.create(null, atomo))
    if (!feito) return false
    dispatch?.(feito.tr.setSelection(NodeSelection.create(feito.tr.doc, feito.inicio + 1)).scrollIntoView())
    return true
  }
}

/** Insere uma forma (ou um separador) no tamanho padrão dela; o separador fica no meio da coluna. */
export function inserirForma(tipo: TipoForma): Command {
  const info = infoForma(tipo), forma = formaPadrao(tipo)
  return inserirImagem({ src: srcDaForma(forma, info.largura, info.altura), alt: info.nome, largura: info.largura, altura: info.altura, wiki: false },
    { forma, posicao: "centro" })
}

/** Insere uma caixa de texto (ou balão) com um parágrafo de exemplo selecionado. */
export function inserirQuadro(forma: FormaQuadro = "retangulo"): Command {
  return (estado, dispatch) => {
    const { nodes } = estado.schema
    const balao = forma === "balao" || forma === "pensamento"
    const quadro: Quadro = { ...QUADRO_PADRAO, forma, largura: balao ? 50 : QUADRO_PADRAO.largura }
    const exemplo = balao ? "Fala do balão." : "Texto da caixa."
    const caixa = nodes.caixa.create({ tipo: TIPO_QUADRO, quadro }, [
      nodes.caixa_titulo.create(), nodes.paragrafo.create(null, estado.schema.text(exemplo)),
    ])
    const feito = inserirBloco(estado, caixa)
    if (!feito) return false
    if (dispatch) {
      const inicio = feito.inicio + 1 + caixa.child(0).nodeSize + 1
      dispatch(feito.tr.setSelection(TextSelection.create(feito.tr.doc, inicio, inicio + exemplo.length)).scrollIntoView())
    }
    return true
  }
}

// ---------- mudar a imagem ----------

/** Muda atributos da imagem selecionada, mantendo a seleção nela. A forma tem o SVG refeito no tamanho novo. */
function mudarImagem(calcular: (s: ImagemSelecionada) => Record<string, unknown> | null): Command {
  return (estado, dispatch) => {
    const s = imagemSelecionada(estado)
    if (!s) return false
    const mudancas = calcular(s)
    if (!mudancas) return false
    if (dispatch) {
      const attrs = { ...s.no.attrs, ...mudancas }
      const forma = lerForma(attrs.forma)
      if (forma && typeof attrs.largura === "number" && typeof attrs.altura === "number") attrs.src = srcDaForma(forma, attrs.largura, attrs.altura)
      const tr = estado.tr.setNodeMarkup(s.pos, undefined, attrs)
      dispatch(tr.setSelection(NodeSelection.create(tr.doc, s.pos)))
    }
    return true
  }
}

const arredondar = (v: number, casas = 1) => Math.round(v * 10 ** casas) / 10 ** casas

/** O novo tamanho em px (o do quadro, antes do giro). Sem altura, ela segue a proporção do arquivo. */
export const redimensionar = (largura: number, altura: number | null): Command => mudarImagem(() => {
  if (!(largura >= 4)) return null
  return { largura: Math.round(largura), altura: altura && altura >= 4 ? Math.round(altura) : null }
})

/** O texto alternativo (o que o leitor de tela diz). */
export const definirAlt = (alt: string): Command => mudarImagem(() => ({ alt: alt.replace(/[|\]\n]/gu, " ").trim() }))

/**
 * A volta do texto. "linha" tira a posição livre (a imagem volta ao fluxo); atrás e na frente ficam no lugar em que
 * estão. Quadrado sem lado escolhido põe a imagem à esquerda.
 */
export const definirVolta = (volta: Volta): Command => mudarImagem(s => {
  if (!s.sozinha && volta !== "linha") return null
  if (volta === "linha") return { volta: null, livre: null, posicao: s.posicao === "esquerda" || s.posicao === "direita" ? "centro" : s.posicao }
  const posicao = volta === "quadrado" && s.posicao !== "esquerda" && s.posicao !== "direita" && !s.visual.livre ? "esquerda" : s.posicao
  return { volta, posicao }
})

/** O lado da imagem na coluna (sem posição livre). */
export const definirPosicao = (posicao: PosicaoImagem): Command => mudarImagem(s => s.sozinha ? { posicao, livre: null } : null)

/** A posição livre na página, em mm do canto da folha; null devolve a imagem à coluna. */
export const definirLivre = (livre: Livre | null): Command => mudarImagem(s => {
  if (!s.sozinha) return null
  if (!livre) return { livre: null, volta: s.visual.volta === "atras" || s.visual.volta === "frente" ? null : s.visual.volta }
  return { livre: { x: arredondar(livre.x), y: arredondar(livre.y) }, volta: s.visual.volta ?? (s.volta === "linha" ? "quadrado" : s.volta) }
})

export const girar = (graus: number, somar = true): Command => mudarImagem(s => ({ giro: normalizarGiro(somar ? s.visual.giro + graus : graus) }))

export const espelhar = (eixo: "h" | "v"): Command => mudarImagem(s => {
  const h = eixo === "h" ? !s.visual.espelharH : s.visual.espelharH, v = eixo === "v" ? !s.visual.espelharV : s.visual.espelharV
  return { espelhar: (h ? "h" : "") + (v ? "v" : "") || null }
})

/** O recorte novo (frações do arquivo em cada lado). O quadro muda de tamanho com ele, na mesma escala. */
export const recortar = (recorte: Recorte | null): Command => mudarImagem(s => {
  const novo = recorte ? lerRecorte(recorte) : null
  const antes = s.visual.recorte
  const fracao = (r: Recorte | null) => r ? { l: 1 - r.esquerda - r.direita, a: 1 - r.cima - r.baixo } : { l: 1, a: 1 }
  const a = fracao(antes), d = fracao(novo)
  const mudancas: Record<string, unknown> = { recorte: novo }
  if (s.largura) mudancas.largura = Math.max(4, Math.round(s.largura * d.l / a.l))
  if (s.altura) mudancas.altura = Math.max(4, Math.round(s.altura * d.a / a.a))
  return mudancas
})

export const definirBorda = (borda: Borda | null): Command => mudarImagem(() => ({ borda }))
export const definirSombra = (sombra: boolean): Command => mudarImagem(() => ({ sombra }))
export const definirFiltro = (filtro: Filtro | null): Command => mudarImagem(() => ({ filtro }))
export const definirMascara = (mascara: Mascara | null): Command => mudarImagem(() => ({ mascara }))

/** Muda a cor, o contorno ou o tipo da forma. */
export const mudarForma = (parcial: Partial<Forma>): Command => mudarImagem(s => {
  if (!s.forma) return null
  const forma = { ...s.forma, ...parcial }
  const info = infoForma(forma.tipo)
  return { forma, alt: s.alt === infoForma(s.forma.tipo).nome ? info.nome : s.alt, largura: s.largura ?? info.largura, altura: s.altura ?? info.altura }
})

/** Traz para a frente (+1) ou manda para trás (-1) entre os objetos do mesmo lado do texto. */
export const mudarCamada = (passo: number): Command => (estado, dispatch) => {
  const s = objetoSelecionado(estado)
  if (!s) return false
  if (s.tipo === "imagem") return mudarImagem(i => ({ camada: Math.max(-99, Math.min(99, i.visual.camada + passo)) }))(estado, dispatch)
  return mudarQuadro({ camada: Math.max(-99, Math.min(99, s.quadro.camada + passo)) })(estado, dispatch)
}

/** Apaga a imagem selecionada (e o parágrafo dela, quando ela está sozinha). */
export const apagarImagem: Command = (estado, dispatch) => {
  const s = imagemSelecionada(estado)
  if (!s) return false
  if (dispatch) {
    const $pos = estado.doc.resolve(s.pos)
    const tr = s.sozinha ? estado.tr.delete($pos.before(), $pos.after()) : estado.tr.delete(s.pos, s.pos + s.no.nodeSize)
    dispatch(tr.scrollIntoView())
  }
  return true
}

// ---------- legenda ----------

/** Põe a legenda ("Figura N", como o Word) logo depois da imagem sozinha, com o cursor no fim, ou vai até a que já existe. */
export const inserirLegenda: Command = (estado, dispatch) => {
  const s = imagemSelecionada(estado)
  if (!s || !s.sozinha) return false
  const $pos = estado.doc.resolve(s.pos)
  const depois = $pos.after()
  if (s.legenda) {
    const legenda = estado.doc.nodeAt(depois)!
    dispatch?.(estado.tr.setSelection(TextSelection.create(estado.doc, depois + 1 + legenda.content.size)).scrollIntoView())
    return true
  }
  if (dispatch) {
    let n = 1
    estado.doc.nodesBetween(0, depois, no => {
      if (no.type.name === "paragrafo" && no.attrs.estilo === ESTILO_LEGENDA && LEGENDA.test(no.textContent)) n++
      return !no.isTextblock
    })
    const texto = `Figura ${n}`
    const tr = estado.tr.insert(depois, estado.schema.nodes.paragrafo.create({ estilo: ESTILO_LEGENDA, alinhamento: "centro" }, estado.schema.text(texto)))
    dispatch(tr.setSelection(TextSelection.create(tr.doc, depois + 1 + texto.length)).scrollIntoView())
  }
  return true
}

/** Renumera as legendas "Figura N" na ordem do documento depois de cada mudança. */
export function renumerarLegendas(doc: Node, tr: Transaction): boolean {
  let n = 0, mudou = false
  doc.descendants((no, pos) => {
    if (no.type.name !== "paragrafo") return !no.isTextblock
    if (no.attrs.estilo !== ESTILO_LEGENDA) return false
    const m = LEGENDA.exec(no.textContent)
    if (!m) return false
    const certo = `Figura ${++n}`
    if (m[0] !== certo) {
      const de = tr.mapping.map(pos + 1)
      tr.insertText(certo, de, de + m[0].length)
      mudou = true
    }
    return false
  })
  return mudou
}

export function pluginLegendas(): Plugin {
  return new Plugin({
    key: new PluginKey("tome-legendas"),
    appendTransaction(trs, _antes, estado) {
      if (!trs.some(t => t.docChanged)) return null
      const tr = estado.tr
      return renumerarLegendas(estado.doc, tr) ? tr.setMeta("addToHistory", false) : null
    },
  })
}

// ---------- caixas de texto ----------

/** Muda o desenho ou o lugar da caixa de texto do cursor. */
export function mudarQuadro(parcial: Partial<Quadro>): Command {
  return (estado, dispatch) => {
    const q = quadroSelecionado(estado)
    if (!q) return false
    if (dispatch) {
      const quadro = lerQuadro({ ...q.quadro, ...parcial })
      dispatch(estado.tr.setNodeAttribute(q.pos, "quadro", quadro))
    }
    return true
  }
}

/** Seleciona a caixa de texto inteira (para mover, apagar ou copiar). */
export const selecionarQuadro: Command = (estado, dispatch) => {
  const q = quadroSelecionado(estado)
  if (!q || !q.dentro) return false
  dispatch?.(estado.tr.setSelection(NodeSelection.create(estado.doc, q.pos)))
  return true
}

// ---------- mover ----------

/** Muda de uma vez atributos da imagem selecionada (as alças: tamanho, giro e posição juntos). */
export const ajustarImagem = (parcial: Record<string, unknown>): Command => mudarImagem(() => parcial)

/** Empurra o objeto com posição livre (a imagem ou a caixa selecionada inteira) `dx`, `dy` mm. */
export const empurrar = (dx: number, dy: number): Command => (estado, dispatch) => {
  const s = objetoSelecionado(estado)
  if (!s || s.tipo === "quadro" && s.dentro) return false
  const livre = s.tipo === "imagem" ? s.visual.livre : s.quadro.livre
  if (!livre) return false
  const novo = { x: arredondar(livre.x + dx), y: arredondar(livre.y + dy) }
  return s.tipo === "imagem" ? ajustarImagem({ livre: novo })(estado, dispatch) : mudarQuadro({ livre: novo })(estado, dispatch)
}
