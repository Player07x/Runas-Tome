import { Mark, type Node } from "prosemirror-model"
import { type Command, EditorState, NodeSelection, Plugin, PluginKey, Selection, TextSelection, type Transaction } from "prosemirror-state"
import { baseKeymap, chainCommands } from "prosemirror-commands"
import { CellSelection, TableMap, cellAround, inSameTable, tableEditing } from "prosemirror-tables"
import { history, redo, undo } from "prosemirror-history"
import { keymap } from "prosemirror-keymap"
import { ReplaceStep } from "prosemirror-transform"
import { DecorationSet, EditorView, type Decoration, type NodeView, type ViewMutationRecord } from "prosemirror-view"
import { coordenadasDe, posicaoNoPonto } from "../paginas/cursor"
import { ConversorDocumento, inclusaoSozinha, modeloDaPagina } from "../paginas/documento"
import type { TextoDoLivro } from "../nucleo/estilos"
import { medidorCanvas, tamanhoDaFonte, type Medidor } from "../paginas/medir"
import type { ModeloPagina } from "../paginas/modelo"
import type { PaginaTema } from "../nucleo/estilos"
import { paginaDoTema } from "./pagina"
import { Paginador, type Composicao } from "../paginas/paginar"
import { linhasDaPagina, type ColunaPosta, type LinhaPosta, type LinhaTabelaPosta, type Pagina } from "../paginas/resultado"
import { localizar, palavraEmVolta, substituirOcorrencias, type OpcoesBusca } from "./busca"
import { dividirGrupos, juntarNaDivisa } from "./comandos"
import { alternarMarca, MARCAS } from "./formatacao"
import { diminuirRecuoLista, enterLista, recuarLista } from "./listas"
import { pluginNotas } from "./notas"
import { apagarSelecaoDeTabela, definirLarguras, proximaCelula, quebraNaCelula, selecaoSobreTabelas } from "./tabelas"
import { DocumentoDaVista, esquemaDoEditor, type IndiceDoDocumento, type GrupoProjetado } from "./documento"
import { camadaDoGrupo, decorar, desenharFolha, geometria, type Caixa } from "./geometria"
import { ImagemVista, vistasDeImagem } from "./imagem-vista"
import { Alcas } from "./alcas"
import { apagarImagem, empurrar, pluginLegendas } from "./objetos"
import { pluginLinksDigitados } from "./links-digitados"

export type RecursoImagem = { url: string; largura?: number; altura?: number }
type Opcoes = {
  resolverImagem?: (src: string) => RecursoImagem | undefined
  /** O texto do livro (corpo, entrelinha, alinhamento, recuo…), que vale onde o parágrafo não escolheu o seu. */
  textoDoLivro?: TextoDoLivro
  /** O Markdown de uma nota incluída (`![[Nota]]` sozinho na linha); null ou undefined se ela não existe. */
  resolverInclusao?: (alvo: string) => string | null | undefined
  abrirBusca?: (substituir?: boolean) => void
  aoMudarSelecao?: (estado: EditorState) => void
  aoEditar?: () => void
  /** Plugins de quem abre o editor; vêm antes dos do motor, para tratar o clique e as teclas primeiro. */
  extras?: Plugin[]
  /** A página no meio da tela (contada de 1) e o total, quando um dos dois muda. */
  aoMudarPagina?: (pagina: number, total: number) => void
  /**
   * Imagens coladas ou soltas no texto (o cursor já está onde elas entram). Diz se vai tratá-las; sem quem as guarde,
   * o editor as ignora.
   */
  receberImagens?: (arquivos: File[]) => boolean
  /** O recorte pelas alças da imagem ligou ou desligou. */
  aoMudarRecorte?: (ligado: boolean) => void
}

/** Os arquivos de imagem de uma colagem ou de um arrasto. */
function imagensDe(dados: DataTransfer | null): File[] {
  return [...dados?.files ?? []].filter(f => /^image\/(?:png|jpeg|gif|webp|avif|svg\+xml|bmp)$/u.test(f.type))
}
type Leiaute = {
  doc: Node
  rolar?: boolean
  indice: IndiceDoDocumento
  composto: Composicao
  geometria: ReturnType<typeof geometria>
  decoracoes: DecorationSet
}
const chave = new PluginKey<Leiaute>("tome-paginas")
const REPAGINAR = "repaginar"

function edicaoCurta(tr: Transaction): boolean {
  const passo = tr.steps[0]
  if (!(passo instanceof ReplaceStep) || tr.steps.length !== 1 || passo.slice.openStart || passo.slice.openEnd ||
    passo.slice.size + passo.to - passo.from > 64) return false
  const conteudo = passo.slice.content
  if (conteudo.size && (conteudo.childCount !== 1 || !conteudo.firstChild?.isText)) return false
  const de = tr.before.resolve(passo.from)
  return de.parent.isTextblock && passo.to <= de.end()
}

const editaveis = new WeakMap<ModeloPagina, Map<number, ModeloPagina>>()
/**
 * O modelo da página no editor: o da página do tema, mais estreito quando a janela não cabe a folha (a partir de 680 px
 * a folha só estreita; abaixo, uma coluna e margens pequenas). O mesmo espaço e a mesma página dão o mesmo objeto.
 */
export function modeloEditavel(espaco: number, pagina?: PaginaTema): ModeloPagina {
  const base = modeloDaPagina(pagina)
  // Positivo: a folha estreitada; negativo: o leiaute do celular.
  const chave = espaco >= 680 ? Math.min(espaco, base.largura) : -Math.max(240, espaco)
  if (chave === base.largura) return base
  let porEspaco = editaveis.get(base)
  if (!porEspaco || porEspaco.size > 32) editaveis.set(base, porEspaco = new Map())
  let modelo = porEspaco.get(chave)
  if (!modelo) {
    modelo = chave > 0 ? { ...base, largura: chave }
      : { ...base, largura: -chave, colunas: 1, margens: { cima: 36, baixo: 36, interna: 24, externa: 24 } }
    porEspaco.set(chave, modelo)
  }
  return modelo
}

function mudouFormatacao(antes: EditorState, depois: EditorState) {
  const a = antes.selection, b = depois.selection
  if (antes.doc.attrs.tomeEstilos !== depois.doc.attrs.tomeEstilos || a.empty !== b.empty) return true
  if (!b.empty) return !a.eq(b) || antes.doc !== depois.doc
  const x = a.$from, y = b.$from
  if (x.start() !== y.start() || x.depth !== y.depth || !x.parent.sameMarkup(y.parent) ||
    !Mark.sameSet(antes.storedMarks ?? x.marks(), depois.storedMarks ?? y.marks())) return true
  // Os atributos da lista e da tarefa ficam nos pais do parágrafo.
  for (let d = x.depth - 1; d > 1; d--) if (!x.node(d).sameMarkup(y.node(d))) return true
  return false
}

function mesmasDecoracoes(a: Decoration[], b: Decoration[]): boolean {
  if (a.length !== b.length) return false
  const ordem = (x: Decoration, y: Decoration) => x.from - y.from || x.to - y.to ||
    String(x.spec.chave).localeCompare(String(y.spec.chave))
  const aa = [...a].sort(ordem), bb = [...b].sort(ordem)
  return aa.every((d, i) => d.from === bb[i].from && d.to === bb[i].to && d.spec.chave === bb[i].spec.chave)
}

function montarDecoracoes(doc: Node, indice: IndiceDoDocumento, geo: Leiaute["geometria"],
  anterior?: Leiaute, tr?: Transaction, origem?: (no: Node) => Node | undefined): DecorationSet {
  if (!anterior) {
    const itens: Decoration[] = []
    for (const [no, caixa] of geo.caixas) {
      const p = indice.localizar(no)
      if (p) itens.push(...decorar(caixa, p.no, p.offset))
    }
    return DecorationSet.create(doc, itens)
  }
  const mapeadas = tr?.docChanged ? anterior.decoracoes.map(tr.mapping, doc) : anterior.decoracoes
  const remover = new Set<Decoration>(), adicionar: Decoration[] = []
  const refazer = new Set(geo.redesenhar)
  // Um passo que troca um trecho apaga as decorações dele, mesmo que devolva os mesmos blocos (ao mesclar células ou
  // ao desfazer): esses blocos têm a mesma caixa e não estariam em `redesenhar`. O mesmo vale para mover um bloco
  // (arrastar a imagem pelo texto): ele sai num passo e volta noutro, o mesmo nó, sem as decorações e com o mesmo
  // desenho. Numa inserção pura, contam só os blocos inteiros que entraram (não o parágrafo em que se digita).
  if (tr?.docChanged && origem) tr.mapping.maps.forEach((mapa, i) => mapa.forEach((velhoDe, velhoAte, novoDe, novoAte) => {
    if (novoAte === novoDe) return
    const insercao = velhoAte === velhoDe
    const resto = tr.mapping.slice(i + 1)
    const de = resto.map(novoDe, -1), ate = resto.map(novoAte, 1)
    doc.nodesBetween(de, ate, (no, pos) => {
      if (!no.isTextblock) return true
      if (insercao && (pos < de || pos + no.nodeSize > ate)) return false
      const o = origem(no)
      if (o) refazer.add(o)
      return false
    })
  }))
  for (const no of refazer) {
    const caixa = geo.caixas.get(no)
    const p = indice.localizar(no)
    if (!p) continue
    const de = p.offset + 1, ate = de + p.no.content.size
    const atuais = mapeadas.find(de, ate, spec => spec.tome).filter(d => d.from < ate && d.to > de)
    const novas = caixa ? decorar(caixa, p.no, p.offset) : []
    // Trocar por decorações iguais faria a vista comparar o grupo inteiro em toda tecla dali em diante.
    if (mesmasDecoracoes(atuais, novas)) continue
    for (const d of atuais) remover.add(d)
    adicionar.push(...novas)
  }
  return mapeadas.remove([...remover]).add(doc, adicionar)
}

