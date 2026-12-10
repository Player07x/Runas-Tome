/**
 * Prova 2: editar direto nas páginas. O ProseMirror guarda o documento e a seleção; o compositor (compor.ts) quebra
 * as linhas e o paginador põe cada linha numa página. Um único contenteditable: a seleção, o cursor, a digitação e
 * o desfazer são os do navegador e do ProseMirror.
 *
 * Desenho: cada bloco é uma caixa posta direto no seu lugar da pilha de páginas; dentro dela, cada peça de linha é
 * um <span> posicionado (decoração do ProseMirror). Só os blocos perto da tela entram no leiaute (a "janela"); o
 * resto fica no DOM, com o texto, mas escondido. Depois de uma tecla, o paginador refaz o bloco editado e segue até
 * os blocos voltarem ao lugar de antes (resincronia), ou até o fim da tela e o orçamento da tecla; o que sobrar ele
 * faz aos poucos, quando o navegador está livre (como o Word "repaginando").
 * Com ?lotes, o conteúdo continua pesquisável e o navegador pula a pintura fora da tela. As posições das caixas
 * distantes são atualizadas em lotes.
 */
import { Fragment, type Node as PMNode } from "prosemirror-model"
import { EditorState, Plugin, PluginKey, Selection, TextSelection, type Command, type Transaction } from "prosemirror-state"
import { EditorView, Decoration, DecorationSet, type NodeView } from "prosemirror-view"
import { keymap } from "prosemirror-keymap"
import { baseKeymap, toggleMark } from "prosemirror-commands"
import { canJoin } from "prosemirror-transform"
import { history, undo, redo, undoDepth } from "prosemirror-history"
import { carregar, fonteCss } from "./fontes"
import { medir } from "./compor"
import { PAG, COLUNA, UTIL, absY, schema, runsDe, INICIO, mesmoLugar, colocar, paginar, livroDeTeste, percorrerBlocos, type Posto } from "./livro"

/** Quanto tempo uma tecla pode gastar repaginando antes de deixar o resto para depois. */
const parametros = new URLSearchParams(location.search)
const lotes = parametros.has("lotes")
const agrupar = lotes && !parametros.has("plano")
const TAMANHO_DO_GRUPO = 32
const auto = lotes || parametros.has("auto")
const ORCAMENTO_MS = lotes ? 3 : 6
const ritmado = parametros.has("ritmado")
const sintetico = parametros.has("medicao") || auto || ritmado
const BLOCOS_POR_LOTE = 64
const MARCADOR = "Zqxv739Qmpt"
if (auto) document.getElementById("mesa")!.classList.add("auto")

// ---------- decorações ----------
function decorar(b: Posto, pos: number): Decoration[] {
  const ini = pos + 1
  const out: Decoration[] = []
  b.linhas.forEach((l, k) => {
    const dy = absY(b.pags[k], b.ys[k]) - b.topo
    for (const p of l.pecas) {
      out.push(Decoration.inline(ini + p.de, ini + p.ate, {
        class: p.hifen ? "pc h" : "pc",
        style: `left:${p.x.toFixed(2)}px;top:${dy}px${l.extra ? `;word-spacing:${l.extra.toFixed(3)}px` : ""}`,
      }, { inclusiveEnd: true, tome: true }))
    }
  })
  return out
}

type Composicao = {
  postos: Posto[]; posDe: number[]; nos: PMNode[]; decos: DecorationSet
  /** Primeiro bloco ainda não repaginado (-1: o livro todo está em dia). */
  pendente: number
  paginas: number; ms: number; refeitos: number
  faixaRefeita: [de: number, ate: number]
}

function indexarBlocos(doc: PMNode) {
  const nos: PMNode[] = [], posDe: number[] = []
  percorrerBlocos(doc, (no, pos) => {
    nos.push(no)
    posDe.push(pos)
  })
  return { nos, posDe }
}

function indiceDoBloco(posDe: readonly number[], posicao: number): number {
  let de = 0, ate = posDe.length
  while (de < ate) {
    const meio = (de + ate) >>> 1
    if (posDe[meio] <= posicao) de = meio + 1
    else ate = meio
  }
  return Math.max(0, de - 1)
}

function comGrupos(doc: PMNode): PMNode {
  const grupos: PMNode[] = []
  for (let de = 0; de < doc.childCount; de += TAMANHO_DO_GRUPO) {
    const nos: PMNode[] = []
    for (let i = de; i < Math.min(doc.childCount, de + TAMANHO_DO_GRUPO); i++) nos.push(doc.child(i))
    grupos.push(schema.nodes.grupo.create(null, nos))
  }
  return doc.copy(Fragment.fromArray(grupos))
}

function elementoDoBloco(view: EditorView, c: Composicao, i: number): HTMLElement | null {
  if (i < 0 || i >= c.posDe.length) return null
  const kids = view.dom.children
  return (!agrupar && kids.length === c.postos.length ? kids[i] : view.nodeDOM(c.posDe[i])) as HTMLElement | null
}
const postoDoNo = new WeakMap<PMNode, Posto>()
/** Até que bloco a repaginação tem de ir antes de desenhar: o fim do que está na tela. */
let limiteVisivel = 0

