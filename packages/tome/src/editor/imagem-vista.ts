import type { Node } from "prosemirror-model"
import type { NodeView } from "prosemirror-view"
import { lerVisual } from "../nucleo/imagens"
import { vestirImagem } from "../paginas/objetos"
import { URL_DE_IMAGEM } from "../paginas/pintar"

/** A vista de cada imagem na tela, para o clique achar a posição dela no documento. */
export const vistasDeImagem = new WeakMap<Element, ImagemVista>()

/** Os atributos que mudam o desenho da imagem; o resto (o tamanho, a posição) vem da decoração. */
const DESENHO = ["src", "alt", "recorte", "giro", "espelhar", "borda", "sombra", "filtro", "mascara"] as const

/**
 * A imagem no editor: a caixa (posta pela decoração, com o quadro em `--tq-l`/`--tq-a`) e, dentro, a moldura com o
 * recorte, o giro, o espelho e a cor, como na página pronta. `data-tome-objeto` marca o que o clique seleciona inteiro.
 */
export class ImagemVista implements NodeView {
  dom: HTMLElement
  private conteudo?: HTMLElement
  private url?: string

  constructor(private no: Node, private documento: Document, private resolver: (src: string) => string | undefined,
    readonly posicao: () => number | undefined) {
    this.dom = documento.createElement("span")
    this.dom.setAttribute("data-tome-objeto", "imagem")
    vistasDeImagem.set(this.dom, this)
    this.pintar()
  }

  private pintar() {
    const src = String(this.no.attrs.src)
    const alt = String(this.no.attrs.alt || "")
    const url = this.resolver(src) ?? src
    if (!this.conteudo || url !== this.url) {
      if (URL_DE_IMAGEM.test(url)) {
        const img = this.documento.createElement("img")
        img.src = url
        img.draggable = false
        this.conteudo = img
      } else {
        const aviso = this.documento.createElement("span")
        aviso.className = "tome-atomo tome-imagem-ausente"
        aviso.setAttribute("role", "img")
        this.conteudo = aviso
      }
      this.url = url
    }
    if (this.conteudo instanceof HTMLImageElement) this.conteudo.alt = alt
    else {
      this.conteudo.textContent = alt || "Imagem"
      this.conteudo.setAttribute("aria-label", alt || "Imagem")
    }
    this.conteudo.removeAttribute("style")
    vestirImagem(this.dom, this.conteudo, lerVisual(this.no.attrs))
  }

  update(no: Node): boolean {
    if (no.type !== this.no.type) return false
    const mudou = DESENHO.some(a => JSON.stringify(no.attrs[a]) !== JSON.stringify(this.no.attrs[a]))
    this.no = no
    if (mudou) this.pintar()
    return true
  }

  ignoreMutation() { return true }
  stopEvent() { return false }
}