// Com o campo limitado ao grupo do cursor, o navegador não passa a seta para o grupo vizinho: o editor passa.
function atravessarDivisa(dir: -1 | 1, estender: boolean): Command {
  return (estado, dispatch, view) => {
    if (!(view instanceof VistaComGrupoAtivo) || !view.campoLimitado) return false
    const { $head } = estado.selection
    if (!$head.depth || !(estado.selection instanceof TextSelection)) return false
    const grupo = $head.index(0)
    const limite = Selection.findFrom(estado.doc.resolve(dir < 0 ? $head.before(1) : $head.after(1)), -dir, true)
    if (!limite || limite.head !== $head.pos || (dir < 0 ? grupo === 0 : grupo === estado.doc.childCount - 1)) return false
    const destino = Selection.findFrom(estado.doc.resolve(dir < 0 ? $head.before(1) : $head.after(1)), dir, true)
    if (!destino) return false
    const ancora = estender ? estado.selection.anchor : destino.head
    dispatch?.(estado.tr.setSelection(TextSelection.create(estado.doc, ancora, destino.head)).scrollIntoView())
    return true
  }
}

class BlocoVista implements NodeView {
  dom: HTMLElement
  contentDOM: HTMLElement
  constructor(private no: Node, documento: Document) {
    let tag = "p"
    if (no.type === esquemaDoEditor.nodes.titulo) tag = `h${Math.min(6, Math.max(1, Number(no.attrs.nivel) || 1))}`
    else if (no.type === esquemaDoEditor.nodes.bloco_codigo) tag = "pre"
    else if (no.type === esquemaDoEditor.nodes.caixa_titulo) tag = "header"
    this.dom = documento.createElement(tag)
    this.dom.className = "tome-bloco"
    // O bloco posto na página é absoluto, e o Chromium não separa o texto de blocos absolutos: o corretor lia o fim de
    // um bloco colado ao começo do seguinte ("ArquétiposGanhando") e marcava as duas palavras. O texto mora num
    // elemento de bloco comum, que separa os parágrafos para o corretor, a cópia e as palavras, sem mudar o lugar de nada.
    this.contentDOM = this.dom.appendChild(documento.createElement("span"))
    this.contentDOM.className = "tome-texto"
    if (tag === "header") this.dom.dataset.tomeTituloCaixa = ""
    if (tag === "pre") this.dom.dataset.tomeLinguagem = String(no.attrs.linguagem ?? "")
    this.marcarInclusao()
  }
  /** O parágrafo que é só uma inclusão fica por cima do texto da nota, que o papel pinta: o dele não aparece. */
  private marcarInclusao() {
    const alvo = inclusaoSozinha(this.no)
    if (alvo === null) { delete this.dom.dataset.tomeInclusao; this.dom.removeAttribute("aria-label"); return }
    this.dom.dataset.tomeInclusao = ""
    this.dom.setAttribute("aria-label", `Inclusão de ${alvo.replace(/^#/, "") || "nota"}`)
  }
  update(no: Node): boolean {
    // Sem mudar o tipo nem os atributos, o ProseMirror reaproveita o bloco (como fazia sem este método).
    if (!no.sameMarkup(this.no)) return false
    this.no = no
    this.marcarInclusao()
    return true
  }
  ignoreMutation(m: ViewMutationRecord) {
    return m.type === "attributes" && m.target === this.dom
  }
}

// A chamada da nota e a referência cruzada mostram o texto que a composição deu (o número da nota na ordem do texto;
// o título ou a página do destino), não o que está no Markdown.
class RotuloVista implements NodeView {
  dom: HTMLElement
  constructor(private no: Node, documento: Document, decoracoes: readonly Decoration[]) {
    this.dom = documento.createElement("span")
    this.dom.className = "tome-atomo"
    this.dom.dataset.tomeAtomo = no.type.name
    if (no.type.name === "nota_ref") this.dom.setAttribute("role", "doc-noteref")
    this.pintar(decoracoes)
  }
  private pintar(decoracoes: readonly Decoration[]) {
    const reserva = this.no.type.name === "nota_ref" ? String(this.no.attrs.rotulo ?? "") || "*" : String(this.no.attrs.alvo ?? "").replace(/^#\^?/, "")
    const rotulo = decoracoes.map(d => d.spec.rotulo as unknown).find(r => typeof r === "string") ?? reserva
    if (this.dom.textContent !== rotulo) this.dom.textContent = rotulo
    if (this.no.type.name === "nota_ref") this.dom.setAttribute("aria-label", "Nota " + rotulo)
  }
  update(no: Node, decoracoes: readonly Decoration[]): boolean {
    if (no.type !== this.no.type) return false
    this.no = no
    this.pintar(decoracoes)
    return true
  }
  ignoreMutation() { return true }
}

class GrupoVista implements NodeView {
  dom: HTMLElement
  contentDOM: HTMLElement
  constructor(private no: Node, documento: Document, private elementos: WeakMap<Node, HTMLElement>) {
    this.dom = this.contentDOM = documento.createElement("div")
    this.dom.className = "tome-grupo"
    this.elementos.set(no, this.dom)
  }
  update(no: Node): boolean {
    if (no.type !== this.no.type) return false
    this.elementos.delete(this.no)
    this.no = no
    this.elementos.set(no, this.dom)
    return true
  }
  ignoreMutation(m: ViewMutationRecord) { return m.type === "attributes" && m.target === this.dom }
  destroy() { this.elementos.delete(this.no) }
}

// O Chrome Android reconstrói a árvore do campo editável ao atualizar texto ou seleção.
class VistaComGrupoAtivo extends EditorView {
  private grupoAtivo?: HTMLElement
  private pronto = false
  private usandoCampoInteiro = true

  prepararGrupo() {
    this.pronto = true
    this.ativarCampo(this.state, false)
  }

  override hasFocus() {
    return this.usandoCampoInteiro ? super.hasFocus() : !!this.grupoAtivo && this.root.activeElement === this.grupoAtivo
  }

  get campoLimitado() { return !this.usandoCampoInteiro }

  // Só uma seleção que cobre mais de um grupo precisa do campo inteiro. Na divisa, as setas, o Backspace e o Delete
  // atravessam pelos comandos do editor (atravessarDivisa e juntarNaDivisa), sem o navegador.
  private campoInteiro(estado: EditorState) {
    const { $anchor, $head } = estado.selection
    return estado.doc.childCount < 16 || !$anchor.depth || !$head.depth || $anchor.index(0) !== $head.index(0)
  }

  private ativarCampo(estado: EditorState, focar: boolean) {
    if (!this.pronto) return
    const inteiro = this.campoInteiro(estado)
    const cursor = estado.selection.$head
    const grupo = inteiro ? undefined : this.nodeDOM(cursor.before(1))
    if (!inteiro && !(grupo instanceof HTMLElement)) return
    if (grupo !== this.grupoAtivo) {
      const antigo = this.grupoAtivo
      if (antigo) {
        antigo.removeAttribute("contenteditable")
        antigo.removeAttribute("role")
        antigo.removeAttribute("aria-label")
        antigo.removeAttribute("aria-multiline")
        antigo.removeAttribute("tabindex")
      }
      if (grupo instanceof HTMLElement) {
        grupo.contentEditable = "true"
        grupo.setAttribute("role", "textbox")
        grupo.setAttribute("aria-label", "Trecho do documento paginado")
        grupo.setAttribute("aria-multiline", "true")
        grupo.tabIndex = 0
      }
      this.grupoAtivo = grupo instanceof HTMLElement ? grupo : undefined
    }
    if (inteiro !== this.usandoCampoInteiro) {
      this.usandoCampoInteiro = inteiro
      this.dom.contentEditable = String(inteiro)
      this.dom.setAttribute("role", inteiro ? "textbox" : "group")
      if (inteiro) this.dom.setAttribute("aria-multiline", "true")
      else this.dom.removeAttribute("aria-multiline")
    }
    const campo = this.grupoAtivo ?? this.dom
    if (focar && this.root.activeElement !== campo) {
      campo.focus({ preventScroll: true })
      return true
    }
    return false
  }

  private sincronizarSelecao() {
    const { anchor, head } = this.state.selection
    const de = this.domAtPos(anchor, 1), ate = anchor === head ? de : this.domAtPos(head, -1)
    this.dom.ownerDocument.getSelection()?.setBaseAndExtent(de.node, de.offset, ate.node, ate.offset)
  }

  override focus() {
    this.ativarCampo(this.state, true)
    if (this.usandoCampoInteiro) super.focus()
    else this.sincronizarSelecao()
  }

  override updateState(estado: EditorState) {
    const focada = this.hasFocus() && !this.composing
    const mesmoDocumento = estado.doc === this.state.doc
    const novoFoco = focada && mesmoDocumento && this.ativarCampo(estado, true)
    super.updateState(estado)
    if (focada && (mesmoDocumento ? novoFoco : this.ativarCampo(estado, true))) this.sincronizarSelecao()
  }
}

class Janela {
  private fundos: HTMLElement[] = []
  private colocadas = new WeakMap<HTMLElement, Caixa>()
  private gruposColocados = new WeakMap<HTMLElement, { topo: number; altura: number; reserva: number }>()
  private vistos = new WeakSet<Node>()
  private gruposComNotas = new WeakSet<Node>()
  private gruposPendentes = new Set<Node>()
  private pendentes = new Set<Node>()
  private geoAnterior?: Leiaute["geometria"]
  private fundosGeo?: Leiaute["geometria"]
  private frame = 0
  private canalRepaginacao = new MessageChannel()
  private repaginacaoAgendada = false
  private lote = 0
  private razaoBusca?: { doc: Node; pos: number; y: number; alinhar?: boolean }
  private ultimaSelecao?: { doc: Node; pos: number; fim: number }
  private janela: Window
  private evento: Element | null = null
  private topoDaVista = 0
  private alturaDaVista: number
  private larguraDoPalco?: number
  private alturaDoLivro?: number
  /** O zoom do palco: as posições do leiaute ficam em px da página, as da tela multiplicadas por ela. */
  escala = 1
  private paginaAvisada = ""

