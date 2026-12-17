import { aparenciaDaCelula, type AparenciaCelula, type TonsDaTabela } from "./tabelas"
import { alturaDaImagem } from "./compor-texto"
import type { Composicao } from "./paginar"
import { CSS_OBJETOS, desenharQuadro, vestirImagem } from "./objetos"
import type { FaixaPosta, ImagemPosta, LinhaPosta, Retangulo } from "./resultado"
import type { VisualImagem } from "../nucleo/imagens"

export type OpcoesPintor = {
  /** Resolve o identificador do documento para uma URL de Blob ou uma imagem incorporada. */
  imagem?: (src: string) => string | undefined
}

const px = (n: number): string => `${n}px`
function retangulo(el: HTMLElement, r: Retangulo) {
  Object.assign(el.style, { position: "absolute", left: px(r.x), top: px(r.y), width: px(r.largura), height: px(r.altura) })
}

function elemento(doc: Document, tag: string, classe?: string): HTMLElement {
  const el = doc.createElement(tag)
  if (classe) el.className = classe
  return el
}

/** As URLs que a página aceita numa imagem: as do anfitrião (Blob) e as incorporadas, nunca da rede. */
export const URL_DE_IMAGEM = /^blob:|^data:image\/(?:png|jpeg|gif|webp|avif|svg\+xml)[;,]/iu

function imagem(doc: Document, src: string, alt: string, resolver?: OpcoesPintor["imagem"]): HTMLElement {
  const url = resolver?.(src) ?? src
  if (URL_DE_IMAGEM.test(url)) {
    const img = doc.createElement("img")
    img.alt = alt
    img.src = url
    return img
  }
  const legenda = elemento(doc, "span", "tome-imagem-ausente")
  legenda.textContent = alt || "Imagem indisponível"
  legenda.setAttribute("role", "img")
  legenda.setAttribute("aria-label", legenda.textContent)
  return legenda
}

/** A imagem com a aparência dela: a caixa é o retângulo que ela ocupa; `quadro`, o tamanho antes do giro. */
function objeto(doc: Document, src: string, alt: string, visual: VisualImagem | null | undefined,
  quadro: { largura: number; altura: number } | undefined, resolver?: OpcoesPintor["imagem"]): HTMLElement {
  const caixa = elemento(doc, "span")
  vestirImagem(caixa, imagem(doc, src, alt, resolver), visual, quadro)
  return caixa
}

function pintarLinha(doc: Document, posta: LinhaPosta, origem: Retangulo, resolver?: OpcoesPintor["imagem"]): HTMLElement {
  const { bloco, linha, altura, y } = posta
  const el = elemento(doc, "div", "tome-linha")
  const esquerda = linha.x - origem.x
  retangulo(el, { x: esquerda, y: y - origem.y, largura: linha.largura, altura })
  if (bloco.titulo && linha.k === 0) {
    el.setAttribute("role", "heading")
    el.setAttribute("aria-level", String(bloco.titulo.nivel))
    el.setAttribute("aria-label", bloco.texto)
  } else if (bloco.titulo || posta.repetida) el.setAttribute("aria-hidden", "true")
  for (const p of linha.pecas) {
    const t = bloco.trechos[p.trecho]
    const fonte = p.capitular ? bloco.capitular?.fonte ?? t.fonte : t.fonte
    const im = t.imagem
    const escala = im && t.largura ? p.largura / t.largura : 1
    const quadro = im?.quadro && { largura: im.quadro.largura * escala, altura: im.quadro.altura * escala }
    const span = im ? objeto(doc, im.src, im.alt, im.visual, quadro, resolver) : elemento(doc, "span")
    span.className += " tome-peca"
    span.style.position = "absolute"
    span.style.left = px(p.x - linha.x)
    span.style.top = px(t.deslocamento ?? 0)
    if (im) {
      span.style.width = px(p.largura)
      span.style.height = px(alturaDaImagem(bloco, p))
    } else {
      span.textContent = t.rotulo ?? p.texto.replace(/[\n\u00ad]/gu, "")
      if (p.hifen) span.classList.add("tome-com-hifen")
      span.style.font = fonte
      span.style.lineHeight = p.capitular ? "0.85" : px(altura)
      span.style.wordSpacing = px(linha.extra)
      if (t.marcas?.includes("destaque")) span.style.backgroundColor = "var(--highlight, #f3d37e)"
      const decoracoes = []
      if (t.marcas?.includes("sublinhado") || t.marcas?.includes("link") || t.marcas?.includes("link_cofre")) decoracoes.push("underline")
      if (t.marcas?.includes("tachado")) decoracoes.push("line-through")
      if (decoracoes.length) span.style.textDecoration = decoracoes.join(" ")
      if (t.cor) span.style.color = t.cor
    }
    el.append(span)
  }
  return el
}