function compor(doc: PMNode): Composicao {
  const t0 = performance.now()
  const { nos, posDe } = indexarBlocos(doc)
  const postos: Posto[] = [], decos: Decoration[] = []
  let lugar = INICIO
  nos.forEach((n, i) => {
    const b = colocar(n, lugar)
    postos.push(b); postoDoNo.set(n, b); decos.push(...decorar(b, posDe[i]))
    lugar = b.sai
  })
  return { postos, posDe, nos, decos: DecorationSet.create(doc, decos), pendente: -1, paginas: lugar.pagina + 1, ms: performance.now() - t0, refeitos: postos.length, faixaRefeita: [0, postos.length] }
}

function recompor(velho: Composicao, docVelho: PMNode, doc: PMNode, tr: Transaction | null): Composicao {
  const t0 = performance.now()
  // A tecla põe a janela em dia. A continuação fora dela roda com o navegador livre.
  const orcamento = lotes && tr ? 0 : ORCAMENTO_MS
  const alterado = doc !== docVelho
  const { nos, posDe } = alterado ? indexarBlocos(doc) : velho
  const nv = velho.nos.length, nn = nos.length
  // blocos iguais no começo e no fim (o ProseMirror reaproveita o objeto do nó que não mudou)
  let a = 0, s = 0
  if (alterado) {
    while (a < nv && a < nn && velho.nos[a] === nos[a]) a++
    while (s < nv - a && s < nn - a && velho.nos[nv - 1 - s] === nos[nn - 1 - s]) s++
  } else a = nn
  const postos: (Posto | null)[] = lotes && nv === nn || doc === docVelho
    ? velho.postos.slice()
    : [...velho.postos.slice(0, a), ...new Array<null>(nn - s - a).fill(null), ...velho.postos.slice(nv - s)]
  let pend = velho.pendente
  if (pend >= 0 && doc !== docVelho) pend = pend >= nv - s ? pend + (nn - nv) : Math.min(pend, a)
  const ultimoMudado = lotes && doc === docVelho ? -1 : nn - s - 1
  let decos = tr ? velho.decos.map(tr.mapping, doc) : velho.decos
  const tirar: Decoration[] = [], por: Decoration[] = []
  let i = pend >= 0 ? Math.min(a, pend) : a
  const primeiro = i
  let primeiroMovido = nn
  let fimDaFaixa = i
  let lugar = i > 0 ? postos[i - 1]!.sai : INICIO
  let refeitos = 0
  for (; i < nn; i++) {
    const b = postos[i]
    if (b?.node === nos[i] && i > ultimoMudado && mesmoLugar(b.entra, lugar)) {
      if (pend < 0 || i < pend) { i = nn; break } // resincronizou: daqui para a frente nada muda
      lugar = b.sai; continue // na parte pendente, este já está certo
    }
    if (i > ultimoMudado && i > limiteVisivel && (orcamento === 0 || performance.now() - t0 > orcamento)) break
    const node = nos[i]
    const novo = colocar(node, lugar)
    postoDoNo.set(node, novo)
    if (!b || b.node !== node || b.dys !== novo.dys) {
      const pos = posDe[i]
      tirar.push(...decos.find(pos + 1, pos + node.nodeSize - 1, spec => spec.tome))
      por.push(...decorar(novo, pos))
    }
    postos[i] = novo
    lugar = novo.sai
    refeitos++
    if (!b || b.topo !== novo.topo || b.altura !== novo.altura) {
      primeiroMovido = Math.min(primeiroMovido, i)
      fimDaFaixa = i + 1
    }
  }
  if (tirar.length) decos = decos.remove(tirar)
  if (por.length) decos = decos.add(doc, por)
  const pendente = i < nn ? i : -1
  return { postos: postos as Posto[], posDe, nos, decos, pendente, paginas: postos[nn - 1]!.sai.pagina + 1, ms: performance.now() - t0, refeitos, faixaRefeita: [nn === nv ? primeiroMovido : primeiro, fimDaFaixa] }
}

// ---------- plugin ----------
let compondo = false
const chave = new PluginKey<Composicao>("paginas")

/** O bloco é desenhado pelo ProseMirror; a vista só deixa a janela mexer na caixa dele (posição e se aparece). */
class VistaDoBloco implements NodeView {
  dom: HTMLElement
  contentDOM: HTMLElement
  constructor(private node: PMNode) {
    const spec = node.type.spec.toDOM!(node) as [string, Record<string, string>?]
    this.dom = this.contentDOM = document.createElement(spec[0])
    if (spec[1] && typeof spec[1] === "object" && !Array.isArray(spec[1])) for (const [k, v] of Object.entries(spec[1])) this.dom.setAttribute(k, v)
    // bloco novo nasce visível (é onde se está editando); a janela fica sabendo e esconde se estiver longe
    if (!lotes) {
      this.dom.className = "vis"
      nascidos.add(this.dom)
    }
    const b = postoDoNo.get(node)
    if (b) { this.dom.style.top = `${b.topo}px`; this.dom.style.height = `${b.altura}px` }
  }
  update(node: PMNode) {
    if (node.type !== this.node.type || node.attrs.tipo !== this.node.attrs.tipo || node.attrs.level !== this.node.attrs.level) return false
    this.node = node
    return true
  }
  ignoreMutation(m: MutationRecord | { type: "selection"; target: Node }) {
    return m.type === "attributes" && m.target === this.dom
  }
}

/**
 * A janela: só os blocos perto da tela (e os da seleção) ficam com `display`; os outros continuam no DOM, com o
 * texto, mas fora do leiaute. Cada bloco visível é posto direto no seu lugar da pilha de páginas, então mostrar um
 * bloco não depende de nenhum outro. É isso que deixa o custo de uma tecla independente do tamanho do livro.
 */