  constructor(private view: EditorView, private fundo: HTMLElement, private palco: HTMLElement, private origemDe: (no: Node) => Node | undefined, private gruposDOM: WeakMap<Node, HTMLElement>, private sincronizarLeiaute: () => void, private aoMudarPagina?: (pagina: number, total: number) => void) {
    this.janela = view.dom.ownerDocument.defaultView!
    this.canalRepaginacao.port1.onmessage = () => {
      if (!this.repaginacaoAgendada) return
      this.repaginacaoAgendada = false
      this.sincronizarLeiaute()
    }
    this.topoDaVista = view.dom.getBoundingClientRect().top
    this.alturaDaVista = this.janela.innerHeight
    this.janela.addEventListener("resize", this.agendar)
    this.janela.addEventListener("scroll", this.agendar, { capture: true, passive: true })
    view.dom.ownerDocument.addEventListener("selectionchange", this.agendar, true)
    this.atualizar()
  }

  fechar() {
    this.janela.removeEventListener("resize", this.agendar)
    this.janela.removeEventListener("scroll", this.agendar, true)
    this.view.dom.ownerDocument.removeEventListener("selectionchange", this.agendar, true)
    this.janela.cancelAnimationFrame(this.frame)
    this.canalRepaginacao.port1.close()
    this.canalRepaginacao.port2.close()
    if (this.lote) this.janela.cancelIdleCallback(this.lote)
  }

  private agendar = () => {
    if (!this.frame) this.frame = this.janela.requestAnimationFrame(() => {
      try {
        this.repaginacaoAgendada = false
        this.sincronizarLeiaute()
        this.ajustarBusca()
        this.topoDaVista = this.view.dom.getBoundingClientRect().top
        this.alturaDaVista = this.janela.innerHeight
        this.visiveis()
        this.atualizarFundos(chave.getState(this.view.state)!.geometria)
        this.avisarPagina()
      } finally { this.frame = 0 }
    })
  }

  private agendarRepaginacao() {
    if (!this.repaginacaoAgendada && !this.view.composing) {
      // A digitação já está no DOM. Usa o intervalo até o quadro para repaginar antes da pintura.
      this.repaginacaoAgendada = true
      this.canalRepaginacao.port2.postMessage(null)
    }
    this.agendar()
  }

  private posicaoDaSelecao(aceitarFora = false): { pos: number; fim: number; y: number; alinhar: boolean } | undefined {
    const s = this.view.dom.ownerDocument.getSelection()
    if (!s?.rangeCount || s.isCollapsed || !s.anchorNode || !s.focusNode ||
      !this.view.dom.contains(s.anchorNode) || !this.view.dom.contains(s.focusNode)) return
    const de = this.view.posAtDOM(s.anchorNode, s.anchorOffset), ate = this.view.posAtDOM(s.focusNode, s.focusOffset)
    const r = s.getRangeAt(0).getBoundingClientRect()
    const visivel = r.height > 0 && r.bottom >= 0 && r.top < this.janela.innerHeight
    if (visivel || aceitarFora) return { pos: Math.min(de, ate), fim: Math.max(de, ate), y: r.top, alinhar: !visivel }
  }

  private ajustarBusca() {
    const selecao = this.posicaoDaSelecao(true)
    const doc = this.view.state.doc, anterior = this.ultimaSelecao
    // A seleção de window.find pode existir antes de o Chrome entregar selectionchange.
    const nova = selecao && (anterior?.doc !== doc || anterior.pos !== selecao.pos || anterior.fim !== selecao.fim)
    this.ultimaSelecao = selecao && { doc, pos: selecao.pos, fim: selecao.fim }
    const alvo = this.razaoBusca ?? (selecao && (selecao.alinhar ? nova : this.pendentes.size) ? selecao : undefined)
    this.razaoBusca = undefined
    if (!alvo || "doc" in alvo && alvo.doc !== this.view.state.doc) return
    const antes = this.view.dom.ownerDocument.getSelection()
    if (!antes || antes.isCollapsed) return
    this.posicionarSelecao(alvo.pos)
    const depois = antes.getRangeAt(0).getBoundingClientRect()
    if (alvo.alinhar) {
      if (depois.height > 0 && depois.bottom >= 0 && depois.top < this.janela.innerHeight) return
      const inicio = antes.getRangeAt(0).startContainer
      const el = inicio instanceof Element ? inicio : inicio.parentElement
      el?.scrollIntoView({ block: "center", inline: "nearest" })
      return
    }
    if (Math.abs(depois.top - alvo.y) <= 1) return
    const pai = this.evento instanceof HTMLElement && this.evento.contains(this.view.dom) ? this.evento : null
    if (pai && pai !== this.view.dom.ownerDocument.scrollingElement) pai.scrollBy(0, depois.top - alvo.y)
    else this.janela.scrollBy(0, depois.top - alvo.y)
  }

  private por(no: Node, l: Leiaute) {
    const pos = l.indice.localizar(no)?.offset
    const el = pos === undefined ? null : this.view.nodeDOM(pos)
    if (!(el instanceof HTMLElement)) return
    const caixa = l.geometria.caixas.get(no)
    const colocada = this.colocadas.get(el)
    if (caixa === colocada) return
    if (caixa) {
      if (!colocada) el.dataset.tomePosto = ""
      if (colocada?.topo !== caixa.topo) el.style.top = `calc(${caixa.topo}px - var(--tome-topo-grupo, 0px))`
      if (colocada?.esquerda !== caixa.esquerda) el.style.left = `${caixa.esquerda}px`
      if (colocada?.altura !== caixa.altura) el.style.height = `${caixa.altura}px`
      // Só a célula de tabela tem largura: as outras caixas vão até a borda direita, para o clique ao lado do texto.
      if (colocada?.largura !== caixa.largura) el.style.width = caixa.largura === undefined ? "" : `${caixa.largura}px`
      this.colocadas.set(el, caixa)
    } else {
      delete el.dataset.tomePosto
      el.style.top = ""
      el.style.left = ""
      el.style.height = ""
      el.style.width = ""
      this.colocadas.delete(el)
    }
  }

  private posicionarGrupo(grupo: GrupoProjetado, leiaute: Leiaute, rodape: number): number {
    const el = this.gruposDOM.get(grupo.no)
    if (!el) return rodape
    let topo = Infinity, base = 0, extras = 0
    const caixas: Caixa[] = []
    for (const [original, local] of grupo.originais) {
      const caixa = leiaute.geometria.caixas.get(original)
      if (caixa) {
        caixas.push(caixa)
        topo = Math.min(topo, caixa.topo)
        base = Math.max(base, caixa.topo + caixa.altura)
      } else if (local.no.isTextblock) extras++
    }
    if (!Number.isFinite(topo)) topo = rodape
    // Uma definição de nota sem chamada continua disponível depois do papel, no mesmo campo editável.
    const reserva = extras ? Math.max(0, rodape - topo) : 0
    const altura = Math.max(1, base - topo, reserva)
    const anterior = this.gruposColocados.get(el)
    if (anterior?.topo !== topo || anterior.altura !== altura || anterior.reserva !== reserva) {
      if (anterior?.topo !== topo) el.style.setProperty("--tome-topo-grupo", `${topo}px`)
      if (anterior?.altura !== altura) el.style.height = `${altura}px`
      if (anterior?.reserva !== reserva) el.style.paddingTop = `${reserva}px`
      this.gruposColocados.set(el, { topo, altura, reserva })
    }
    el.toggleAttribute("data-tome-grupo-extras", !!extras)
    const camada = camadaDoGrupo(caixas)
    const z = camada === null ? "" : String(camada)
    if (el.style.zIndex !== z) el.style.zIndex = z
    this.vistos.add(grupo.no)
    this.gruposPendentes.delete(grupo.no)
    if (!extras) { this.gruposComNotas.delete(grupo.no); return rodape }
    this.gruposComNotas.add(grupo.no)
    return Math.max(rodape + 20, topo + el.scrollHeight + 8)
  }

  private porNoCursor(posicao: number, leiaute: Leiaute) {
    const pos = this.view.state.doc.resolve(Math.min(this.view.state.doc.content.size, Math.max(0, posicao)))
    const no = this.origemDe(pos.parent)
    if (no) {
      this.por(no, leiaute)
      this.pendentes.delete(no)
    }
  }

  posicionarSelecao(pos?: number) {
    const l = chave.getState(this.view.state)!
    if (l.doc === this.view.state.doc) this.porNoCursor(pos ?? this.view.state.selection.head, l)
  }

  observarRolagem = (e: Event) => {
    this.evento = e.target instanceof Element ? e.target : null
    if (this.pendentes.size && !this.razaoBusca) {
      const alvo = this.posicaoDaSelecao()
      if (alvo) this.razaoBusca = { ...alvo, doc: this.view.state.doc }
    }
  }

