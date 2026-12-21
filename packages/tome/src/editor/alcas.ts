/**
 * As alças da imagem e da caixa de texto selecionadas: redimensionar pelos cantos e lados, girar pela alça de cima,
 * mover arrastando (no texto, quando a imagem está alinhada com ele; na página, quando tem posição livre) e recortar.
 * Tudo vira um comando só ao soltar o botão; durante o arrasto, só o contorno das alças se mexe.
 */
import type { Node } from "prosemirror-model"
import { NodeSelection, type Transaction } from "prosemirror-state"
import type { EditorView } from "prosemirror-view"
import { caixaGirada, lerRecorte, type Recorte } from "../nucleo/imagens"
import type { Composicao } from "../paginas/paginar"
import type { Pagina, Retangulo } from "../paginas/resultado"
import type { IndiceDoDocumento } from "./documento"
import { ajustarImagem, mudarQuadro, objetoSelecionado, type ObjetoSelecionado } from "./objetos"

const MM = 96 / 25.4
const paraMm = (px: number) => Math.round(px / MM * 10) / 10
type Folha = { topo: number; x: number; pagina: Pagina }

export type ContextoAlcas = {
  view: EditorView
  palco: HTMLElement
  escala: () => number
  leiaute: () => { composto: Composicao; indice: IndiceDoDocumento; folhas: readonly Folha[] }
  /** O ponto da tela no documento (o mesmo do clique). */
  ponto: (clienteX: number, clienteY: number) => { pos: number; texto: boolean } | null
  /** O recorte pelas alças ligou ou desligou (a faixa mostra o botão apertado). */
  aoMudarRecorte?: (ligado: boolean) => void
}

/** Onde está o objeto selecionado, em px do documento (x da folha, y desde o topo da primeira folha). */
type Alvo = {
  sel: ObjetoSelecionado
  caixa: Retangulo
  quadro: { largura: number; altura: number }
  giro: number
  folha: Folha | null
  /** Move pelo texto (a imagem alinhada com ele); senão, pela página. */
  noFluxo: boolean
  recorte: Recorte | null
}

const ALCAS = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const
type Alca = typeof ALCAS[number]
const sinal = (a: string) => ({ x: a.includes("e") ? 1 : a.includes("w") ? -1 : 0, y: a.includes("s") ? 1 : a.includes("n") ? -1 : 0 })
function girarVetor(x: number, y: number, graus: number) {
  const r = graus * Math.PI / 180, c = Math.cos(r), s = Math.sin(r)
  return { x: x * c - y * s, y: x * s + y * c }
}

export class Alcas {
  private camada: HTMLElement
  private recorteLigado = false
  private alvo: Alvo | null = null
  private soltarGesto?: () => void
  /** Durante um arrasto, o desenho não volta ao do documento. */
  private emGesto = false

  constructor(private c: ContextoAlcas) {
    const doc = c.palco.ownerDocument
    this.camada = doc.createElement("div")
    this.camada.className = "tome-alcas"
    this.camada.setAttribute("aria-hidden", "true")
    this.camada.addEventListener("mousedown", this.apertarAlca)
    c.palco.append(this.camada)
  }

  fechar() {
    this.soltarGesto?.()
    this.camada.remove()
  }

  get emRecorte() { return this.recortando && !!this.alvo }

  private get recortando() { return this.recorteLigado }
  private set recortando(v: boolean) {
    if (v === this.recorteLigado) return
    this.recorteLigado = v
    this.c.aoMudarRecorte?.(v)
  }

  /** O lugar do objeto na folha (mm do canto) e o tamanho do quadro (px), como estão agora. */
  medidas(): { x: number; y: number; largura: number; altura: number } | null {
    const alvo = this.alvo
    if (!alvo) return null
    const folha = alvo.folha ?? this.folhaEm(alvo.caixa.y)
    return { x: paraMm(alvo.caixa.x - (folha?.x ?? 0)), y: paraMm(alvo.caixa.y - (folha?.topo ?? 0)), largura: alvo.quadro.largura, altura: alvo.quadro.altura }
  }

