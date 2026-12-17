/**
 * A pintura dos objetos da página que o editor e a página pronta (o PDF) desenham igual: a imagem com recorte, giro,
 * espelho, borda, sombra, ajustes de cor e máscara, e o fundo das caixas de texto e dos balões.
 */
import { caminhoDoQuadro } from "../nucleo/formas"
import { filtroCss, type VisualImagem } from "../nucleo/imagens"
import { mm } from "./medir"
import type { QuadroPosto } from "./resultado"

const px = (n: number): string => `${Math.round(n * 1000) / 1000}px`
const PT = 96 / 72

/**
 * As regras que a estrutura de `vestirImagem` pede. `--tq-l` e `--tq-a`: o quadro da imagem dentro da caixa (a caixa é
 * maior quando a imagem está girada).
 */
export const CSS_OBJETOS = `
.runas-tome .tome-objeto { overflow: visible; }
.runas-tome .tome-objeto[data-tome-sombra] { filter: drop-shadow(1.5px 2.5px 3px rgb(0 0 0 / .38)); }
.runas-tome .tome-moldura {
  position: absolute; box-sizing: border-box; overflow: hidden;
  left: calc((100% - var(--tq-l, 100%)) / 2); top: calc((100% - var(--tq-a, 100%)) / 2);
  width: var(--tq-l, 100%); height: var(--tq-a, 100%);
}
.runas-tome .tome-espelho { position: absolute; inset: 0; }
.runas-tome .tome-espelho > * { position: absolute; left: 0; top: 0; width: 100%; height: 100%; max-width: none; margin: 0; box-sizing: border-box; }
.runas-tome .tome-espelho > img { display: block; object-fit: contain; }
.runas-tome svg.tome-quadro { position: absolute; overflow: visible; pointer-events: none; }
`

/**
 * Monta em `caixa` (o retângulo que o objeto ocupa na página) a moldura com `conteudo` dentro (a `<img>` ou o aviso de
 * imagem ausente). `quadro`: o tamanho da imagem antes do giro, quando a página o sabe; sem ele, valem `--tq-l` e
 * `--tq-a` (o editor os põe na decoração).
 */
export function vestirImagem(caixa: HTMLElement, conteudo: HTMLElement, visual: VisualImagem | null | undefined,
  quadro?: { largura: number; altura: number }): void {
  const doc = caixa.ownerDocument
  caixa.classList.add("tome-objeto")
  if (quadro) {
    caixa.style.setProperty("--tq-l", px(quadro.largura))
    caixa.style.setProperty("--tq-a", px(quadro.altura))
  }
  const moldura = doc.createElement("span"), espelho = doc.createElement("span")
  moldura.className = "tome-moldura"
  espelho.className = "tome-espelho"
  caixa.toggleAttribute("data-tome-sombra", !!visual?.sombra)
  if (visual) {
    if (visual.giro) moldura.style.transform = `rotate(${visual.giro}deg)`
    const filtro = filtroCss(visual.filtro)
    if (filtro) moldura.style.filter = filtro
    if (visual.filtro && visual.filtro.opacidade !== 100) moldura.style.opacity = String(visual.filtro.opacidade / 100)
    // A borda segue o canto arredondado e a elipse; nas máscaras de polígono ela é cortada com a imagem.
    if (visual.mascara === "elipse") moldura.style.borderRadius = "50%"
    else if (visual.mascara === "arredondado") moldura.style.borderRadius = "12%"
    else if (visual.mascara === "losango") moldura.style.clipPath = "polygon(50% 0, 100% 50%, 50% 100%, 0 50%)"
    else if (visual.mascara === "hexagono") moldura.style.clipPath = "polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%)"
    if (visual.borda) {
      const largura = visual.borda.largura * PT
      moldura.style.outline = `${px(largura)} solid ${visual.borda.cor}`
      moldura.style.outlineOffset = px(-largura)
    }
    if (visual.espelharH || visual.espelharV) espelho.style.transform = `scale(${visual.espelharH ? -1 : 1}, ${visual.espelharV ? -1 : 1})`
    const r = visual.recorte
    if (r) {
      // O recorte é do arquivo original: a imagem inteira fica maior que o quadro, deslocada, e a moldura corta o resto.
      const l = 1 - r.esquerda - r.direita, a = 1 - r.cima - r.baixo
      Object.assign(conteudo.style, {
        left: `${-r.esquerda / l * 100}%`, top: `${-r.cima / a * 100}%`, width: `${100 / l}%`, height: `${100 / a}%`, objectFit: "fill",
      })
    }
  }
  espelho.append(conteudo)
  moldura.append(espelho)
  caixa.replaceChildren(moldura)
}

/** Remove o que `vestirImagem` pôs na caixa, para vestir outra vez (o editor reaproveita o elemento). */
export function despirImagem(caixa: HTMLElement): void {
  caixa.removeAttribute("data-tome-sombra")
  caixa.style.removeProperty("--tq-l")
  caixa.style.removeProperty("--tq-a")
}

/**
 * O fundo e o contorno de uma caixa de texto ou balão, em SVG, posto no retângulo dela (a ponta do balão sai para fora).
 * Null quando a caixa não tem forma, nem fundo nem contorno.
 */
export function desenharQuadro(doc: Document, q: QuadroPosto, classe = "tome-quadro"): SVGSVGElement | null {
  const b = q.bloco
  if (b.forma === "nenhuma" || !b.fundo && !b.contorno) return null
  const NS = "http://www.w3.org/2000/svg"
  const svg = doc.createElementNS(NS, "svg")
  svg.setAttribute("class", classe)
  svg.setAttribute("aria-hidden", "true")
  svg.setAttribute("width", String(q.largura))
  svg.setAttribute("height", String(q.altura))
  svg.setAttribute("viewBox", `0 0 ${q.largura} ${q.altura}`)
  Object.assign(svg.style, { left: px(q.x), top: px(q.y), width: px(q.largura), height: px(q.altura) })
  const caminho = doc.createElementNS(NS, "path")
  caminho.setAttribute("d", caminhoDoQuadro(b, q.largura, q.altura, PONTA))
  caminho.setAttribute("fill", b.fundo ?? "none")
  if (b.contorno && b.espessura > 0) {
    caminho.setAttribute("stroke", b.contorno)
    caminho.setAttribute("stroke-width", String(b.espessura))
    caminho.setAttribute("stroke-linejoin", "round")
  } else caminho.setAttribute("stroke", "none")
  svg.append(caminho)
  return svg
}

/** O comprimento da ponta do balão, em px (5 mm, o espaço que o paginador deixa para ela). */
const PONTA = mm(5)

/** As chaves do desenho do quadro, para o papel do editor saber quando redesenhar. */
export const detalhesDoQuadro = (q: QuadroPosto): unknown[] =>
  [q.x, q.y, q.largura, q.altura, q.bloco.forma, q.bloco.fundo, q.bloco.contorno, q.bloco.espessura, q.bloco.cauda]