  atualizar() {
    const l = chave.getState(this.view.state)!, g = l.geometria
    if (l.doc !== this.view.state.doc) { this.agendarRepaginacao(); return }
    if (this.geoAnterior === g) return
    const inicial = !this.geoAnterior
    for (const no of g.mudaram) {
      const local = l.indice.localizar(no)
      if (local) this.gruposPendentes.add(local.grupo)
      if (local && g.caixas.get(no)) this.pendentes.add(no)
      else {
        this.pendentes.delete(no)
        if (local) this.por(no, l)
      }
    }
    let rodape = g.altura
    for (const grupo of l.indice.grupos) {
      const novo = !this.vistos.has(grupo.no)
      // Um bloco que passa para outro grupo (o Enter num parágrafo vazio divide o grupo; o Backspace na divisa junta
      // dois; a divisão dos grupos grandes) ganha um elemento novo do ProseMirror, sem posição, mesmo com a caixa igual.
      // O `por` só mexe no elemento que ainda não tem a caixa certa.
      if (novo) for (const original of grupo.originais.keys()) if (g.caixas.get(original)) this.pendentes.add(original)
      if (novo || this.gruposPendentes.has(grupo.no) || this.gruposComNotas.has(grupo.no)) {
        rodape = this.posicionarGrupo(grupo, l, rodape)
      }
    }
    this.gruposPendentes.clear()
    this.geoAnterior = g
    // Com seções de folhas diferentes (uma em paisagem), o palco tem a largura da folha mais larga.
    const largura = g.folhas.reduce((maior, f) => Math.max(maior, f.pagina.modelo.largura), 0)
    if (this.larguraDoPalco !== largura) {
      this.palco.style.width = `${largura}px`
      this.larguraDoPalco = largura
    }
    if (this.alturaDoLivro !== rodape) {
      this.view.dom.style.minHeight = `${rodape}px`
      this.alturaDoLivro = rodape
    }
    if (inicial) {
      this.atualizarFundos(g)
      for (const no of this.pendentes) this.por(no, l)
      this.pendentes.clear()
    } else {
      this.posicionarSelecao()
      this.visiveis()
      this.agendar()
    }
  }

  private atualizarFundos(g: Leiaute["geometria"]) {
    if (this.fundosGeo === g) return
    const doc = this.view.dom.ownerDocument
    while (this.fundos.length > g.folhas.length) this.fundos.pop()!.remove()
    g.folhas.forEach((folha, i) => {
      if (folha.fundo === this.fundosGeo?.folhas[i]?.fundo) return
      const el = desenharFolha(doc, folha)
      if (this.fundos[i]) this.fundos[i].replaceWith(el)
      else this.fundo.append(el)
      this.fundos[i] = el
    })
    this.fundosGeo = g
  }

  /** Agenda o redesenho (depois de mudar o zoom, por exemplo). */
  redesenhar() { this.agendar() }

  private avisarPagina() {
    if (!this.aoMudarPagina) return
    const l = chave.getState(this.view.state)!
    const folhas = l.geometria.folhas
    if (!folhas.length) return
    const meio = (this.alturaDaVista / 2 - this.topoDaVista) / this.escala
    const i = folhas.findIndex(f => meio < f.base)
    const pagina = i < 0 ? folhas.length : i + 1
    const chaveAviso = pagina + "/" + folhas.length
    if (chaveAviso === this.paginaAvisada) return
    this.paginaAvisada = chaveAviso
    this.aoMudarPagina(pagina, folhas.length)
  }

  private visiveis() {
    if (!this.pendentes.size) return
    const l = chave.getState(this.view.state)!
    if (l.doc !== this.view.state.doc) return
    // Ler innerHeight depois de mudar as posições força o Chrome a calcular o layout no meio da transação.
    const inicio = (-this.topoDaVista - 96) / this.escala, fim = (-this.topoDaVista + this.alturaDaVista + 96) / this.escala
    for (const folha of l.geometria.folhas) {
      if (folha.topo > fim) break
      if (folha.base < inicio) continue
      for (const no of folha.partes.keys()) {
        if (this.pendentes.delete(no)) this.por(no, l)
      }
    }
    this.agendarLote()
  }

  private agendarLote() {
    if (!this.lote && this.pendentes.size) this.lote = this.janela.requestIdleCallback(this.aplicarLote, { timeout: 100 })
  }

  private aplicarLote = (prazo: IdleDeadline) => {
    this.lote = 0
    const l = chave.getState(this.view.state)!
    if (l.doc !== this.view.state.doc) return
    let feitos = 0
    for (const no of this.pendentes) {
      if (feitos >= 64 || feitos && !prazo.didTimeout && prazo.timeRemaining() <= 1) break
      this.por(no, l)
      this.pendentes.delete(no)
      feitos++
    }
    this.agendarLote()
  }
}

export type ResultadoBusca = { total: number; atual: number }

const palavras = new Intl.Segmenter("pt-BR", { granularity: "word" })

/** A palavra (ou o espaço, ou a pontuação) em volta do ponto, como o clique duplo do Word. */
export function palavraEm(bloco: Node, offset: number): [number, number] {
  const texto = bloco.textBetween(0, bloco.content.size, "\n", "\ufffc")
  let anterior: { de: number; ate: number; palavra: boolean } | undefined
  for (const s of palavras.segment(texto)) {
    const atual = { de: s.index, ate: s.index + s.segment.length, palavra: !!s.isWordLike }
    if (offset < atual.ate) {
      // No fim exato de uma palavra (antes do espaço), vale a palavra.
      const escolhido = !atual.palavra && anterior?.palavra && anterior.ate === offset ? anterior : atual
      return [escolhido.de, escolhido.ate]
    }
    anterior = atual
  }
  return anterior && anterior.ate === offset ? [anterior.de, anterior.ate] : [offset, offset]
}

function rolagemDe(el: HTMLElement): HTMLElement | null {
  const janela = el.ownerDocument.defaultView!
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = janela.getComputedStyle(p)
    if ((overflowY === "auto" || overflowY === "scroll") && p.scrollHeight > p.clientHeight) return p
  }
  return el.ownerDocument.scrollingElement as HTMLElement | null
}

export class EditorPaginado {
  readonly view: EditorView
  private documento = new DocumentoDaVista()
  private modelo: ModeloPagina
  private medidor: Medidor
  private conversor: ConversorDocumento
  private paginador: Paginador
  private janela?: Janela
  private compondo = false
  private frame = 0
  private fecharResize: () => void
  private posicaoVertical: number | null = null
  private gesto: { x: number; y: number; t: number; toque: boolean } | null = null
  /** O clique já resolvido no `mousedown` (o `click` que vem depois não decide de novo). */
  private cliqueResolvido = false
  private fecharArrasto?: () => void
  private escala = 1
  private espaco: number
  private alcas?: Alcas