  /** Liga ou desliga o recorte da imagem selecionada (só sem giro). Diz se ficou ligado. */
  alternarRecorte(ligar = !this.recortando): boolean {
    const alvo = this.alvo
    this.recortando = ligar && !!alvo && alvo.sel.tipo === "imagem" && !alvo.giro
    this.atualizar()
    return this.recortando
  }

  atualizar() {
    if (this.emGesto) return
    const sel = objetoSelecionado(this.c.view.state)
    const alvo = sel ? this.localizar(sel) : null
    if (!alvo || alvo.sel.tipo !== "imagem" || alvo.giro || this.alvo?.sel.pos !== alvo.sel.pos) this.recortando = false
    this.alvo = alvo
    this.desenhar()
  }

  /** O clique numa imagem: seleciona e, se o botão seguir apertado e o mouse andar, move. */
  apertarImagem(e: MouseEvent, pos: number): boolean {
    const { view } = this.c
    const no = view.state.doc.nodeAt(pos)
    if (!no || no.type.name !== "imagem") return false
    e.preventDefault()
    view.focus()
    if (!(view.state.selection instanceof NodeSelection && view.state.selection.from === pos)) {
      view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)))
    }
    this.atualizar()
    if (this.alvo && !this.recortando) this.mover(e)
    return true
  }

  // ---------- onde ----------

  private localizar(sel: ObjetoSelecionado): Alvo | null {
    const { composto, indice, folhas } = this.c.leiaute()
    if (sel.tipo === "quadro") {
      for (const [i, pagina] of composto.paginas.entries()) for (const banda of pagina.bandas) for (const coluna of banda.colunas) {
        for (const q of coluna.quadros) {
          if (indice.localizar(q.bloco.chave as Node)?.offset !== sel.pos) continue
          const folha = folhas[i] ?? null
          const caixa = { x: (folha?.x ?? 0) + q.x, y: (folha?.topo ?? 0) + q.y, largura: q.largura, altura: q.altura }
          return { sel, caixa, quadro: { largura: q.largura, altura: q.altura }, giro: 0, folha, noFluxo: false, recorte: null }
        }
      }
      return null
    }
    const noFluxo = sel.volta === "linha"
    if (sel.sozinha) {
      for (const [i, pagina] of composto.paginas.entries()) for (const banda of pagina.bandas) for (const coluna of banda.colunas) {
        for (const im of coluna.imagens) {
          if (indice.localizar(im.bloco.chave as Node)?.offset !== sel.pos - 1) continue
          const folha = folhas[i] ?? null
          return {
            sel, caixa: { x: (folha?.x ?? 0) + im.x, y: (folha?.topo ?? 0) + im.y, largura: im.largura, altura: im.altura }, quadro: im.quadro,
            giro: sel.visual.giro, folha, noFluxo, recorte: sel.visual.recorte,
          }
        }
      }
    }
    // A imagem no meio do texto: a caixa que a decoração pôs na tela.
    const dom = this.c.view.nodeDOM(sel.pos)
    if (!(dom instanceof HTMLElement)) return null
    const r = dom.getBoundingClientRect(), base = this.c.view.dom.getBoundingClientRect(), k = this.c.escala()
    if (!r.width && !r.height) return null
    const caixa = { x: (r.left - base.left) / k, y: (r.top - base.top) / k, largura: r.width / k, altura: r.height / k }
    const l = parseFloat(dom.style.getPropertyValue("--tq-l")), a = parseFloat(dom.style.getPropertyValue("--tq-a"))
    return {
      sel, caixa, quadro: l > 0 && a > 0 ? { largura: l, altura: a } : { largura: caixa.largura, altura: caixa.altura },
      giro: sel.visual.giro, folha: null, noFluxo: true, recorte: sel.visual.recorte,
    }
  }

  // ---------- desenho ----------

  /** O deslocamento do documento (a superfície) dentro do palco, em px sem zoom. */
  private origem() {
    const a = this.c.view.dom.getBoundingClientRect(), b = this.c.palco.getBoundingClientRect(), k = this.c.escala()
    return { x: (a.left - b.left) / k, y: (a.top - b.top) / k }
  }

  private desenhar(previa?: { cx: number; cy: number; largura: number; altura: number; giro: number; fantasma?: Retangulo }) {
    const alvo = this.alvo
    if (!alvo) { this.camada.replaceChildren(); return }
    const doc = this.camada.ownerDocument, o = this.origem()
    const cx = previa?.cx ?? alvo.caixa.x + alvo.caixa.largura / 2, cy = previa?.cy ?? alvo.caixa.y + alvo.caixa.altura / 2
    const largura = previa?.largura ?? alvo.quadro.largura, altura = previa?.altura ?? alvo.quadro.altura
    const giro = previa?.giro ?? alvo.giro
    const caixa = doc.createElement("div")
    caixa.className = "tome-alca-caixa"
    caixa.dataset.tipo = alvo.sel.tipo
    if (this.recortando) caixa.dataset.recorte = ""
    Object.assign(caixa.style, {
      left: `${o.x + cx - largura / 2}px`, top: `${o.y + cy - altura / 2}px`, width: `${largura}px`, height: `${altura}px`,
      transform: giro ? `rotate(${giro}deg)` : "",
    })
    for (const a of ALCAS) {
      const alca = doc.createElement("span")
      alca.className = "tome-alca"
      alca.dataset.alca = (this.recortando ? "c-" : "") + a
      caixa.append(alca)
    }
    if (alvo.sel.tipo === "imagem" && !this.recortando) {
      const giroAlca = doc.createElement("span")
      giroAlca.className = "tome-alca tome-alca-giro"
      giroAlca.dataset.alca = "giro"
      caixa.append(giroAlca)
    }
    if (alvo.sel.tipo === "quadro") {
      const mover = doc.createElement("span")
      mover.className = "tome-alca tome-alca-mover"
      mover.dataset.alca = "mover"
      mover.title = "Arraste para mover a caixa"
      caixa.append(mover)
    }
    const filhos: HTMLElement[] = [caixa]
    if (this.recortando && previa?.fantasma) {
      const f = doc.createElement("div")
      f.className = "tome-alca-fantasma"
      Object.assign(f.style, { left: `${o.x + previa.fantasma.x}px`, top: `${o.y + previa.fantasma.y}px`, width: `${previa.fantasma.largura}px`, height: `${previa.fantasma.altura}px` })
      filhos.unshift(f)
    }
    this.camada.replaceChildren(...filhos)
  }

  // ---------- gestos ----------

  private apertarAlca = (e: MouseEvent) => {
    const alca = (e.target as Element | null)?.closest<HTMLElement>("[data-alca]")?.dataset.alca
    if (!alca || e.button !== 0 || !this.alvo) return
    e.preventDefault()
    e.stopPropagation()
    if (alca === "giro") this.girar(e)
    else if (alca === "mover") this.mover(e)
    else if (alca.startsWith("c-")) this.recortar(e, alca.slice(2) as Alca)
    else this.redimensionar(e, alca as Alca)
  }

  /** Acompanha o mouse até soltar. `dx`, `dy`: o quanto andou, em px do documento. */
  private gesto(inicio: MouseEvent, mover: (dx: number, dy: number, e: MouseEvent) => void, soltar: (dx: number, dy: number, e: MouseEvent, mexeu: boolean) => void) {
    this.soltarGesto?.()
    const documento = this.c.view.dom.ownerDocument, janela = documento.defaultView!
    const k = this.c.escala()
    let mexeu = false
    const delta = (e: MouseEvent) => [(e.clientX - inicio.clientX) / k, (e.clientY - inicio.clientY) / k] as const
    const aoMover = (e: MouseEvent) => {
      if (!(e.buttons & 1)) { aoSoltar(e); return }
      if (!mexeu && Math.hypot(e.clientX - inicio.clientX, e.clientY - inicio.clientY) < 3) return
      mexeu = true
      this.emGesto = true
      e.preventDefault()
      mover(...delta(e), e)
    }
    const aoSoltar = (e: MouseEvent) => {
      encerrar()
      soltar(...delta(e), e, mexeu)
      this.atualizar()
    }
    const encerrar = () => {
      documento.removeEventListener("mousemove", aoMover, true)
      documento.removeEventListener("mouseup", aoSoltar, true)
      janela.removeEventListener("blur", cancelar)
      this.emGesto = false
      this.soltarGesto = undefined
    }
    const cancelar = () => { encerrar(); this.atualizar() }
    documento.addEventListener("mousemove", aoMover, true)
    documento.addEventListener("mouseup", aoSoltar, true)
    janela.addEventListener("blur", cancelar)
    this.soltarGesto = cancelar
  }

  private redimensionar(inicio: MouseEvent, alca: Alca) {
    const alvo = this.alvo!
    const s = sinal(alca), q0 = alvo.quadro
    const c0 = { x: alvo.caixa.x + alvo.caixa.largura / 2, y: alvo.caixa.y + alvo.caixa.altura / 2 }
    const calcular = (dx: number, dy: number, e: MouseEvent) => {
      const local = girarVetor(dx, dy, -alvo.giro)
      let largura = q0.largura + s.x * local.x, altura = q0.altura + s.y * local.y
      // Pelos cantos, a imagem guarda a proporção (com Shift, não).
      if (s.x && s.y && alvo.sel.tipo === "imagem" && !e.shiftKey) {
        const k = Math.max(largura / q0.largura, altura / q0.altura)
        largura = q0.largura * k
        altura = q0.altura * k
      }
      largura = Math.max(8, largura)
      altura = Math.max(8, altura)
      // O lado oposto fica parado: o centro anda metade do que a caixa cresceu, na direção da alça.
      const d = girarVetor(s.x * (largura - q0.largura) / 2, s.y * (altura - q0.altura) / 2, alvo.giro)
      return { largura, altura, cx: c0.x + d.x, cy: c0.y + d.y }
    }
    this.gesto(inicio, (dx, dy, e) => {
      const r = calcular(dx, dy, e)
      this.desenhar({ ...r, giro: alvo.giro })
    }, (dx, dy, e, mexeu) => {
      if (!mexeu) return
      const r = calcular(dx, dy, e)
      if (alvo.sel.tipo === "imagem") {
        const attrs: Record<string, unknown> = { largura: Math.round(r.largura), altura: Math.round(r.altura) }
        const livre = this.livreDoCentro(alvo, r.cx, r.cy, caixaGirada(r.largura, r.altura, alvo.giro))
        if (livre) attrs.livre = livre
        this.c.view.dispatch(this.comAjuste(attrs))
      } else {
        const parcial: Record<string, unknown> = { largura: paraMm(r.largura) }
        if (s.y) parcial.altura = paraMm(r.altura)
        const livre = this.livreDoCentro(alvo, r.cx, r.cy, { largura: r.largura, altura: r.altura })
        if (livre) parcial.livre = livre
        mudarQuadro(parcial)(this.c.view.state, tr => this.c.view.dispatch(tr))
      }
    })
  }

  private girar(inicio: MouseEvent) {
    const alvo = this.alvo!
    const cx = alvo.caixa.x + alvo.caixa.largura / 2, cy = alvo.caixa.y + alvo.caixa.altura / 2
    const base = this.c.view.dom.getBoundingClientRect(), k = this.c.escala()
    const angulo = (e: MouseEvent) => {
      const x = (e.clientX - base.left) / k - cx, y = (e.clientY - base.top) / k - cy
      let g = Math.atan2(y, x) * 180 / Math.PI + 90
      g = e.shiftKey ? Math.round(g / 15) * 15 : Math.round(g)
      return ((g + 540) % 360) - 180
    }
    this.gesto(inicio, (_dx, _dy, e) => this.desenhar({ cx, cy, largura: alvo.quadro.largura, altura: alvo.quadro.altura, giro: angulo(e) }),
      (_dx, _dy, e, mexeu) => {
        if (!mexeu) return
        const giro = angulo(e)
        const attrs: Record<string, unknown> = { giro }
        const livre = this.livreDoCentro(alvo, cx, cy, caixaGirada(alvo.quadro.largura, alvo.quadro.altura, giro))
        if (livre) attrs.livre = livre
        // Girada, a imagem não tem recorte pelas alças: sai do modo de recorte.
        this.recortando = false
        this.c.view.dispatch(this.comAjuste(attrs))
      })
  }

  private mover(inicio: MouseEvent) {
    const alvo = this.alvo!
    const cx = alvo.caixa.x + alvo.caixa.largura / 2, cy = alvo.caixa.y + alvo.caixa.altura / 2
    this.gesto(inicio, (dx, dy) => this.desenhar({ cx: cx + dx, cy: cy + dy, largura: alvo.quadro.largura, altura: alvo.quadro.altura, giro: alvo.giro }),
      (dx, dy, e, mexeu) => {
        if (!mexeu) return
        if (alvo.noFluxo) this.moverNoTexto(alvo, e)
        else this.moverNaPagina(alvo, dx, dy, e)
      })
  }

  private recortar(inicio: MouseEvent, alca: Alca) {
    const alvo = this.alvo!
    if (alvo.sel.tipo !== "imagem") return
    const r0 = alvo.recorte ?? { cima: 0, baixo: 0, esquerda: 0, direita: 0 }
    const W = alvo.quadro.largura / (1 - r0.esquerda - r0.direita), H = alvo.quadro.altura / (1 - r0.cima - r0.baixo)
    // O quadro sem giro: a caixa é o próprio quadro. O arquivo inteiro aparece tracejado em volta.
    const x0 = alvo.caixa.x + (alvo.caixa.largura - alvo.quadro.largura) / 2 - r0.esquerda * W
    const y0 = alvo.caixa.y + (alvo.caixa.altura - alvo.quadro.altura) / 2 - r0.cima * H
    const s = sinal(alca)
    const calcular = (dx: number, dy: number): Recorte => {
      const r = { ...r0 }
      if (s.x < 0) r.esquerda = r0.esquerda + dx / W
      if (s.x > 0) r.direita = r0.direita - dx / W
      if (s.y < 0) r.cima = r0.cima + dy / H
      if (s.y > 0) r.baixo = r0.baixo - dy / H
      return lerRecorte(r) ?? { cima: 0, baixo: 0, esquerda: 0, direita: 0 }
    }
    const fantasma = { x: x0, y: y0, largura: W, altura: H }
    const previa = (r: Recorte) => {
      const largura = W * (1 - r.esquerda - r.direita), altura = H * (1 - r.cima - r.baixo)
      return { largura, altura, cx: x0 + r.esquerda * W + largura / 2, cy: y0 + r.cima * H + altura / 2 }
    }
    this.desenhar({ ...previa(r0), giro: 0, fantasma })
    this.gesto(inicio, (dx, dy) => this.desenhar({ ...previa(calcular(dx, dy)), giro: 0, fantasma }), (dx, dy, _e, mexeu) => {
      if (!mexeu) return
      const r = calcular(dx, dy), p = previa(r)
      const vazio = !r.cima && !r.baixo && !r.esquerda && !r.direita
      const attrs: Record<string, unknown> = { recorte: vazio ? null : r, largura: Math.max(4, Math.round(p.largura)), altura: Math.max(4, Math.round(p.altura)) }
      const livre = this.livreDoCentro(alvo, p.cx, p.cy, { largura: p.largura, altura: p.altura })
      if (livre) attrs.livre = livre
      this.c.view.dispatch(this.comAjuste(attrs))
    })
  }

  // ---------- documento ----------

  private comAjuste(attrs: Record<string, unknown>): Transaction {
    const { view } = this.c
    let tr = view.state.tr
    ajustarImagem(attrs)(view.state, t => { tr = t })
    return tr
  }

  /** A posição livre (mm) que põe a caixa `tamanho` com o centro em (`cx`, `cy`); null sem posição livre. */
  private livreDoCentro(alvo: Alvo, cx: number, cy: number, tamanho: { largura: number; altura: number }) {
    const livre = alvo.sel.tipo === "imagem" ? alvo.sel.visual.livre : alvo.sel.quadro.livre
    if (!livre || !alvo.folha) return null
    return { x: paraMm(cx - tamanho.largura / 2 - alvo.folha.x), y: paraMm(cy - tamanho.altura / 2 - alvo.folha.topo) }
  }

  /** A folha sob o ponto `y` do documento (ou a mais perto). */
  private folhaEm(y: number): Folha | null {
    const { folhas } = this.c.leiaute()
    let melhor: Folha | null = null, distancia = Infinity
    for (const f of folhas) {
      const d = Math.max(0, f.topo - y, y - f.topo - f.pagina.modelo.altura)
      if (d < distancia) { distancia = d; melhor = f }
    }
    return melhor
  }

  /** O começo do bloco do topo em que caiu o ponto (onde um bloco movido entra), ou null. */
  private lugarDoBloco(e: MouseEvent): number | null {
    const p = this.c.ponto(e.clientX, e.clientY)
    if (!p) return null
    const $p = this.c.view.state.doc.resolve(p.pos)
    if ($p.depth < 2) return p.pos
    // Na segunda metade do parágrafo, depois dele.
    return p.texto && $p.depth === 2 && $p.parentOffset > $p.parent.content.size / 2 ? $p.after(2) : $p.before(2)
  }

  /** Tira o bloco de `de` e o põe em `para` (posições do documento atual), com os atributos novos. */
  private moverBloco(de: number, no: Node, para: number, attrs?: Record<string, unknown>): Transaction | null {
    const { state } = this.c.view
    if (para >= de && para <= de + no.nodeSize) return null
    const tr = state.tr.delete(de, de + no.nodeSize)
    const destino = tr.mapping.map(para)
    tr.insert(destino, attrs ? no.type.create({ ...no.attrs, ...attrs }, no.content, no.marks) : no)
    return tr
  }

  private moverNoTexto(alvo: Alvo, e: MouseEvent) {
    if (alvo.sel.tipo !== "imagem") return
    const { view } = this.c
    if (alvo.sel.sozinha) {
      const para = this.lugarDoBloco(e)
      const paragrafo = view.state.doc.resolve(alvo.sel.pos).parent
      const tr = para === null ? null : this.moverBloco(alvo.sel.pos - 1, paragrafo, para)
      if (!tr) return
      // O começo do bloco inserido: o lugar de destino, preso à esquerda da inserção.
      view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, tr.mapping.map(para!, -1) + 1)).scrollIntoView())
      return
    }
    const p = this.c.ponto(e.clientX, e.clientY)
    if (!p?.texto || p.pos === alvo.sel.pos || p.pos === alvo.sel.pos + 1) return
    const tr = view.state.tr.delete(alvo.sel.pos, alvo.sel.pos + 1)
    const destino = tr.mapping.map(p.pos)
    tr.insert(destino, alvo.sel.no)
    view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, destino)).scrollIntoView())
  }

  private moverNaPagina(alvo: Alvo, dx: number, dy: number, e: MouseEvent) {
    const { view } = this.c
    const base = view.dom.getBoundingClientRect(), k = this.c.escala()
    const destino = this.folhaEm((e.clientY - base.top) / k)
    if (!destino) return
    const livre = { x: paraMm(alvo.caixa.x + dx - destino.x), y: paraMm(alvo.caixa.y + dy - destino.topo) }
    // Em outra página, a âncora vai junto: o objeto passa a pertencer ao parágrafo onde caiu.
    const outraPagina = alvo.folha && destino !== alvo.folha
    const para = outraPagina ? this.lugarDoBloco(e) : null
    if (alvo.sel.tipo === "imagem") {
      const volta = alvo.sel.visual.volta ?? alvo.sel.volta
      const attrs = { livre, volta }
      const paragrafo = view.state.doc.resolve(alvo.sel.pos).parent
      if (para !== null && alvo.sel.sozinha) {
        const tr = this.moverBloco(alvo.sel.pos - 1, paragrafo, para)
        if (tr) {
          const inicio = tr.mapping.map(para, -1)
          tr.setNodeMarkup(inicio + 1, undefined, { ...alvo.sel.no.attrs, ...attrs })
          view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, inicio + 1)))
          return
        }
      }
      view.dispatch(this.comAjuste(attrs))
      return
    }
    const quadro = { ...alvo.sel.quadro, livre, volta: alvo.sel.quadro.volta ?? "quadrado" }
    if (para !== null) {
      const tr = this.moverBloco(alvo.sel.pos, alvo.sel.no, para, { quadro })
      if (tr) {
        const inicio = tr.mapping.map(para, -1)
        view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, inicio)))
        return
      }
    }
    mudarQuadro({ livre, volta: quadro.volta })(view.state, tr => view.dispatch(tr))
  }
}