const MARGEM = 1200
const nascidos = new Set<HTMLElement>()
class Janela {
  private postosAnteriores: Posto[] | undefined
  private vis = new Set<HTMLElement>()
  private aplicado = new WeakMap<HTMLElement, string>()
  private raf = 0
  private topoDaPilha = 0
  private rolagemVista = 0
  private idle = 0
  private de = 0
  private ate = 0
  private salto: { doc: PMNode; posicao: number; topoNaTela: number; y: number } | null = null
  lotesExecutados = 0
  maximoPorLote = 0

  get pendentes() { return this.ate - this.de }
  constructor(private view: EditorView) {
    this.rolagemVista = scrollY
    this.topoDaPilha = view.dom.getBoundingClientRect().top + this.rolagemVista
    addEventListener("scroll", this.agendar, { passive: true })
    addEventListener("resize", this.agendar)
    if (lotes) document.addEventListener("selectionchange", this.agendar, true)
  }
  agendar = () => {
    if (lotes) this.registrarSalto()
    if (!this.raf) this.raf = requestAnimationFrame(() => {
      this.raf = 0
      if (lotes) {
        this.rolagemVista = scrollY
        this.topoDaPilha = this.view.dom.getBoundingClientRect().top + this.rolagemVista
        this.corrigirSalto()
        this.rolagemVista = scrollY
      }
      this.atualizar()
    })
  }
  destroy() {
    removeEventListener("scroll", this.agendar)
    removeEventListener("resize", this.agendar)
    document.removeEventListener("selectionchange", this.agendar, true)
    cancelAnimationFrame(this.raf)
    cancelIdleCallback(this.idle)
  }

  /** Uma busca nativa seleciona primeiro a ocorrência e rola para a geometria que já está no DOM. */
  private registrarSalto() {
    const { view } = this
    const c = chave.getState(view.state)!
    if (this.salto || (!this.pendentes && c.pendente < 0)) return
    const selecao = getSelection()
    if (!selecao?.anchorNode || !selecao.focusNode || selecao.isCollapsed ||
      !view.dom.contains(selecao.anchorNode) || !view.dom.contains(selecao.focusNode)) return
    const ancora = view.posAtDOM(selecao.anchorNode, selecao.anchorOffset)
    const foco = view.posAtDOM(selecao.focusNode, selecao.focusOffset)
    const posicao = Math.min(ancora, foco) + 1
    const indice = indiceDoBloco(c.posDe, posicao)
    const el = this.el(c, indice)
    const posto = c.postos[indice]
    if (!el || (el.style.top === `${posto.topo}px` && (c.pendente < 0 || indice < c.pendente))) return
    const { top, bottom } = selecao.getRangeAt(0).getBoundingClientRect()
    if (bottom < 0 || top >= innerHeight) return
    this.salto = { doc: view.state.doc, posicao, topoNaTela: view.coordsAtPos(posicao).top, y: scrollY }
  }

  /** Corrige a rolagem no quadro em que o resultado aparece, priorizando apenas seu trecho. */
  private corrigirSalto() {
    const salto = this.salto
    this.salto = null
    const { view } = this
    if (!salto || salto.doc !== view.state.doc || this.rolagemVista !== salto.y) return
    let c = chave.getState(view.state)!
    const indice = indiceDoBloco(c.posDe, salto.posicao)
    if (c.pendente >= 0 && c.pendente <= indice) {
      limiteVisivel = Math.max(limiteVisivel, indice)
      view.dispatch(view.state.tr.setMeta(chave, "continuar").setMeta("addToHistory", false))
      c = chave.getState(view.state)!
    }
    const el = this.el(c, indice)
    if (!el) return
    this.por(c, indice, el)
    const delta = view.coordsAtPos(salto.posicao).top - salto.topoNaTela
    scrollBy(0, delta)
  }

  private prepararLotes(c: Composicao) {
    const anterior = this.postosAnteriores
    if (anterior === c.postos) return
    this.postosAnteriores = c.postos
    if (!anterior) return // o construtor das vistas posicionou o documento ao abrir
    this.ate = Math.min(this.ate, c.postos.length)
    this.de = Math.min(this.de, this.ate)
    const [de, fimRefeito] = c.faixaRefeita
    const ate = anterior.length === c.postos.length ? fimRefeito : c.postos.length
    if (de >= ate) return
    const juntouOutroLote = this.pendentes > 0
    this.de = juntouOutroLote ? Math.min(this.de, de) : de
    this.ate = juntouOutroLote ? Math.max(this.ate, ate) : ate
    this.agendarLote()
  }

  private agendarLote() {
    if (!this.idle && this.pendentes) this.idle = requestIdleCallback(this.aplicarLote, { timeout: 120 })
  }

  private aplicarLote = (prazo: IdleDeadline) => {
    this.idle = 0
    const c = chave.getState(this.view.state)!
    let feitos = 0
    while (this.de < this.ate && feitos < BLOCOS_POR_LOTE && (!feitos || prazo.timeRemaining() > 1 || prazo.didTimeout)) {
      const el = this.el(c, this.de)
      if (el) this.por(c, this.de, el)
      this.de++
      feitos++
    }
    if (feitos) {
      this.lotesExecutados++
      this.maximoPorLote = Math.max(this.maximoPorLote, feitos)
    }
    this.agendarLote()
  }