  constructor(private palco: HTMLElement, editor: HTMLElement, fundo: HTMLElement, doc: Node, largura: number, opcoes: Opcoes = {}) {
    this.espaco = largura
    this.modelo = modeloEditavel(largura, paginaDoTema(doc.attrs.tomeEstilos))
    this.medidor = medidorCanvas()
    this.paginador = new Paginador(this.medidor)
    this.conversor = new ConversorDocumento(this.medidor, { ...opcoes.textoDoLivro, dimensoesImagem: src => {
      const im = opcoes.resolverImagem?.(src)
      return im?.largura && im.altura ? { largura: im.largura, altura: im.altura } : undefined
    }, ...opcoes.resolverInclusao ? { inclusao: (alvo: string) => opcoes.resolverInclusao!(alvo) } : {} })
    const montar = (doc: Node, anterior?: Leiaute, tr?: Transaction): Leiaute => {
      const indice = this.documento.projetar(doc)
      this.modelo = this.modeloPara(doc)
      const livro = { secoes: this.conversor.secoesDeGrupos(indice.grupos.map(g => g.conteudo), { modelo: this.modelo }, doc.attrs.tomeEstilos, this.modelo.colunas === 1, this.paginaDeSecao) }
      let composto = anterior ? this.paginador.recompor(livro, anterior.composto) : this.paginador.compor(livro)
      // O sumário mostra a página de cada título: se alguma mudou, compõe de novo com os números novos.
      for (let i = 0; i < 3 && this.conversor.atualizarPaginas(composto); i++) {
        const refeito = { secoes: this.conversor.secoesDeGrupos(indice.grupos.map(g => g.conteudo), { modelo: this.modelo }, doc.attrs.tomeEstilos, this.modelo.colunas === 1, this.paginaDeSecao) }
        composto = this.paginador.recompor(refeito, composto)
      }
      const geo = geometria(composto, anterior?.geometria)
      return { doc, indice, composto, geometria: geo, decoracoes: montarDecoracoes(doc, indice, geo, anterior, tr, no => this.documento.origem(no)) }
    }
    const gruposDOM = new WeakMap<Node, HTMLElement>()
    const plugin = new Plugin<Leiaute>({
      key: chave,
      state: {
        init: (_, s) => montar(s.doc),
        apply: (tr, l) => {
          if (!tr.docChanged && !tr.getMeta(chave)) {
            return tr.scrolledIntoView && l.doc !== tr.doc && !l.rolar ? { ...l, rolar: true } : l
          }
          // O ProseMirror aplica texto e seleção já. As quebras da digitação curta saem juntas antes da pintura.
          if (tr.docChanged && (this.compondo || edicaoCurta(tr))) {
            return { ...l, rolar: l.rolar || tr.scrolledIntoView, decoracoes: l.decoracoes.map(tr.mapping, tr.doc) }
          }
          return this.compondo ? l : montar(tr.doc, l, tr)
        },
      },
      props: {
        attributes: { class: "tome-superficie", role: "textbox", "aria-label": "Documento paginado", "aria-multiline": "true" },
        decorations: s => chave.getState(s)!.decoracoes,
        nodeViews: {
          grupo: (n, v) => new GrupoVista(n, v.dom.ownerDocument, gruposDOM),
          paragrafo: (n, v) => new BlocoVista(n, v.dom.ownerDocument),
          titulo: (n, v) => new BlocoVista(n, v.dom.ownerDocument),
          bloco_codigo: (n, v) => new BlocoVista(n, v.dom.ownerDocument),
          caixa_titulo: (n, v) => new BlocoVista(n, v.dom.ownerDocument),
          nota_ref: (n, v, _p, decoracoes) => new RotuloVista(n, v.dom.ownerDocument, decoracoes),
          referencia: (n, v, _p, decoracoes) => new RotuloVista(n, v.dom.ownerDocument, decoracoes),
          imagem: (n, v, getPos) => new ImagemVista(n, v.dom.ownerDocument, src => opcoes.resolverImagem?.(src)?.url, getPos),
        },
        handleDOMEvents: {
          compositionstart: () => { this.compondo = true; return false },
          compositionend: () => { this.terminarComposicao(); return false },
          pointerdown: (_, e) => { this.cliqueResolvido = false; this.gesto = { x: e.clientX, y: e.clientY, t: performance.now(), toque: e.pointerType === "touch" }; return false },
          mousedown: (v, e) => this.apertar(v, e),
          dragover: (_, e) => {
            if (!opcoes.receberImagens || !e.dataTransfer?.types.includes("Files")) return false
            e.preventDefault()
            e.dataTransfer.dropEffect = "copy"
            return true
          },
          // Na divisa entre duas colunas de uma tabela, o ponteiro mostra que dá para arrastar.
          mousemove: (v, e) => {
            if (e.buttons) return false
            const sobre = !!this.divisaNoPonto(v, e.clientX, e.clientY)
            if (sobre !== (v.dom.style.cursor === "col-resize")) v.dom.style.cursor = sobre ? "col-resize" : ""
            return false
          },
          pointercancel: () => { this.gesto = null; return false },
          pointerup: (v, e) => {
            // No papel em branco, o Android pode terminar um toque sem emitir click.
            if (e.pointerType !== "touch" || e.target !== v.dom || !this.gesto) return false
            return this.posicionarCursor(v, e)
          },
          click: (v, e) => {
            if (this.cliqueResolvido) { this.cliqueResolvido = false; e.preventDefault(); return true }
            return e.detail === 1 && this.posicionarCursor(v, e)
          },
        },
        handleKeyDown: (v, e) => this.teclado(v, e),
        handlePaste: (_, e) => {
          const arquivos = imagensDe(e.clipboardData)
          return !!arquivos.length && !!opcoes.receberImagens?.(arquivos)
        },
        handleDrop: (v, e) => {
          const arquivos = imagensDe(e.dataTransfer)
          if (!arquivos.length || !opcoes.receberImagens) return false
          // As imagens entram onde caíram, pelo leiaute do Tome.
          const ponto = this.pontoNoDocumento(v, e.clientX, e.clientY, true)
          if (ponto) v.dispatch(v.state.tr.setSelection(Selection.near(v.state.doc.resolve(ponto.pos))))
          e.preventDefault()
          return opcoes.receberImagens(arquivos)
        },
        handleScrollToSelection: v => {
          if (!this.compondo && chave.getState(v.state)!.doc !== v.state.doc) return true
          this.janela?.posicionarSelecao()
          return false
        },
      },
      view: v => {
        this.janela = new Janela(v, fundo, palco, no => this.documento.origem(no), gruposDOM, this.sincronizarLeiaute, opcoes.aoMudarPagina)
        this.janela.escala = this.escala
        this.alcas = new Alcas({
          view: v, palco, escala: () => this.escala,
          leiaute: () => {
            const l = chave.getState(v.state)!
            return { composto: l.composto, indice: l.indice, folhas: l.geometria.folhas }
          },
          ponto: (x, y) => this.pontoNoDocumento(v, x, y, true),
          aoMudarRecorte: opcoes.aoMudarRecorte,
        })
        v.dom.ownerDocument.defaultView!.addEventListener("scroll", this.janela.observarRolagem, { capture: true, passive: true })
        return { update: () => { this.janela?.atualizar(); this.alcas?.atualizar() }, destroy: () => {
          v.dom.ownerDocument.defaultView!.removeEventListener("scroll", this.janela!.observarRolagem, true)
          this.janela?.fechar()
          this.alcas?.fechar()
        } }
      },
    })
    const state = EditorState.create({
      doc: this.documento.abrir(doc),
      plugins: [
        ...opcoes.extras ?? [], history(), plugin, pluginLegendas(), pluginLinksDigitados(),
        new Plugin({ appendTransaction: (trs, _, estado) => this.compondo ? null : dividirGrupos(trs, estado) }),
        keymap({
          "Mod-z": undo, "Mod-y": redo, "Mod-Shift-z": redo,
          ...Object.fromEntries(MARCAS.map(({ nome, atalho }) => [atalho, alternarMarca(nome)])),
          "Mod-f": () => { if (!opcoes.abrirBusca) return false; opcoes.abrirBusca(); return true },
          "Mod-h": () => { if (!opcoes.abrirBusca) return false; opcoes.abrirBusca(true); return true },
          Tab: chainCommands(proximaCelula(1), recuarLista), "Shift-Tab": chainCommands(proximaCelula(-1), diminuirRecuoLista), Enter: chainCommands(quebraNaCelula, enterLista),
          Backspace: chainCommands(apagarImagem, apagarSelecaoDeTabela, juntarNaDivisa(-1)), Delete: chainCommands(apagarImagem, apagarSelecaoDeTabela, juntarNaDivisa(1)),
          ArrowLeft: atravessarDivisa(-1, false), ArrowRight: atravessarDivisa(1, false),
          "Shift-ArrowLeft": atravessarDivisa(-1, true), "Shift-ArrowRight": atravessarDivisa(1, true),
        }),
        tableEditing({ allowTableNodeSelection: false }),
        pluginNotas(),
        keymap(baseKeymap),
      ],
    })
    const agente = editor.ownerDocument.defaultView?.navigator.userAgent ?? ""
    const Construtor = /Android/.test(agente) && /Chrome\//.test(agente) ? VistaComGrupoAtivo : EditorView
    this.view = new Construtor({ mount: editor }, { state, dispatchTransaction: tr => {
      const antes = this.view.state
      const depois = antes.apply(tr)
      this.view.updateState(depois)
      if (opcoes.aoMudarSelecao && mudouFormatacao(antes, depois)) opcoes.aoMudarSelecao(depois)
      if (tr.docChanged) opcoes.aoEditar?.()
    } })
    if (this.view instanceof VistaComGrupoAtivo) this.view.prepararGrupo()
    const wp = palco.ownerDocument.defaultView!
    const ro = new wp.ResizeObserver(([entrada]) => this.redimensionar(Math.floor(entrada.contentRect.width)))
    ro.observe(palco.parentElement!)
    const fontes = palco.ownerDocument.fonts
    const mudouFonte = () => {
      this.medidor = medidorCanvas()
      this.paginador = new Paginador(this.medidor)
      this.view.dispatch(this.view.state.tr.setMeta(chave, REPAGINAR).setMeta("addToHistory", false))
    }
    fontes?.addEventListener("loadingdone", mudouFonte)
    this.fecharResize = () => { ro.disconnect(); fontes?.removeEventListener("loadingdone", mudouFonte); wp.cancelAnimationFrame(this.frame) }
  }

  private sincronizarLeiaute = () => {
    const { view } = this
    const l = chave.getState(view.state)!
    if (this.compondo || l.doc === view.state.doc) return
    const tr = view.state.tr.setMeta(chave, REPAGINAR).setMeta("addToHistory", false)
    const dom = view.dom.ownerDocument.getSelection()
    if (dom && !dom.isCollapsed && dom.anchorNode && dom.focusNode &&
      view.dom.contains(dom.anchorNode) && view.dom.contains(dom.focusNode)) {
      // A busca nativa pode selecionar texto antes de o ProseMirror receber selectionchange.
      const ancora = view.posAtDOM(dom.anchorNode, dom.anchorOffset)
      const ponta = view.posAtDOM(dom.focusNode, dom.focusOffset)
      if (ancora !== tr.selection.anchor || ponta !== tr.selection.head) {
        tr.setSelection(TextSelection.between(tr.doc.resolve(ancora), tr.doc.resolve(ponta)))
      }
    } else if (l.rolar && view.hasFocus()) tr.scrollIntoView()
    view.dispatch(tr)
  }

  private redimensionar(espaco: number) {
    if (!espaco) return
    this.espaco = espaco
    if (this.modeloPara(this.view.state.doc) === this.modelo) return
    this.view.dispatch(this.view.state.tr.setMeta(chave, REPAGINAR).setMeta("addToHistory", false))
  }

  private terminarComposicao() {
    const wp = this.palco.ownerDocument.defaultView!
    wp.cancelAnimationFrame(this.frame)
    const terminar = () => {
      if (this.view.composing) { this.frame = wp.requestAnimationFrame(terminar); return }
      this.frame = 0
      this.compondo = false
      this.view.dispatch(this.view.state.tr.setMeta(chave, REPAGINAR).setMeta("addToHistory", false))
    }
    this.frame = wp.requestAnimationFrame(terminar)
  }

  /**
   * Zoom da página (1 = 100%). O palco muda pelo `zoom` do CSS, e as contas de clique e de visibilidade dividem por
   * ela. Numa tela estreita, o leiaute que cabe é recalculado para a largura vista através do zoom.
   */
  /** O lugar do objeto selecionado na folha (mm) e o tamanho do quadro dele (px), pelo leiaute. */
  medidasDoObjeto() { return this.alcas?.medidas() ?? null }

  /**
   * As medidas que valem no parágrafo do cursor, como o motor compôs: recuo (mm), entrelinhas (× o corpo) e espaços
   * (pt). O inspetor mostra estas, esmaecidas, quando o parágrafo não tem valor próprio.
   */
  medidasDoParagrafo(): { recuo: number; entrelinha: number; espacoAntes: number; espacoDepois: number } | null {
    this.sincronizarLeiaute()
    const l = chave.getState(this.view.state)!
    const original = this.documento.origem(this.view.state.selection.$from.parent)
    const bloco = original ? l.geometria.caixas.get(original)?.partes[0]?.linhas[0]?.bloco : undefined
    if (!bloco?.trechos.length) return null
    const corpo = Math.max(...bloco.trechos.map(t => tamanhoDaFonte(t.fonte)))
    const mm = (px: number) => Math.round(px / (96 / 25.4) * 10) / 10, pt = (px: number) => Math.round(px * 0.75 * 10) / 10
    const e = bloco.estilo
    return { recuo: mm(e.recuo), entrelinha: Math.round(e.entrelinha / corpo * 100) / 100, espacoAntes: pt(e.antes), espacoDepois: pt(e.depois) }
  }