function margem(doc: Document, trecho: FaixaPosta): HTMLElement {
  const el = elemento(doc, "div", "tome-faixa")
  el.textContent = trecho.texto
  Object.assign(el.style, {
    left: px(trecho.x), top: px(trecho.y), font: trecho.fonte,
    transform: `translate(${trecho.alinhamento === "centro" ? "-50%" : trecho.alinhamento === "direita" ? "-100%" : "0"}, -50%)`,
  })
  return el
}

const FOLHA = `
.runas-tome .tome-paginas { overflow: auto; max-inline-size: 100%; }
.runas-tome .tome-pagina { position: relative; box-sizing: content-box; color: var(--text, #30251e); background: var(--panel, #fffdf8); margin: 0 auto 16px; }
.runas-tome .tome-pagina > .tome-faixa { position: absolute; white-space: pre; }
.runas-tome .tome-peca { white-space: pre; }
.runas-tome .tome-com-hifen::after { content: "-"; }
.runas-tome .tome-imagem-ausente { display: grid; place-items: center; background: var(--panel-2, #f0e5cc); overflow: hidden; }
${CSS_OBJETOS}`

/** As cores das tabelas na página pronta (e no PDF). */
const TONS: TonsDaTabela = {
  linha: "var(--line, #bea56f)", faixa: "var(--panel-2, #f0e5cc)", destaque: "color-mix(in srgb, currentColor 12%, transparent)",
}

/** As bordas lado a lado e o fundo da célula, como a aparência mandou. `tracejada`: o cabeçalho repetido no editor. */
export function vestirCelula(el: HTMLElement, a: AparenciaCelula, tracejada = false) {
  const linha = (c: string | null) => c ? `0.5px ${tracejada ? "dashed" : "solid"} ${c}` : "none"
  el.style.borderTop = linha(a.cima)
  el.style.borderBottom = linha(a.baixo)
  el.style.borderLeft = linha(a.esquerda)
  el.style.borderRight = linha(a.direita)
  el.style.backgroundColor = a.fundo ?? ""
}