  private el(c: Composicao, i: number) {
    return elementoDoBloco(this.view, c, i)
  }
  private faixa(c: Composicao): [number, number] {
    const topo = lotes ? this.topoDaPilha - this.rolagemVista : this.view.dom.getBoundingClientRect().top
    const margem = lotes ? 120 : MARGEM
    const de = -topo - margem, ate = -topo + innerHeight + margem
    let lo = 0, hi = c.postos.length
    while (lo < hi) { const m = (lo + hi) >> 1; const b = c.postos[m]; if (b.topo + b.altura < de) lo = m + 1; else hi = m }
    let fim = lo
    while (fim < c.postos.length && c.postos[fim].topo <= ate) fim++
    return [lo, fim - 1]
  }
  /** Põe a caixa do bloco no lugar (só se mudou). */
  private por(c: Composicao, i: number, el: HTMLElement) {
    const b = c.postos[i], k = `${b.topo},${b.altura}`
    if (this.aplicado.get(el) === k) return
    const topo = `${b.topo}px`
    const altura = `${b.altura}px`
    if (el.style.top !== topo) el.style.top = topo
    if (el.style.height !== altura) el.style.height = altura
    this.aplicado.set(el, k)
  }
  atualizar() {
    if (lotes) this.registrarSalto()
    const view = this.view, c = chave.getState(view.state)!
    const [i0, i1] = this.faixa(c)
    limiteVisivel = i1
    if (!compondo && c.pendente >= 0 && c.pendente <= i1) { queueMicrotask(() => view.dispatch(view.state.tr.setMeta(chave, "continuar").setMeta("addToHistory", false))) }
    const quer = new Set<HTMLElement>()
    const add = (i: number) => { const el = this.el(c, i); if (el) { this.por(c, i, el); quer.add(el) } }
    for (let i = i0; i <= i1; i++) add(i)
    const { anchor, head } = view.state.selection
    add(indiceDoBloco(c.posDe, anchor))
    add(indiceDoBloco(c.posDe, head))
    if (lotes) {
      this.prepararLotes(c)
      desenharPaginas(c.paginas)
      return
    }
    for (const el of this.vis) if (!quer.has(el)) el.classList.remove("vis")
    for (const el of nascidos) if (!quer.has(el)) el.classList.remove("vis")
    nascidos.clear()
    for (const el of quer) if (!el.classList.contains("vis")) el.classList.add("vis")
    this.vis = quer
    if (auto && this.postosAnteriores !== c.postos) {
      const anteriores = this.postosAnteriores
      c.postos.forEach((posto, i) => {
        if (posto === anteriores?.[i]) return
        const el = this.el(c, i)
        if (el) this.por(c, i, el)
      })
      this.postosAnteriores = c.postos
    }
    desenharPaginas(c.paginas)
  }
  /** Para a conferência: põe todos os blocos no lugar (o #editor.tudo mostra todos). */
  porTodos() {
    const c = chave.getState(this.view.state)!
    c.postos.forEach((_, i) => { const el = this.el(c, i); if (el) this.por(c, i, el) })
    this.de = this.ate = 0
    cancelIdleCallback(this.idle)
    this.idle = 0
  }
}

let janela: Janela | null = null
let agendado = 0
const paginas = new Plugin<Composicao>({
  key: chave,
  state: {
    init: (_, s) => compor(s.doc),
    apply(tr, velho, sVelho, sNovo) {
      if (!tr.docChanged && !tr.getMeta(chave)) return velho
      // durante a composição (acentos, teclado do celular) não mexe no desenho: só acompanha as posições
      // (as posições dos blocos no documento, essas sim, têm de acompanhar: o texto composto já está no documento)
      if (compondo) return { ...velho, decos: velho.decos.map(tr.mapping, tr.doc), ...indexarBlocos(tr.doc), pendente: 0 }
      return recompor(velho, sVelho.doc, sNovo.doc, tr.docChanged ? tr : null)
    },
  },
  props: {
    decorations: s => chave.getState(s)!.decos,
    nodeViews: { paragraph: n => new VistaDoBloco(n), heading: n => new VistaDoBloco(n) },
    attributes: s => ({ style: `height:${chave.getState(s)!.paginas * (PAG.altura + PAG.vao)}px` }),
    handleDOMEvents: {
      compositionstart: () => { compondo = true; return false },
      compositionend: view => { compondo = false; setTimeout(() => view.dispatch(view.state.tr.setMeta(chave, "recompor"))); return false },
    },
  },
  view: v => {
    janela = new Janela(v)
    const atualizar = (view: EditorView) => {
      janela!.atualizar()
      if (!compondo && chave.getState(view.state)!.pendente >= 0 && !agendado) {
        agendado = requestIdleCallback(() => { agendado = 0; if (!compondo && chave.getState(view.state)!.pendente >= 0) view.dispatch(view.state.tr.setMeta(chave, "continuar").setMeta("addToHistory", false)) })
      }
    }
    atualizar(v)
    return { update: atualizar, destroy: () => janela!.destroy() }
  },
})

const fundo = document.getElementById("paginas")!
function desenharPaginas(n: number) {
  while (fundo.children.length < n) {
    const d = document.createElement("div")
    d.className = "pagina"
    d.style.top = `${fundo.children.length * (PAG.altura + PAG.vao)}px`
    d.dataset.n = String(fundo.children.length + 1)
    fundo.append(d)
  }
  while (fundo.children.length > n) fundo.lastElementChild!.remove()
}

// ---------- linhas com coordenadas (para o cursor e para a conferência) ----------
/** Uma linha posta: posições no documento e coordenadas na pilha de páginas. */
export type Posta = { de: number; ate: number; y: number; lh: number; pagina: number; extra: number; continua: boolean; pecas: { de: number; ate: number; x: number; css: string; hifen: boolean }[] }