  /**
   * Onde o cursor está no leiaute, para o leitor de tela: a página (contada de 1) e a coluna dela; `colunas` é o total
   * de colunas da faixa onde o parágrafo caiu.
   */
  lugarDoCursor(): { pagina: number; coluna: number; colunas: number } | null {
    this.sincronizarLeiaute()
    const l = chave.getState(this.view.state)!
    const original = this.documento.origem(this.view.state.selection.$from.parent)
    const parte = original ? l.geometria.caixas.get(original)?.partes[0] : undefined
    const bloco = parte?.linhas[0]?.bloco
    if (!parte) return null
    const pagina = l.geometria.folhas.indexOf(parte.folha) + 1
    for (const banda of parte.folha.pagina.bandas) {
      const i = banda.colunas.findIndex(c => c.linhas.some(x => x.bloco === bloco))
      if (i >= 0) return { pagina, coluna: i + 1, colunas: banda.colunas.length }
    }
    return { pagina, coluna: 1, colunas: 1 }
  }

  /** Desfaz ou refaz, como Ctrl+Z e Ctrl+Y, e devolve o foco ao texto. */
  /** As notas incluídas mudaram no anfitrião: compõe de novo com o texto delas. */
  atualizarInclusoes() {
    this.conversor.atualizarInclusoes()
    this.view.dispatch(this.view.state.tr.setMeta(chave, REPAGINAR).setMeta("addToHistory", false))
  }

  historico(direcao: "desfazer" | "refazer"): boolean {
    const feito = (direcao === "desfazer" ? undo : redo)(this.view.state, this.view.dispatch)
    this.view.focus()
    return feito
  }

  /**
   * Antes do menu de contexto: o botão direito fora da seleção põe o cursor no ponto, pelo leiaute do Tome (como no
   * Word); dentro da seleção, ela fica, para recortar ou copiar o trecho.
   */
  cursorNoPonto(clienteX: number, clienteY: number) {
    const ponto = this.pontoNoDocumento(this.view, clienteX, clienteY, true)
    const { from, to, empty } = this.view.state.selection
    if (ponto && (empty || ponto.pos < from || ponto.pos > to))
      this.view.dispatch(this.view.state.tr.setSelection(this.selecaoAte(this.view, ponto.pos, ponto)))
    this.view.focus()
  }

  /**
   * Troca a palavra em volta do cursor (a do corretor ortográfico) por outra; só se a palavra ali for mesmo `antiga`.
   * Em "bem-vindu", o corretor marca só "vindu", e é só ela que muda.
   */
  trocarPalavra(antiga: string, nova: string): boolean {
    const { $from, empty, from, to } = this.view.state.selection
    if (!$from.parent.isTextblock) return false
    let inicio: number, fim: number
    if (!empty && this.view.state.doc.textBetween(from, to) === antiga) { inicio = from; fim = to }
    else {
      const texto = $from.parent.textBetween(0, $from.parent.content.size, undefined, "\ufffc")
      const lugar = palavraEmVolta(texto, $from.parentOffset, antiga)
      if (!lugar) return false
      inicio = $from.start() + lugar.de; fim = $from.start() + lugar.ate
    }
    this.view.dispatch(this.view.state.tr.insertText(nova, inicio, fim).scrollIntoView())
    this.view.focus()
    return true
  }

  /** Onde abrir o menu de contexto pelo teclado (Shift+F10): logo abaixo do cursor, na tela. */
  pontoDoCursor(): { x: number; y: number } | null {
    try {
      const c = this.view.coordsAtPos(this.view.state.selection.head)
      return c.bottom > c.top || c.left ? { x: c.left, y: c.bottom + 4 } : null
    } catch { return null }
  }

  /** Liga ou desliga o recorte pelas alças da imagem selecionada. Diz se ficou ligado. */
  alternarRecorte(ligar?: boolean): boolean {
    const ligado = this.alcas?.alternarRecorte(ligar) ?? false
    this.view.focus()
    return ligado
  }

  definirEscala(escala: number) {
    if (!(escala > 0) || escala === this.escala) return
    this.escala = escala
    this.palco.style.zoom = escala === 1 ? "" : String(escala)
    if (this.janela) this.janela.escala = escala
    if (this.modeloPara(this.view.state.doc) !== this.modelo) {
      this.view.dispatch(this.view.state.tr.setMeta(chave, REPAGINAR).setMeta("addToHistory", false))
    }
    this.janela?.redesenhar()
  }

  /** O modelo de uma seção com página própria, estreitado como o do documento. */
  private paginaDeSecao = (pagina: PaginaTema) => modeloEditavel(Math.floor(this.espaco / this.escala), pagina)

  /** O modelo da página para o espaço e o zoom de agora, com a página do tema de `doc`. */
  private modeloPara(doc: Node): ModeloPagina {
    return modeloEditavel(Math.floor(this.espaco / this.escala), paginaDoTema(doc.attrs.tomeEstilos))
  }

  documentoAtual(): Node { return this.documento.projetar(this.view.state.doc).doc }
  paginas(): number {
    this.sincronizarLeiaute()
    return chave.getState(this.view.state)!.composto.paginas.length
  }
  fechar() { this.fecharArrasto?.(); this.fecharResize(); this.view.destroy() }

  /** Rola até o alto da página `n` (contada de 1) e põe o cursor no primeiro texto dela. */
  irParaPagina(n: number): boolean {
    this.sincronizarLeiaute()
    const l = chave.getState(this.view.state)!
    const folha = l.geometria.folhas[Math.max(0, Math.min(l.geometria.folhas.length - 1, n - 1))]
    if (!folha) return false
    const r = this.view.dom.getBoundingClientRect()
    const ponto = this.pontoNoDocumento(this.view, r.left + (folha.x + 1) * this.escala, r.top + (folha.topo + folha.pagina.modelo.margens.cima + 2) * this.escala, true)
    if (ponto?.texto) this.view.dispatch(this.view.state.tr.setSelection(TextSelection.create(this.view.state.doc, ponto.pos)))
    this.view.focus()
    const rolavel = rolagemDe(this.view.dom)
    if (rolavel) rolavel.scrollTop += this.view.dom.getBoundingClientRect().top + folha.topo * this.escala - rolavel.getBoundingClientRect().top - 12
    return true
  }

  /**
   * Põe o cursor no ponto (`x`, `y`) da página `n` (px da folha, sem zoom) e rola para o topo da folha ficar em
   * `topoNaTela` (px da janela). É o clique numa página pintada do documento inteiro, repetido no editor que abriu no
   * lugar dela: o cursor cai onde a pessoa clicou e a página não sai do lugar. Sem ponto, vale o começo da página.
   */
  irParaPonto(n: number, x?: number, y?: number, topoNaTela?: number): boolean {
    if (x === undefined || y === undefined) {
      if (!this.irParaPagina(n)) return false
    } else {
      this.sincronizarLeiaute()
      const l = chave.getState(this.view.state)!
      const folha = l.geometria.folhas[n - 1]
      if (!folha) return false
      const r = this.view.dom.getBoundingClientRect()
      const ponto = this.pontoNoDocumento(this.view, r.left + (folha.x + x) * this.escala, r.top + (folha.topo + y) * this.escala, true)
      if (!ponto) return this.irParaPagina(n)
      const doc = this.view.state.doc
      this.view.dispatch(this.view.state.tr.setSelection(ponto.texto ? TextSelection.create(doc, ponto.pos) : this.selecaoAte(this.view, ponto.pos, ponto)))
      this.view.focus()
    }
    const l = chave.getState(this.view.state)!
    const folha = l.geometria.folhas[n - 1]
    const rolavel = rolagemDe(this.view.dom)
    if (folha && rolavel && topoNaTela !== undefined) rolavel.scrollTop += this.view.dom.getBoundingClientRect().top + folha.topo * this.escala - topoNaTela
    return true
  }

  /**
   * O ponto da tela no documento, pelo leiaute do Tome (nunca pelo navegador, que só vê os pedaços de texto soltos na
   * página e pode achar o texto de outra coluna). `sumario`: o clique caiu no sumário, que é texto gerado, sem cursor.
   * `fora`: o ponto está fora das páginas; com `limitar`, ele vale como o ponto mais perto na página mais perto.
   */
  private pontoNoDocumento(view: EditorView, clienteX: number, clienteY: number, limitar = false):
    { pos: number; texto: boolean; sumario?: boolean } | null {
    this.sincronizarLeiaute()
    const l = chave.getState(view.state)!
    const r = view.dom.getBoundingClientRect()
    let y = (clienteY - r.top) / this.escala
    let folha = l.geometria.folhas.find(f => y >= f.topo && y <= f.topo + f.pagina.modelo.altura)
    if (!folha && limitar && l.geometria.folhas.length) {
      const distancia = (f: (typeof l.geometria.folhas)[number]) => Math.max(0, f.topo - y, y - f.topo - f.pagina.modelo.altura)
      folha = l.geometria.folhas.reduce((a, b) => distancia(b) < distancia(a) ? b : a)
      y = Math.max(folha.topo, Math.min(folha.topo + folha.pagina.modelo.altura, y))
    }
    if (!folha) return null
    // O x na folha: cada folha fica no meio do palco (`folha.x`).
    const x = (clienteX - r.left) / this.escala - folha.x, naFolha = y - folha.topo
    for (const coluna of this.colunasDaPagina(folha.pagina)) for (const t of coluna.tabela) {
      if (!t.bloco.semBordas || x < t.x || x > t.x + t.largura || naFolha < t.y || naFolha > t.y + t.altura) continue
      const s = l.indice.localizar(t.bloco.chave as Node)
      if (s) return { pos: s.offset, texto: false, sumario: true }
    }
    const alvo = posicaoNoPonto(l.composto, folha.pagina.numero, x, naFolha, this.medidor)
    if (!alvo) return null
    // O texto de uma nota incluída não tem cursor: o clique seleciona o parágrafo da inclusão, como o sumário.
    const dono = this.conversor.donoDaInclusao(alvo.chave)
    if (dono) {
      const s = l.indice.localizar(dono)
      return s ? { pos: s.offset, texto: false, sumario: true } : null
    }
    const p = l.indice.localizar(alvo.chave as Node)
    if (!p) return null
    if (!p.no.inlineContent) return { pos: p.offset, texto: false }
    return { pos: p.offset + 1 + Math.min(alvo.deslocamento, p.no.content.size), texto: true }
  }