export function pintar(raiz: HTMLElement, composicao: Composicao, opcoes: OpcoesPintor = {}): void {
  const doc = raiz.ownerDocument
  raiz.classList.add("runas-tome")
  const folhas = elemento(doc, "div", "tome-paginas")
  const css = doc.createElement("style")
  css.textContent = FOLHA
  const origem: Retangulo = { x: 0, y: 0, altura: 0, largura: 0 }
  for (const pagina of composicao.paginas) {
    const folha = elemento(doc, "section", "tome-pagina")
    if (pagina.modelo.corPapel) folha.style.backgroundColor = pagina.modelo.corPapel
    if (pagina.modelo.corTexto) folha.style.color = pagina.modelo.corTexto
    folha.setAttribute("aria-label", pagina.vazia ? `Página ${pagina.numero} em branco` : `Página ${pagina.rotulo}`)
    folha.style.width = px(pagina.modelo.largura)
    folha.style.height = px(pagina.modelo.altura)
    folha.append(...pagina.cabecalho.map(f => margem(doc, f)))
    for (const banda of pagina.bandas) {
      for (const [i, coluna] of banda.colunas.entries()) {
        if (i > 0 && banda.fio) {
          const anterior = banda.colunas[i - 1]
          const fio = elemento(doc, "div")
          const x = (anterior.x + anterior.largura + coluna.x) / 2
          retangulo(fio, { x, y: coluna.y, largura: 1, altura: coluna.altura })
          fio.style.backgroundColor = banda.fio
          folha.append(fio)
        }
        for (const m of coluna.molduras) {
          const forma = elemento(doc, "div")
          retangulo(forma, m)
          forma.style.boxSizing = "border-box"
          if (m.moldura.fundo) forma.style.backgroundColor = m.moldura.fundo
          if (m.moldura.borda) forma.style.border = `1px solid ${m.moldura.borda}`
          if (m.moldura.bordaEsquerda) forma.style.borderLeft = `1px solid ${m.moldura.bordaEsquerda}`
          folha.append(forma)
        }
        // Atrás do texto, depois das molduras; na frente, depois de tudo. A camada ordena os do mesmo lado.
        const pintarImagem = (i: ImagemPosta) => {
          const el = objeto(doc, i.bloco.src, i.bloco.alt, i.bloco.visual, i.quadro, opcoes.imagem)
          retangulo(el, i)
          return el
        }
        const porCamada = (a: { bloco: { camada?: number } }, b: { bloco: { camada?: number } }) => (a.bloco.camada ?? 0) - (b.bloco.camada ?? 0)
        const frente = coluna.imagens.filter(i => i.bloco.volta === "frente").sort(porCamada)
        for (const i of coluna.imagens.filter(i => i.bloco.volta !== "frente").sort(porCamada)) folha.append(pintarImagem(i))
        for (const q of [...coluna.quadros].sort(porCamada)) {
          const fundo = desenharQuadro(doc, q)
          if (fundo) folha.append(fundo)
        }
        for (const r of coluna.reguas) {
          const el = elemento(doc, "div")
          el.setAttribute("role", "separator")
          retangulo(el, r)
          el.style.backgroundColor = r.bloco.cor ?? "var(--line, #bea56f)"
          folha.append(el)
        }
        for (const m of coluna.marcadores) {
          const el = elemento(doc, "span", "tome-faixa")
          el.textContent = m.texto
          Object.assign(el.style, { left: px(m.x - 4), top: px(m.y), font: m.fonte, lineHeight: px(m.altura), transform: "translateX(-100%)" })
          folha.append(el)
        }
        const corpo: { y: number; el: HTMLElement }[] = [...coluna.linhas, ...coluna.quadros.flatMap(q => q.linhas)]
          .map(l => ({ y: l.y, el: pintarLinha(doc, l, origem, opcoes.imagem) }))
        const tabelas = new Map<object, { x: number; y: number; el: HTMLElement }>()
        for (const t of coluna.tabela) {
          let tabela = tabelas.get(t.bloco.chave)
          if (!tabela) {
            const el = elemento(doc, "div")
            el.setAttribute("role", "table")
            Object.assign(el.style, { position: "absolute", left: px(t.x), top: px(t.y), width: px(t.largura) })
            tabela = { x: t.x, y: t.y, el }
            tabelas.set(t.bloco.chave, tabela)
            corpo.push({ y: t.y, el })
          }
          const faixa = elemento(doc, "div")
          retangulo(faixa, { ...t, x: t.x - tabela.x, y: t.y - tabela.y })
          faixa.setAttribute("role", "row")
          if (t.repetida) faixa.setAttribute("aria-hidden", "true")
          for (const c of t.celulas) {
            const celula = elemento(doc, "div")
            retangulo(celula, { ...c, x: c.x - t.x, y: c.y - t.y })
            celula.setAttribute("role", c.celula.cabecalho ? "columnheader" : "cell")
            celula.style.boxSizing = "border-box"
            vestirCelula(celula, aparenciaDaCelula(t, c, TONS))
            celula.append(...c.linhas.map(l => pintarLinha(doc, l, c, opcoes.imagem)))
            faixa.append(celula)
          }
          tabela.el.append(faixa)
        }
        corpo.sort((a, b) => a.y - b.y).forEach(l => folha.append(l.el))
        if (coluna.fioNotas) {
          const fio = elemento(doc, "div")
          retangulo(fio, coluna.fioNotas)
          fio.style.backgroundColor = coluna.fioNotas.cor ?? "var(--line, #bea56f)"
          folha.append(fio)
        }
        for (const nota of coluna.notas) {
          const el = elemento(doc, "aside")
          el.setAttribute("aria-label", `Nota ${nota.nota.rotulo}`)
          retangulo(el, nota)
          el.append(...nota.linhas.map(l => pintarLinha(doc, l, nota, opcoes.imagem)))
          folha.append(el)
        }
        for (const i of frente) folha.append(pintarImagem(i))
      }
    }
    folha.append(...pagina.rodape.map(f => margem(doc, f)))
    folhas.append(folha)
  }
  raiz.replaceChildren(css, folhas)
}