function linhasDoBloco(c: Composicao, i: number): Posta[] {
  const b = c.postos[i], ini = c.posDe[i] + 1, runs = runsDe(b.node, b.e)
  if (!b.linhas.length) return [{ de: ini, ate: ini, y: absY(b.pags[0], b.ys[0]), lh: b.e.lh, pagina: b.pags[0], extra: 0, continua: false, pecas: [] }]
  return b.linhas.map((l, k) => ({
    de: ini + l.de, ate: ini + l.ate, y: absY(b.pags[k], b.ys[k]), lh: b.e.lh, pagina: b.pags[k], extra: l.extra, continua: k + 1 < b.linhas.length,
    pecas: l.pecas.map(p => ({ de: ini + p.de, ate: ini + p.ate, x: PAG.esq + p.x, css: fonteCss(b.e.fonte, runs[p.run]), hifen: p.hifen })),
  }))
}
const todasAsLinhas = (c: Composicao) => c.postos.flatMap((_, i) => linhasDoBloco(c, i))

/** A posição do documento mais perto de `x` numa linha, pela mesma medida do compositor. */
function posNaLinha(doc: PMNode, l: Posta, x: number): number {
  if (!l.pecas.length) return l.de
  let melhor = l.de, dist = Infinity
  for (const p of l.pecas) {
    const texto = doc.textBetween(p.de, p.ate)
    let espacos = 0
    for (let k = 0; k <= texto.length; k++) {
      if (k > 0 && texto[k - 1] === " ") espacos++
      const d = Math.abs(p.x + medir(texto.slice(0, k), p.css) + espacos * l.extra - x)
      if (d < dist) { dist = d; melhor = p.de + k }
    }
  }
  // na quebra por espaço, o fim da linha fica antes do espaço (depois dele o cursor já é da linha de baixo)
  return l.continua && doc.textBetween(l.ate - 1, l.ate) === " " ? Math.min(melhor, l.ate - 1) : melhor
}

/** A linha (do bloco do cursor ou vizinha) onde o cursor está desenhado. */
function ondeEsta(view: EditorView, pos: number): { linhas: Posta[]; k: number; bloco: number } {
  const c = chave.getState(view.state)!
  const bloco = indiceDoBloco(c.posDe, pos)
  const linhas = linhasDoBloco(c, bloco)
  const cand = linhas.flatMap((l, k) => (pos >= l.de && pos <= l.ate ? [k] : []))
  if (cand.length < 2) return { linhas, k: cand[0] ?? 0, bloco }
  const topo = view.coordsAtPos(pos).top - view.dom.getBoundingClientRect().top
  return { linhas, k: cand.reduce((a, b) => (Math.abs(linhas[b].y - topo) < Math.abs(linhas[a].y - topo) ? b : a)), bloco }
}

/** A coluna que as setas mantêm: vale enquanto o cursor estiver onde a última seta o deixou. */
let coluna: { x: number; pos: number } | null = null
const vertical = (dir: 1 | -1, estende: boolean): Command => (state, dispatch, view) => {
  if (!view) return false
  const c = chave.getState(state)!
  const head = state.selection.head
  const { linhas, k, bloco } = ondeEsta(view, head)
  let alvo = linhas[k + dir]
  if (!alvo) {
    const vizinho = bloco + dir
    if (vizinho < 0 || vizinho >= c.postos.length) return false
    const ls = linhasDoBloco(c, vizinho)
    alvo = dir > 0 ? ls[0] : ls[ls.length - 1]
  }
  const x = coluna && coluna.pos === head ? coluna.x : view.coordsAtPos(head).left - view.dom.getBoundingClientRect().left
  const pos = posNaLinha(state.doc, alvo, x)
  if (dispatch) {
    dispatch(state.tr.setSelection(estende ? TextSelection.create(state.doc, state.selection.anchor, pos) : TextSelection.create(state.doc, pos)).scrollIntoView())
    coluna = { x, pos }
  }
  return true
}
const pontaDaLinha = (fim: boolean, estende: boolean): Command => (state, dispatch, view) => {
  if (!view) return false
  const { linhas, k } = ondeEsta(view, state.selection.head)
  const l = linhas[k]
  let pos = fim ? l.ate : l.de
  if (fim && l.continua) { const t = state.doc.textBetween(l.de, l.ate); pos = l.ate - (t.length - t.trimEnd().length) }
  if (dispatch) dispatch(state.tr.setSelection(estende ? TextSelection.create(state.doc, state.selection.anchor, pos) : TextSelection.create(state.doc, pos)))
  return true
}

/** Backspace e Delete atravessam a divisória como numa sequência de parágrafos. */
const juntarNaDivisoria = (direcao: -1 | 1): Command => (state, dispatch) => {
  if (!(state.selection instanceof TextSelection)) return false
  const cursor = state.selection.$cursor
  if (!cursor || cursor.depth !== 2 || cursor.node(1).type !== schema.nodes.grupo) return false
  const antes = direcao < 0
  const noLimite = antes
    ? cursor.parentOffset === 0 && cursor.index(1) === 0
    : cursor.parentOffset === cursor.parent.content.size && cursor.index(1) === cursor.node(1).childCount - 1
  if (!noLimite) return false
  const divisoria = antes ? cursor.before(1) : cursor.after(1)
  if (!canJoin(state.doc, divisoria)) return false
  if (dispatch) dispatch(state.tr.join(divisoria, 2).scrollIntoView())
  return true
}