  private selecaoAte(view: EditorView, ancora: number, ponto: { pos: number; texto: boolean; sumario?: boolean }): Selection {
    const doc = view.state.doc
    if (ponto.sumario) return NodeSelection.create(doc, ponto.pos)
    if (!ponto.texto) {
      const no = doc.nodeAt(ponto.pos)
      if (ancora === ponto.pos && no && NodeSelection.isSelectable(no)) return NodeSelection.create(doc, ponto.pos)
      return Selection.near(doc.resolve(ponto.pos))
    }
    // De uma célula para outra da mesma tabela, as células; entrando ou saindo de uma tabela, a tabela inteira.
    return selecaoSobreTabelas(doc, ancora, ponto.pos)
  }

  /**
   * O botão do mouse: o Tome decide onde o cursor fica já no aperto, e o arrasto estende a seleção pelo mesmo leiaute.
   * O navegador não escolhe nada (o `preventDefault`), então o cursor não cai num lugar e pula para outro depois.
   * O toque continua com o `pointerup`; o Ctrl, o Alt e o Meta ficam para os links e para quem estiver por cima.
   */
  private apertar(view: EditorView, e: MouseEvent): boolean {
    if (e.button !== 0 || e.altKey || e.metaKey || e.ctrlKey || this.compondo || this.gesto?.toque) return false
    // A imagem: o clique a seleciona inteira, e o arrasto a move (as alças cuidam do resto).
    const objeto = e.detail === 1 && !e.shiftKey ? (e.target as Element | null)?.closest?.("[data-tome-objeto]") : null
    const posObjeto = objeto ? vistasDeImagem.get(objeto)?.posicao() : undefined
    if (posObjeto !== undefined && this.alcas) {
      this.fecharArrasto?.()
      this.cliqueResolvido = true
      return this.alcas.apertarImagem(e, posObjeto)
    }
    const divisa = e.detail === 1 && !e.shiftKey ? this.divisaNoPonto(view, e.clientX, e.clientY) : null
    if (divisa) {
      e.preventDefault()
      this.cliqueResolvido = true
      this.arrastarDivisa(view, divisa, e)
      return true
    }
    const ponto = this.pontoNoDocumento(view, e.clientX, e.clientY)
    if (!ponto) return false
    const estado = view.state
    // Apertar dentro do texto já selecionado deixa o ProseMirror arrastar o trecho (arrastar e soltar).
    if (e.detail === 1 && !e.shiftKey && ponto.texto && !estado.selection.empty &&
      ponto.pos > estado.selection.from && ponto.pos < estado.selection.to) return false
    this.fecharArrasto?.()
    e.preventDefault()
    view.focus()
    this.cliqueResolvido = true
    // O Chromium ainda pode recolher a seleção ao soltar o botão (quando um clique anterior caiu dentro de uma seleção
    // e ficou com ele). O clique já está resolvido: o soltar não decide nada.
    view.dom.ownerDocument.addEventListener("mouseup", ev => { if (ev.button === 0) ev.preventDefault() }, { capture: true, once: true })
    if (ponto.texto && e.detail >= 2 && !e.shiftKey) {
      const $p = estado.doc.resolve(ponto.pos)
      const [de, ate] = e.detail === 2 ? palavraEm($p.parent, $p.parentOffset) : [0, $p.parent.content.size]
      const inicio = $p.start()
      view.dispatch(estado.tr.setSelection(TextSelection.create(estado.doc, inicio + de, inicio + ate)))
      return true
    }
    const ancora = e.shiftKey ? estado.selection.anchor : ponto.pos
    view.dispatch(estado.tr.setSelection(this.selecaoAte(view, ancora, ponto)))
    if (ponto.sumario) return true
    this.arrastar(view, ancora, e)
    return true
  }

  private arrastar(view: EditorView, ancora: number, inicio: MouseEvent) {
    const documento = view.dom.ownerDocument, janela = documento.defaultView!
    const rolavel = rolagemDe(view.dom)
    let ultimo = { x: inicio.clientX, y: inicio.clientY }, frame = 0, mexeu = false
    const estender = () => {
      const ponto = this.pontoNoDocumento(view, ultimo.x, ultimo.y, true)
      if (!ponto || ponto.sumario) return
      const selecao = this.selecaoAte(view, ancora, ponto)
      if (!selecao.eq(view.state.selection)) view.dispatch(view.state.tr.setSelection(selecao))
    }
    // Perto da borda de cima ou de baixo, a página rola sozinha enquanto o botão segue apertado.
    const rolar = () => {
      frame = 0
      if (!rolavel) return
      const r = rolavel.getBoundingClientRect(), margem = 24
      const passo = ultimo.y < r.top + margem ? -Math.min(40, r.top + margem - ultimo.y) :
        ultimo.y > r.bottom - margem ? Math.min(40, ultimo.y - r.bottom + margem) : 0
      if (!passo) return
      rolavel.scrollTop += passo
      estender()
      frame = janela.requestAnimationFrame(rolar)
    }
    const mover = (e: MouseEvent) => {
      if (!(e.buttons & 1)) { soltar(); return }
      if (!mexeu && Math.hypot(e.clientX - inicio.clientX, e.clientY - inicio.clientY) < 3) return
      mexeu = true
      ultimo = { x: e.clientX, y: e.clientY }
      e.preventDefault()
      estender()
      if (!frame) frame = janela.requestAnimationFrame(rolar)
    }
    const soltar = () => {
      documento.removeEventListener("mousemove", mover, true)
      documento.removeEventListener("mouseup", soltar, true)
      janela.removeEventListener("blur", soltar)
      if (frame) janela.cancelAnimationFrame(frame)
      frame = 0
      this.fecharArrasto = undefined
    }
    documento.addEventListener("mousemove", mover, true)
    documento.addEventListener("mouseup", soltar, true)
    janela.addEventListener("blur", soltar)
    this.fecharArrasto = soltar
  }

  /** A divisa entre duas colunas de uma tabela sob o ponteiro (a uns 4 px de tolerância na tela), ou null. */
  private divisaNoPonto(view: EditorView, clienteX: number, clienteY: number): { pagina: Pagina; linha: LinhaTabelaPosta; coluna: number; caixa: number } | null {
    if (!view.editable) return null
    const l = chave.getState(view.state)
    if (!l) return null
    const r = view.dom.getBoundingClientRect()
    const y = (clienteY - r.top) / this.escala, folga = 4 / this.escala
    const folha = l.geometria.folhas.find(f => y >= f.topo && y <= f.topo + f.pagina.modelo.altura)
    if (!folha) return null
    const x = (clienteX - r.left) / this.escala - folha.x
    const naFolha = y - folha.topo
    for (const coluna of this.colunasDaPagina(folha.pagina)) for (const t of coluna.tabela) {
      if (t.bloco.semBordas || naFolha < t.y || naFolha > t.y + t.altura) continue
      for (const c of t.celulas) {
        const i = c.celula.coluna ?? 0
        if (i > 0 && Math.abs(x - c.x) <= folga) return { pagina: folha.pagina, linha: t, coluna: i, caixa: coluna.largura }
      }
    }
    return null
  }