// ---------- a prova ----------
const status = document.getElementById("status")!
const log = (s: string) => { status.textContent = s }

function estatistica(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b)
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))]
  return { n: s.length, mediana: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2), max: +s[s.length - 1].toFixed(2) }
}

/** Espera a repaginação em segundo plano terminar. */
async function emDia(view: EditorView) {
  for (let k = 0; k < 2000 && (chave.getState(view.state)!.pendente >= 0 || janela?.pendentes); k++) await new Promise(r => setTimeout(r, 5))
}

/** Confere o desenho do navegador contra o compositor: cobertura, coluna, justificação e páginas. */
function conferir(view: EditorView) {
  const c = chave.getState(view.state)!
  // mostra todos os blocos, cada um no seu lugar, para medir o livro inteiro
  janela!.porTodos()
  const editor = document.getElementById("editor")!
  editor.classList.add("tudo")
  const raiz = view.dom.getBoundingClientRect()
  let soltos = 0, pecas = 0, passa = 0, maxPassa = 0, naoAlinhada = 0, maxDesvio = 0, foraDaPagina = 0, foraDoLugar = 0, maxLugar = 0
  const w = document.createTreeWalker(view.dom, NodeFilter.SHOW_TEXT)
  for (let t = w.nextNode(); t; t = w.nextNode()) if (t.textContent && !t.parentElement?.closest(".pc")) soltos++
  pecas = view.dom.querySelectorAll(".pc").length
  const direita = raiz.left + PAG.esq + COLUNA
  const linhas = todasAsLinhas(c)
  for (const l of linhas) {
    if (!l.pecas.length) continue
    const u = l.pecas[l.pecas.length - 1]
    const { node } = view.domAtPos(u.de + 1)
    const el = (node.nodeType === 3 ? node.parentElement : (node as HTMLElement))?.closest<HTMLElement>(".pc")
    const txt = el?.firstChild as Text | null
    if (!el || !txt) continue
    // a linha está onde o paginador mandou?
    const dy = el.getBoundingClientRect().top - (raiz.top + l.y)
    if (Math.abs(dy) > 0.5) foraDoLugar++
    maxLugar = Math.max(maxLugar, Math.abs(dy))
    const r = document.createRange()
    r.setStart(txt, 0); r.setEnd(txt, l.continua ? txt.data.replace(/ +$/, "").length : txt.data.length)
    const rects = r.getClientRects()
    const dir = el.classList.contains("h") ? el.getBoundingClientRect().right : rects.length ? rects[rects.length - 1].right : el.getBoundingClientRect().right
    const sobra = dir - direita
    if (sobra > 1) passa++
    maxPassa = Math.max(maxPassa, sobra)
    if (l.extra !== 0) { const d = Math.abs(sobra); if (d > 1) naoAlinhada++; maxDesvio = Math.max(maxDesvio, d) }
    if (l.y < absY(l.pagina, 0) - 0.5 || l.y + l.lh > absY(l.pagina, UTIL) + 0.5) foraDaPagina++
  }
  editor.classList.remove("tudo")
  janela!.atualizar()
  return {
    linhas: linhas.length, pecas, soltos, foraDoLugar, maxLugar: +maxLugar.toFixed(2), passa, maxPassa: +maxPassa.toFixed(2),
    justificadas: linhas.filter(l => l.extra !== 0).length, naoAlinhada, maxDesvio: +maxDesvio.toFixed(2), foraDaPagina, paginas: c.paginas,
  }
}

const quadro = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))

let tempoDoEstado = 0
let tempoDaVista = 0

function medirTransacao(this: EditorView, tr: Transaction) {
  const antes = performance.now()
  const estado = this.state.apply(tr)
  const aplicado = performance.now()
  this.updateState(estado)
  tempoDoEstado = aplicado - antes
  tempoDaVista = performance.now() - aplicado
}

/** Digita `n` caracteres em `onde`, com o lugar na tela (como quem digita), medindo cada tecla até o leiaute. */
async function digitar(view: EditorView, onde: number, n: number) {
  const tempos: number[] = [], atualizar: number[] = [], leiaute: number[] = [], compor: number[] = [], refeitos: number[] = []
  const estados: number[] = [], vistas: number[] = []
  const tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, onde))
  if (sintetico) {
    const linha = todasAsLinhas(chave.getState(view.state)!).find(l => l.de <= onde && l.ate >= onde)!
    const topo = view.dom.getBoundingClientRect().top + scrollY
    view.focus()
    scrollTo(0, Math.max(0, topo + linha.y - innerHeight / 2))
    await quadro()
    view.dispatch(tr)
  } else view.dispatch(tr.scrollIntoView())
  await quadro()
  const rolagem = Math.round(scrollY)
  let pos = onde
  for (let k = 0; k < n; k++) {
    const t0 = performance.now()
    view.dispatch(view.state.tr.insertText(k % 7 === 6 ? " " : "a", pos))
    const tAtualizou = performance.now()
    void view.dom.offsetHeight // força estilo e leiaute, como antes de pintar
    const tLeiaute = performance.now()
    tempos.push(tLeiaute - t0)
    atualizar.push(tAtualizou - t0)
    leiaute.push(tLeiaute - tAtualizou)
    const c = chave.getState(view.state)!
    compor.push(c.ms); refeitos.push(c.refeitos)
    estados.push(tempoDoEstado); vistas.push(tempoDaVista)
    pos++
    if (ritmado) await new Promise(requestAnimationFrame)
  }
  return { rolagem, tecla: estatistica(tempos), amostras: tempos.map(ms => Math.round(ms * 100) / 100),
    estadoPM: estatistica(estados), vistaPM: estatistica(vistas), atualizar: estatistica(atualizar), leiaute: estatistica(leiaute), compor: estatistica(compor), blocosRefeitos: estatistica(refeitos) }
}

/** Teclas de verdade que levaram 16 ms ou mais da tecla até a tela (Event Timing do navegador; as rápidas nem aparecem). */
const teclasLentas: { nome: string; ms: number }[] = []
new PerformanceObserver(l => { for (const e of l.getEntries()) if (/key|input/.test(e.name)) teclasLentas.push({ nome: e.name, ms: Math.round(e.duration) }) })
  .observe({ type: "event", durationThreshold: 16 } as PerformanceObserverInit)

/** Faz o salto antes de ceder a vez à repaginação ou aos lotes. A referência é o livro composto do zero. */
async function saltoAposEditar(view: EditorView, pos: number, indiceAlvo: number, inserir: string) {
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)))
  view.focus()
  scrollTo(0, 0)
  await quadro()
  const antes = chave.getState(view.state)!.postos[indiceAlvo].topo
  const tr = view.state.tr.insertText(inserir, pos).setMeta("addToHistory", false)
  const posto = paginar(tr.doc).postos[indiceAlvo]
  const linha = posto.linhas.find(l => l.pecas.some(p => posto.node.textContent.slice(p.de, p.ate).includes(MARCADOR)))!
  const k = posto.linhas.indexOf(linha)
  const yDaLinha = absY(posto.pags[k], posto.ys[k])
  view.dispatch(tr)
  const pendentesAoBuscar = {
    composicao: chave.getState(view.state)!.pendente,
    posicoes: janela?.pendentes,
    topo: elementoDoBloco(view, chave.getState(view.state)!, indiceAlvo)?.getAttribute("style"),
  }
  const t0 = performance.now()
  const encontrou = "find" in window && typeof window.find === "function" && window.find(MARCADOR, true) === true
  const msBusca = performance.now() - t0
  const conferirSalto = () => {
    const selecao = getSelection()!
    const blocoAlvo = elementoDoBloco(view, chave.getState(view.state)!, indiceAlvo)!
    const el = [...blocoAlvo.querySelectorAll(".pc")].find(peca => peca.textContent?.includes(MARCADOR))
    const atual = chave.getState(view.state)!.postos[indiceAlvo]
    const posicaoAtual = atual.linhas.findIndex(l => l.pecas.some(p => atual.node.textContent.slice(p.de, p.ate).includes(MARCADOR)))
    const rect = el?.getBoundingClientRect()
    const origem = view.dom.getBoundingClientRect().top
    return {
      selecionou: selecao.toString() === MARCADOR,
      yReal: rect === undefined ? null : Math.round(rect.top - origem),
      esperado: yDaLinha,
      emComposicao: absY(atual.pags[posicaoAtual], atual.ys[posicaoAtual]),
      deslocamento: Math.round(posto.topo - antes),
      naTela: !!rect && rect.top >= 0 && rect.bottom <= innerHeight,
      scroll: Math.round(scrollY),
      certo: !!rect && Math.abs(rect.top - origem - yDaLinha) < 1 && rect.top >= 0 && rect.bottom <= innerHeight,
    }
  }
  const imediato = conferirSalto()
  await quadro()
  const primeiroQuadro = conferirSalto()
  const msAteQuadro = performance.now() - t0
  await emDia(view)
  await quadro()
  const emDiaResultado = conferirSalto()
  view.dispatch(view.state.tr.delete(pos, pos + inserir.length).setMeta("addToHistory", false))
  await emDia(view)
  return { encontrou, msBusca, msAteQuadro, pendentesAoBuscar, imediato, primeiroQuadro, emDia: emDiaResultado }
}