  /**
   * Arrasta a divisa entre as colunas `coluna - 1` e `coluna`: uma guia acompanha o ponteiro e, ao soltar, as larguras
   * das colunas viram frações da coluna da página, numa transação só (um desfazer volta tudo).
   */
  private arrastarDivisa(view: EditorView, divisa: { pagina: Pagina; linha: LinhaTabelaPosta; coluna: number; caixa: number }, inicio: MouseEvent) {
    const l = chave.getState(view.state)!
    // A chave do bloco é o nó do núcleo; a grade vem da tabela do editor, no lugar que o índice dá.
    const achado = l.indice.localizar(divisa.linha.bloco.chave as Node)
    const tabela = achado ? view.state.doc.nodeAt(achado.offset) : null
    if (!achado || tabela?.type.spec.tableRole !== "table") return
    const n = TableMap.get(tabela).width
    // Onde cada coluna começa, pelas células desta tabela nesta página (com células mescladas, interpola).
    const linhas = this.colunasDaPagina(divisa.pagina).flatMap(c => c.tabela).filter(t => t.bloco === divisa.linha.bloco)
    const x0 = divisa.linha.x, total = divisa.linha.largura
    const inicios: (number | undefined)[] = Array(n + 1).fill(undefined)
    inicios[0] = x0
    inicios[n] = x0 + total
    for (const t of linhas) for (const c of t.celulas) if (c.celula.coluna !== undefined) inicios[c.celula.coluna] = c.x
    for (let i = 1; i < n; i++) if (inicios[i] === undefined) {
      let j = i + 1
      while (inicios[j] === undefined) j++
      inicios[i] = inicios[i - 1]! + (inicios[j]! - inicios[i - 1]!) / (j - i + 1)
    }
    const xs = inicios as number[]
    const k = divisa.coluna, minimo = 12
    const documento = view.dom.ownerDocument, janela = documento.defaultView!
    const r0 = view.dom.getBoundingClientRect()
    const guia = documento.createElement("div")
    const corGuia = getComputedStyle(view.dom).getPropertyValue("--tome-foco").trim() || "#4a62d8"
    const folha = chave.getState(view.state)!.geometria.folhas.find(f => f.pagina === divisa.pagina)!
    const topo = r0.top + (folha.topo + Math.min(...linhas.map(t => t.y))) * this.escala
    const fundo = r0.top + (folha.topo + Math.max(...linhas.map(t => t.y + t.altura))) * this.escala
    Object.assign(guia.style, {
      position: "fixed", top: topo + "px", height: Math.max(0, fundo - topo) + "px", width: "0", borderLeft: `1px dashed ${corGuia}`,
      pointerEvents: "none", zIndex: "50", left: inicio.clientX + "px",
    })
    documento.body.append(guia)
    let novo = xs[k]
    const mover = (e: MouseEvent) => {
      if (!(e.buttons & 1)) { soltar(); return }
      e.preventDefault()
      const r = view.dom.getBoundingClientRect()
      novo = Math.min(xs[k + 1] - minimo, Math.max(xs[k - 1] + minimo, (e.clientX - r.left) / this.escala - folha.x))
      guia.style.left = r.left + (folha.x + novo) * this.escala + "px"
    }
    const soltar = () => {
      documento.removeEventListener("mousemove", mover, true)
      documento.removeEventListener("mouseup", soltar, true)
      janela.removeEventListener("blur", soltar)
      guia.remove()
      this.fecharArrasto = undefined
      if (Math.abs(novo - xs[k]) < 0.5) return
      const fim = [...xs]
      fim[k] = novo
      // Frações da coluna da página: uma tabela mais estreita que a coluna continua do mesmo tamanho.
      const larguras = Array.from({ length: n }, (_v, i) => (fim[i + 1] - fim[i]) / divisa.caixa)
      definirLarguras(achado.offset, larguras)(view.state, tr => view.dispatch(tr))
    }
    this.fecharArrasto?.()
    documento.addEventListener("mousemove", mover, true)
    documento.addEventListener("mouseup", soltar, true)
    janela.addEventListener("blur", soltar)
    this.fecharArrasto = soltar
  }

  /** O toque (e o clique que não passou pelo `mousedown` do editor): o mesmo ponto, decidido pelo leiaute do Tome. */
  private posicionarCursor(view: EditorView, e: MouseEvent) {
    const gesto = this.gesto
    this.gesto = null
    if (e.button !== 0 || e.altKey || e.metaKey || e.ctrlKey || this.compondo ||
      gesto && (Math.hypot(e.clientX - gesto.x, e.clientY - gesto.y) > 8 || performance.now() - gesto.t > 450)) return false
    if (view.dom.ownerDocument.getSelection()?.type === "Range" && !e.shiftKey) return false
    const ponto = this.pontoNoDocumento(view, e.clientX, e.clientY)
    if (!ponto) return false
    const ancora = e.shiftKey && ponto.texto ? view.state.selection.anchor : ponto.pos
    view.focus()
    view.dispatch(view.state.tr.setSelection(this.selecaoAte(view, ancora, ponto)))
    e.preventDefault()
    return true
  }

  private linhasDaColuna(c: ColunaPosta): LinhaPosta[] {
    return [...c.linhas, ...c.tabela.flatMap(l => l.celulas.flatMap(celula => celula.linhas)),
      ...c.notas.flatMap(n => n.linhas)].filter(l => !l.repetida && !l.bloco.gerado).sort((a, b) => a.y - b.y || a.linha.x - b.linha.x)
  }

  private colunasDaPagina(p: Pagina): ColunaPosta[] { return p.bandas.flatMap(b => b.colunas) }

  private teclado(view: EditorView, e: KeyboardEvent): boolean {
    if (this.alcas?.emRecorte && (e.key === "Escape" || e.key === "Enter")) {
      this.alcas.alternarRecorte(false)
      return true
    }
    // O objeto com posição livre selecionado anda pelas setas: 1 mm, ou 5 mm com Shift.
    const passo = e.shiftKey ? 5 : 1
    const seta = ({ ArrowLeft: [-passo, 0], ArrowRight: [passo, 0], ArrowUp: [0, -passo], ArrowDown: [0, passo] } as Record<string, [number, number]>)[e.key]
    if (seta && !e.altKey && !e.ctrlKey && !e.metaKey && empurrar(...seta)(view.state, view.dispatch)) return true
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) { this.posicaoVertical = null; return false }
    if (e.altKey || e.ctrlKey || e.metaKey || this.compondo) return false
    // Com células selecionadas, o prosemirror-tables estende a seleção pela grade.
    if (view.state.selection instanceof CellSelection) return false
    this.sincronizarLeiaute()
    const l = chave.getState(view.state)!
    const pos = view.state.doc.resolve(view.state.selection.head)
    const original = this.documento.origem(pos.parent)
    if (!original) return false
    const relacionadas = l.geometria.caixas.get(original)?.partes.map(p => p.folha.pagina)
    if (!relacionadas?.length) return false
    const coords = coordenadasDe({ ...l.composto, paginas: relacionadas }, { chave: original, deslocamento: pos.parentOffset }, this.medidor)
    if (!coords) return false
    let pagina = coords.pagina, y = coords.y + coords.altura / 2, x = coords.x
    if (e.key === "Home" || e.key === "End") {
      const folha = l.composto.paginas[pagina - 1]
      const linha = linhasDaPagina(folha).find(p => p.bloco.chave === original && p.y === coords.y)
      if (!linha) return false
      this.posicaoVertical = null
      x = linha.linha.x + (e.key === "End" ? linha.linha.largura - 0.001 : 0.001)
    } else {
      const dir = e.key === "ArrowDown" ? 1 : -1
      const atual = l.composto.paginas[pagina - 1]
      const colunas = this.colunasDaPagina(atual)
      const i = colunas.findIndex(c => this.linhasDaColuna(c).some(p => p.bloco.chave === original && p.y === coords.y))
      if (i < 0) return false
      const preferido = this.posicaoVertical ?? coords.x - colunas[i].x
      const centro = (p: LinhaPosta) => p.y + p.altura / 2
      let coluna = colunas[i]
      const candidatas = this.linhasDaColuna(coluna).filter(p => (centro(p) - y) * dir > 0.1)
      let linha = dir > 0 ? candidatas[0] : candidatas.at(-1)
      if (!linha) {
        let indice = i + dir
        for (; pagina > 0 && pagina <= l.composto.paginas.length; pagina += dir) {
          const cs = this.colunasDaPagina(l.composto.paginas[pagina - 1])
          if (pagina !== coords.pagina) indice = dir > 0 ? 0 : cs.length - 1
          for (; indice >= 0 && indice < cs.length; indice += dir) {
            const ls = this.linhasDaColuna(cs[indice])
            linha = dir > 0 ? ls[0] : ls.at(-1)
            if (linha) { coluna = cs[indice]; break }
          }
          if (linha) break
        }
      }
      if (!linha) return false
      y = centro(linha)
      x = coluna.x + Math.max(0.01, Math.min(coluna.largura - 0.01, preferido))
      this.posicaoVertical = preferido
    }
    const alvo = posicaoNoPonto(l.composto, pagina, x, y, this.medidor)
    const destino = alvo && l.indice.localizar(alvo.chave as Node)
    if (!destino?.no.inlineContent || !alvo) return false
    const p = destino.offset + 1 + Math.min(alvo.deslocamento, destino.no.content.size)
    if (e.shiftKey) {
      // Estender a seleção de uma célula para outra da mesma tabela seleciona as células, como no Word.
      const a = cellAround(view.state.doc.resolve(view.state.selection.anchor)), h = cellAround(view.state.doc.resolve(p))
      if (a && h && a.pos !== h.pos && inSameTable(a, h)) {
        view.dispatch(view.state.tr.setSelection(new CellSelection(a, h)).scrollIntoView())
        return true
      }
    }
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, e.shiftKey ? view.state.selection.anchor : p, p)).scrollIntoView())
    return true
  }

  buscar(termo: string, direcao: 1 | -1, selecionar = true, opcoes?: OpcoesBusca): ResultadoBusca {
    const view = this.view
    const lugares = localizar(view.state.doc, termo, opcoes)
    if (!lugares.length || !selecionar) return { total: lugares.length, atual: 0 }
    this.sincronizarLeiaute()
    const selecao = view.state.selection
    const i = direcao > 0 ? lugares.findIndex(p => p.de >= selecao.to) : lugares.findLastIndex(p => p.ate <= selecao.from)
    const atual = i < 0 ? direcao > 0 ? 0 : lugares.length - 1 : i
    const p = lugares[atual]
    view.focus()
    this.janela?.posicionarSelecao(p.de)
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, p.de, p.ate)).scrollIntoView())
    return { total: lugares.length, atual: atual + 1 }
  }

  substituir(termo: string, texto: string, todas: boolean, opcoes?: OpcoesBusca) {
    const view = this.view
    this.sincronizarLeiaute()
    const estado = view.state
    const { from, to } = estado.selection
    const lugares = localizar(estado.doc, termo, opcoes)
    if (!lugares.length) return { substituidas: 0, resultado: { total: 0, atual: 0 } }
    const atual = lugares.find(p => p.de === from && p.ate === to)
    // Como no Word: sem uma ocorrência selecionada, "Substituir" só mostra a próxima, sem trocar texto que ninguém viu.
    if (!todas && !atual) return { substituidas: 0, resultado: this.buscar(termo, 1, true, opcoes) }
    const alvo = todas ? lugares : [atual!]
    const tr = substituirOcorrencias(estado, alvo, texto)
    if (tr.docChanged) {
      if (!todas) tr.setSelection(TextSelection.create(tr.doc, atual!.de + texto.length))
      view.dispatch(tr)
    }
    const resultado = this.buscar(termo, 1, !todas, opcoes)
    return { substituidas: alvo.filter(p => p.texto !== texto).length, resultado }
  }
}