async function main() {
  log("Carregando fontes…")
  await carregar()
  log("Montando o livro de teste…")
  const { doc: base, origem, copias } = await livroDeTeste(sintetico ? 321 : 300, !sintetico)
  const indice = Math.floor(base.childCount * 0.75)
  let doc = base
  if (sintetico) {
    const bloco = base.child(indice)
    const comMarcador = bloco.copy(bloco.content.append(Fragment.from(schema.text(" " + MARCADOR))))
    doc = base.copy(base.content.replaceChild(indice, comMarcador))
  }
  if (agrupar) doc = comGrupos(doc)
  const t0 = performance.now()
  const state = EditorState.create({
    doc,
    plugins: [
      history(),
      keymap({
        "Mod-z": undo, "Mod-y": redo, "Mod-Shift-z": redo,
        "Mod-b": toggleMark(schema.marks.strong), "Mod-i": toggleMark(schema.marks.em),
        ArrowUp: vertical(-1, false), ArrowDown: vertical(1, false), "Shift-ArrowUp": vertical(-1, true), "Shift-ArrowDown": vertical(1, true),
        Home: pontaDaLinha(false, false), End: pontaDaLinha(true, false), "Shift-Home": pontaDaLinha(false, true), "Shift-End": pontaDaLinha(true, true),
      }),
      ...(agrupar ? [keymap({ Backspace: juntarNaDivisoria(-1), Delete: juntarNaDivisoria(1) })] : []),
      keymap(baseKeymap),
      paginas,
    ],
  })
  const tCompor = chave.getState(state)!.ms
  const view = new EditorView(document.getElementById("editor")!, { state, dispatchTransaction: sintetico ? medirTransacao : undefined })
  void view.dom.offsetHeight
  const tAbrir = performance.now() - t0
  const original = view.state.doc
  const c0 = chave.getState(view.state)!
  log(`Livro de teste: ${origem} × ${copias} = ${c0.paginas} páginas. Conferindo…`)
  await new Promise(r => setTimeout(r, 50))
  const antes = conferir(view)

  // digitação: começo do livro (empurra o livro todo), meio e fim
  const ls0 = todasAsLinhas(c0)
  const ondes = { comeco: ls0[3].de + 2, meio: ls0[Math.floor(ls0.length / 2)].de + 3, fim: ls0[ls0.length - 5].de + 2 }
  const digitacao: Record<string, Awaited<ReturnType<typeof digitar>>> = {}
  // cada trecho digita no lugar já deslocado pelo que se digitou antes dele
  let deslocamento = 0
  for (const [nome, onde] of Object.entries(ondes)) { digitacao[nome] = await digitar(view, onde + deslocamento, 60); deslocamento += 60; await emDia(view) }
  const depoisDeDigitar = conferir(view)
  // desfazer tudo
  let desfeitos = 0
  while (undoDepth(view.state) > 0 && desfeitos < 1000) { undo(view.state, view.dispatch); desfeitos++ }
  await emDia(view)
  const desfez = view.state.doc.eq(original)
  const depoisDeDesfazer = conferir(view)

  // seleção da página 1 à página 3 (o ProseMirror só põe a seleção no DOM com o editor em foco)
  view.focus()
  const ls = todasAsLinhas(chave.getState(view.state)!)
  const l1 = ls.find(l => l.pagina === 0 && l.pecas.length)!, l3 = ls.filter(l => l.pagina === 2 && l.pecas.length).at(-1)!
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, l1.de + 2, l3.ate - 1)))
  // as pontas da seleção do DOM são as do ProseMirror (com a página 3 fora da tela)
  const ds = window.getSelection()!
  const pontas = { anchor: view.posAtDOM(ds.anchorNode!, ds.anchorOffset) === l1.de + 2, head: view.posAtDOM(ds.focusNode!, ds.focusOffset) === l3.ate - 1 }
  // e o texto selecionado no navegador é o do documento (com todos os blocos mostrados)
  janela!.porTodos(); document.getElementById("editor")!.classList.add("tudo")
  const selecao = { estado: view.state.doc.textBetween(l1.de + 2, l3.ate - 1, "").replace(/[\s\u00AD-]+/g, ""), dom: ds.toString().replace(/[\s\u00AD-]+/g, "") }
  document.getElementById("editor")!.classList.remove("tudo"); janela!.atualizar()

  // setas: descer da última linha da página 1 cai na primeira da página 2, na mesma coluna
  // a primeira virada de página entre duas linhas justificadas de texto corrido
  const ult = ls.find((l, k) => l.extra > 0 && ls[k + 1]?.extra > 0 && ls[k + 1].pagina === l.pagina + 1)!
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, Math.floor((ult.de + ult.ate) / 2))))
  const xAntes = view.coordsAtPos(view.state.selection.head).left
  vertical(1, false)(view.state, view.dispatch, view)
  const caiu = ondeEsta(view, view.state.selection.head)
  const seta = { de: ult.pagina + 1, para: caiu.linhas[caiu.k].pagina + 1, desvioX: +Math.abs(view.coordsAtPos(view.state.selection.head).left - xAntes).toFixed(1) }
  view.dispatch(view.state.tr.setSelection(Selection.atStart(view.state.doc)))

  const r = {
    origem, copias, paginas: c0.paginas, blocos: c0.postos.length, grupos: agrupar ? doc.childCount : 0, abrir: { compor: +tCompor.toFixed(1), total: +tAbrir.toFixed(1) },
    antes, digitacao, depoisDeDigitar, desfez, desfeitos, depoisDeDesfazer,
    selecao: { pontas, igual: selecao.estado === selecao.dom, estado: selecao.estado.length, dom: selecao.dom.length }, seta,
  }
  ;(window as unknown as { prova2: unknown }).prova2 = { resultado: r, view, teclasLentas, conferir: () => conferir(view), digitar: (o: number, n: number) => digitar(view, o, n), emDia: () => emDia(view), chave, schema, todasAsLinhas: () => todasAsLinhas(chave.getState(view.state)!),
    saltoAposEditar: (grande: boolean) => saltoAposEditar(view, ondes.comeco, indice, grande
      ? "Uma linha de verificação da busca após editar. ".repeat(130)
      : "Um trecho curto de verificação inserido no primeiro parágrafo. "),
    lotes: () => ({ feitos: janela?.lotesExecutados, maximo: janela?.maximoPorLote }),
  }
  const d = digitacao.comeco.tecla
  log(`${c0.paginas} páginas (${origem} × ${copias}). Abrir: ${r.abrir.total} ms. Tecla no começo do livro: mediana ${d.mediana} ms, p95 ${d.p95} ms. Desfazer tudo volta ao original: ${desfez ? "sim" : "NÃO"}. Linhas fora da coluna: ${antes.passa}. Texto solto: ${antes.soltos}.`)
  view.focus()
  if (sintetico) {
    scrollTo(0, 0)
    await quadro()
    document.documentElement.dataset.pronto = "sim"
  }
}

main().catch(e => { log(`Erro: ${e?.stack ?? e}`); console.error(e) })
