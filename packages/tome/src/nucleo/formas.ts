/**
 * Formas e caixas de texto.
 *
 * Uma **forma** (retângulo, seta, estrela, separador…) é uma imagem SVG embutida no próprio `.md`
 * (`![Retângulo|160x100](data:image/svg+xml,…)`), escolha do dono em 16/12/2026: o Obsidian e a prévia do Codex mostram a
 * forma sem o Tome. O auxiliar guarda o desenho (`forma` no átomo `imagem`: tipo, cores e contorno), e o Tome refaz o
 * SVG quando a forma muda de tamanho ou de cor.
 *
 * Uma **caixa de texto** (ou balão) é um callout `> [!quadro]` com o texto dentro: o Obsidian mostra o texto numa caixa.
 * O auxiliar guarda o desenho e o lugar dela (`quadro` no nó `caixa`): largura, forma, cores, volta do texto e posição.
 *
 * TypeScript puro, sem DOM.
 */
import { corValida, lerLivre, lerVolta, type Livre, type Volta } from "./imagens"

export type TipoForma =
  | "retangulo" | "arredondado" | "elipse" | "triangulo" | "losango" | "pentagono" | "hexagono" | "estrela" | "coracao" | "cruz"
  | "seta-direita" | "seta-esquerda" | "seta-cima" | "seta-baixo" | "seta-dupla" | "chevron"
  | "linha" | "linha-seta"
  | "balao-fala" | "balao-pensamento" | "faixa"
  | "sep-simples" | "sep-duplo" | "sep-pontilhado" | "sep-ornamento" | "sep-estrelas" | "sep-esmaecido"

export type GrupoForma = "basicas" | "setas" | "linhas" | "baloes" | "separadores"
export type InfoForma = { tipo: TipoForma; nome: string; grupo: GrupoForma; largura: number; altura: number }

/** As formas, na ordem do menu. `largura` e `altura`: o tamanho ao inserir, em px (o separador ocupa a coluna). */
export const FORMAS: readonly InfoForma[] = [
  { tipo: "retangulo", nome: "Retângulo", grupo: "basicas", largura: 160, altura: 100 },
  { tipo: "arredondado", nome: "Retângulo arredondado", grupo: "basicas", largura: 160, altura: 100 },
  { tipo: "elipse", nome: "Elipse", grupo: "basicas", largura: 140, altura: 100 },
  { tipo: "triangulo", nome: "Triângulo", grupo: "basicas", largura: 120, altura: 104 },
  { tipo: "losango", nome: "Losango", grupo: "basicas", largura: 120, altura: 120 },
  { tipo: "pentagono", nome: "Pentágono", grupo: "basicas", largura: 120, altura: 115 },
  { tipo: "hexagono", nome: "Hexágono", grupo: "basicas", largura: 130, altura: 112 },
  { tipo: "estrela", nome: "Estrela", grupo: "basicas", largura: 120, altura: 115 },
  { tipo: "coracao", nome: "Coração", grupo: "basicas", largura: 120, altura: 110 },
  { tipo: "cruz", nome: "Cruz", grupo: "basicas", largura: 110, altura: 110 },
  { tipo: "seta-direita", nome: "Seta para a direita", grupo: "setas", largura: 150, altura: 80 },
  { tipo: "seta-esquerda", nome: "Seta para a esquerda", grupo: "setas", largura: 150, altura: 80 },
  { tipo: "seta-cima", nome: "Seta para cima", grupo: "setas", largura: 80, altura: 150 },
  { tipo: "seta-baixo", nome: "Seta para baixo", grupo: "setas", largura: 80, altura: 150 },
  { tipo: "seta-dupla", nome: "Seta dupla", grupo: "setas", largura: 170, altura: 80 },
  { tipo: "chevron", nome: "Divisa", grupo: "setas", largura: 130, altura: 90 },
  { tipo: "linha", nome: "Linha", grupo: "linhas", largura: 180, altura: 12 },
  { tipo: "linha-seta", nome: "Linha com seta", grupo: "linhas", largura: 180, altura: 18 },
  { tipo: "balao-fala", nome: "Balão de fala", grupo: "baloes", largura: 170, altura: 120 },
  { tipo: "balao-pensamento", nome: "Balão de pensamento", grupo: "baloes", largura: 170, altura: 130 },
  { tipo: "faixa", nome: "Faixa", grupo: "baloes", largura: 220, altura: 70 },
  { tipo: "sep-simples", nome: "Fio simples", grupo: "separadores", largura: 400, altura: 14 },
  { tipo: "sep-duplo", nome: "Fio duplo", grupo: "separadores", largura: 400, altura: 14 },
  { tipo: "sep-pontilhado", nome: "Pontilhado", grupo: "separadores", largura: 400, altura: 14 },
  { tipo: "sep-ornamento", nome: "Fio com losango", grupo: "separadores", largura: 400, altura: 20 },
  { tipo: "sep-estrelas", nome: "Três estrelas", grupo: "separadores", largura: 400, altura: 22 },
  { tipo: "sep-esmaecido", nome: "Fio esmaecido", grupo: "separadores", largura: 400, altura: 14 },
]
const TIPOS = new Map(FORMAS.map(f => [f.tipo, f]))
export const infoForma = (tipo: TipoForma): InfoForma => TIPOS.get(tipo)!

/** `espessura`: o contorno, em pt. Sem cor, sem preenchimento (ou sem contorno). */
export type Forma = { tipo: TipoForma; preenchimento: string | null; contorno: string | null; espessura: number }

const objeto = (v: unknown): Record<string, unknown> | undefined =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : undefined
const numero = (v: unknown): number | undefined => typeof v === "number" && Number.isFinite(v) ? v : undefined
const limitar = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

/** As cores de uma forma nova: o dourado das fichas do Codex, que aparece nos dois temas do papel. */
export const COR_FORMA = { preenchimento: "#e8d5a6", contorno: "#7a5c1e" }

export function formaPadrao(tipo: TipoForma): Forma {
  const grupo = infoForma(tipo).grupo
  const fio = grupo === "linhas" || grupo === "separadores"
  return { tipo, preenchimento: fio ? null : COR_FORMA.preenchimento, contorno: COR_FORMA.contorno, espessura: fio ? 1.5 : 1 }
}

export function lerForma(v: unknown): Forma | null {
  const a = objeto(v)
  if (!a || typeof a.tipo !== "string" || !TIPOS.has(a.tipo as TipoForma)) return null
  const espessura = numero(a.espessura)
  return {
    tipo: a.tipo as TipoForma, preenchimento: corValida(a.preenchimento) ?? null, contorno: corValida(a.contorno) ?? null,
    espessura: espessura === undefined ? 1 : Math.round(limitar(espessura, 0, 12) * 4) / 4,
  }
}

// ---------- desenho ----------

const pt = (n: number) => n * 96 / 72
const r1 = (n: number) => Math.round(n * 10) / 10
type Caixa = { x: number; y: number; l: number; a: number }
/** Pontos em frações da caixa. */
const poligono = (c: Caixa, pontos: readonly (readonly [number, number])[]) =>
  "M" + pontos.map(([x, y]) => `${r1(c.x + x * c.l)},${r1(c.y + y * c.a)}`).join("L") + "Z"

/** Os pontos de um polígono regular (ou estrela) normalizados para ocupar a caixa toda. */
function regular(lados: number, interno?: number): [number, number][] {
  const n = interno ? lados * 2 : lados
  const brutos: [number, number][] = Array.from({ length: n }, (_, i) => {
    const raio = interno && i % 2 ? interno : 1, ang = -Math.PI / 2 + i * 2 * Math.PI / n
    return [Math.cos(ang) * raio, Math.sin(ang) * raio]
  })
  const xs = brutos.map(p => p[0]), ys = brutos.map(p => p[1])
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0
  return brutos.map(([x, y]) => [(x - x0) / w, (y - y0) / h])
}

/** O caminho do retângulo de cantos redondos. */
function arredondado(c: Caixa, raio: number): string {
  const r = Math.min(raio, c.l / 2, c.a / 2)
  const { x, y, l, a } = c
  return `M${r1(x + r)},${r1(y)}H${r1(x + l - r)}A${r1(r)},${r1(r)} 0 0 1 ${r1(x + l)},${r1(y + r)}V${r1(y + a - r)}` +
    `A${r1(r)},${r1(r)} 0 0 1 ${r1(x + l - r)},${r1(y + a)}H${r1(x + r)}A${r1(r)},${r1(r)} 0 0 1 ${r1(x)},${r1(y + a - r)}` +
    `V${r1(y + r)}A${r1(r)},${r1(r)} 0 0 1 ${r1(x + r)},${r1(y)}Z`
}
const elipse = (cx: number, cy: number, rx: number, ry: number) =>
  `M${r1(cx - rx)},${r1(cy)}A${r1(rx)},${r1(ry)} 0 1 0 ${r1(cx + rx)},${r1(cy)}A${r1(rx)},${r1(ry)} 0 1 0 ${r1(cx - rx)},${r1(cy)}Z`

/** As peças SVG de uma forma de `largura` × `altura` px. */
function pecas(f: Forma, largura: number, altura: number): string {
  const sw = f.contorno ? pt(f.espessura) : 0
  const c: Caixa = { x: sw / 2, y: sw / 2, l: Math.max(1, largura - sw), a: Math.max(1, altura - sw) }
  const fill = f.preenchimento ?? "none", stroke = f.contorno ?? "none"
  const tinta = (d: string) => `<path d='${d}' fill='${fill}' stroke='${stroke}' stroke-width='${r1(sw)}' stroke-linejoin='round'/>`
  const fio = (d: string, extra = "", largura = Math.max(sw, 1)) =>
    `<path d='${d}' fill='none' stroke='${stroke}' stroke-width='${r1(largura)}' stroke-linecap='round'${extra}/>`
  const meio = altura / 2
  switch (f.tipo) {
    case "retangulo": return tinta(poligono(c, [[0, 0], [1, 0], [1, 1], [0, 1]]))
    case "arredondado": return tinta(arredondado(c, Math.min(c.l, c.a) * 0.18))
    case "elipse": return tinta(elipse(c.x + c.l / 2, c.y + c.a / 2, c.l / 2, c.a / 2))
    case "triangulo": return tinta(poligono(c, [[0.5, 0], [1, 1], [0, 1]]))
    case "losango": return tinta(poligono(c, [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]))
    case "pentagono": return tinta(poligono(c, regular(5)))
    case "hexagono": return tinta(poligono(c, [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]]))
    case "estrela": return tinta(poligono(c, regular(5, 0.42)))
    case "coracao": {
      const p = (x: number, y: number) => `${r1(c.x + x * c.l)},${r1(c.y + y * c.a)}`
      return tinta(`M${p(0.5, 0.28)}C${p(0.5, 0.06)} ${p(0.02, -0.02)} ${p(0.02, 0.33)}C${p(0.02, 0.58)} ${p(0.36, 0.78)} ${p(0.5, 1)}` +
        `C${p(0.64, 0.78)} ${p(0.98, 0.58)} ${p(0.98, 0.33)}C${p(0.98, -0.02)} ${p(0.5, 0.06)} ${p(0.5, 0.28)}Z`)
    }
    case "cruz": return tinta(poligono(c, [[1 / 3, 0], [2 / 3, 0], [2 / 3, 1 / 3], [1, 1 / 3], [1, 2 / 3], [2 / 3, 2 / 3], [2 / 3, 1], [1 / 3, 1], [1 / 3, 2 / 3], [0, 2 / 3], [0, 1 / 3], [1 / 3, 1 / 3]]))
    case "seta-direita": return tinta(poligono(c, [[0, 0.3], [0.6, 0.3], [0.6, 0], [1, 0.5], [0.6, 1], [0.6, 0.7], [0, 0.7]]))
    case "seta-esquerda": return tinta(poligono(c, [[1, 0.3], [0.4, 0.3], [0.4, 0], [0, 0.5], [0.4, 1], [0.4, 0.7], [1, 0.7]]))
    case "seta-cima": return tinta(poligono(c, [[0.3, 1], [0.3, 0.4], [0, 0.4], [0.5, 0], [1, 0.4], [0.7, 0.4], [0.7, 1]]))
    case "seta-baixo": return tinta(poligono(c, [[0.3, 0], [0.3, 0.6], [0, 0.6], [0.5, 1], [1, 0.6], [0.7, 0.6], [0.7, 0]]))
    case "seta-dupla": return tinta(poligono(c, [[0, 0.5], [0.25, 0], [0.25, 0.3], [0.75, 0.3], [0.75, 0], [1, 0.5], [0.75, 1], [0.75, 0.7], [0.25, 0.7], [0.25, 1]]))
    case "chevron": return tinta(poligono(c, [[0, 0], [0.7, 0], [1, 0.5], [0.7, 1], [0, 1], [0.3, 0.5]]))
    case "linha": return fio(`M${r1(c.x)},${r1(meio)}H${r1(c.x + c.l)}`)
    case "linha-seta": {
      const ponta = Math.min(altura, 18), x1 = c.x + c.l
      return fio(`M${r1(c.x)},${r1(meio)}H${r1(x1 - ponta * 0.6)}`) +
        `<path d='M${r1(x1 - ponta)},${r1(meio - ponta / 2)}L${r1(x1)},${r1(meio)}L${r1(x1 - ponta)},${r1(meio + ponta / 2)}Z' fill='${stroke}'/>`
    }
    case "balao-fala": {
      const corpo: Caixa = { ...c, a: c.a * 0.8 }
      const r = Math.min(corpo.l, corpo.a) * 0.2
      const { x, y, l, a } = corpo
      const p = (px: number, py: number) => `${r1(px)},${r1(py)}`
      return tinta(`M${p(x + r, y)}H${r1(x + l - r)}A${r1(r)},${r1(r)} 0 0 1 ${p(x + l, y + r)}V${r1(y + a - r)}` +
        `A${r1(r)},${r1(r)} 0 0 1 ${p(x + l - r, y + a)}H${r1(x + l * 0.36)}L${p(x + l * 0.12, c.y + c.a)}L${p(x + l * 0.22, y + a)}` +
        `H${r1(x + r)}A${r1(r)},${r1(r)} 0 0 1 ${p(x, y + a - r)}V${r1(y + r)}A${r1(r)},${r1(r)} 0 0 1 ${p(x + r, y)}Z`)
    }
    case "balao-pensamento": {
      const a = c.a * 0.74
      return tinta(elipse(c.x + c.l / 2, c.y + a / 2, c.l / 2, a / 2)) +
        tinta(elipse(c.x + c.l * 0.22, c.y + c.a * 0.84, c.l * 0.07, c.a * 0.06)) +
        tinta(elipse(c.x + c.l * 0.1, c.y + c.a * 0.95, c.l * 0.04, c.a * 0.04))
    }
    case "faixa": return tinta(poligono(c, [[0, 0], [1, 0], [0.9, 0.5], [1, 1], [0, 1], [0.1, 0.5]]))
    case "sep-simples": return fio(`M${r1(c.x)},${r1(meio)}H${r1(c.x + c.l)}`)
    case "sep-duplo": {
      const d = Math.max(3, Math.max(sw, 1) * 2.5)
      return fio(`M${r1(c.x)},${r1(meio - d / 2)}H${r1(c.x + c.l)}M${r1(c.x)},${r1(meio + d / 2)}H${r1(c.x + c.l)}`)
    }
    case "sep-pontilhado": {
      const w = Math.max(sw, 1)
      return fio(`M${r1(c.x + w)},${r1(meio)}H${r1(c.x + c.l - w)}`, ` stroke-dasharray='0 ${r1(w * 4)}'`, w * 2)
    }
    case "sep-ornamento": {
      const h = Math.min(altura * 0.4, 9), cx = largura / 2
      return fio(`M${r1(c.x)},${r1(meio)}H${r1(cx - h * 2.2)}M${r1(cx + h * 2.2)},${r1(meio)}H${r1(c.x + c.l)}`) +
        `<path d='M${r1(cx)},${r1(meio - h)}L${r1(cx + h * 1.4)},${r1(meio)}L${r1(cx)},${r1(meio + h)}L${r1(cx - h * 1.4)},${r1(meio)}Z' fill='${stroke}'/>`
    }
    case "sep-estrelas": {
      const tam = Math.min(altura * 0.8, 16), passo = tam * 1.8, cx = largura / 2
      return [-1, 0, 1].map(k => `<path d='${poligono({ x: cx + k * passo - tam / 2, y: meio - tam / 2, l: tam, a: tam * 0.95 }, regular(5, 0.42))}' fill='${stroke}'/>`).join("")
    }
    case "sep-esmaecido": {
      const w = Math.max(sw, 1)
      return `<defs><linearGradient id='g'><stop offset='0' stop-color='${stroke}' stop-opacity='0'/><stop offset='.5' stop-color='${stroke}'/>` +
        `<stop offset='1' stop-color='${stroke}' stop-opacity='0'/></linearGradient></defs><rect x='0' y='${r1(meio - w / 2)}' width='${r1(largura)}' height='${r1(w)}' fill='url(#g)'/>`
    }
  }
}

/** O SVG de uma forma, no tamanho dela (px). */
export function svgDaForma(f: Forma, largura: number, altura: number): string {
  const l = Math.max(1, Math.round(largura)), a = Math.max(1, Math.round(altura))
  return `<svg xmlns='http://www.w3.org/2000/svg' width='${l}' height='${a}' viewBox='0 0 ${l} ${a}'>${pecas(f, l, a)}</svg>`
}

/** Um SVG como endereço `data:` que cabe no destino de uma imagem do Markdown (sem espaço, parênteses nem `<>`). */
export function srcDeSvg(svg: string): string {
  return "data:image/svg+xml," + svg.replace(/[%#<>"() \n\t]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0"))
}

export const srcDaForma = (f: Forma, largura: number, altura: number) => srcDeSvg(svgDaForma(f, largura, altura))

// ---------- caixas de texto ----------

export type FormaQuadro = "retangulo" | "arredondado" | "balao" | "pensamento" | "nenhuma"
export const FORMAS_QUADRO: readonly { valor: FormaQuadro; nome: string }[] = [
  { valor: "retangulo", nome: "Retângulo" }, { valor: "arredondado", nome: "Cantos redondos" },
  { valor: "balao", nome: "Balão de fala" }, { valor: "pensamento", nome: "Balão de pensamento" }, { valor: "nenhuma", nome: "Sem forma" },
]
/** Para onde aponta a ponta do balão. */
export type Cauda = "baixo-esquerda" | "baixo-direita" | "cima-esquerda" | "cima-direita"
export const CAUDAS: readonly Cauda[] = ["baixo-esquerda", "baixo-direita", "cima-esquerda", "cima-direita"]

/**
 * O desenho e o lugar de uma caixa de texto. Medidas em mm (a espessura do contorno em pt). `posicao`: o lado em que
 * a caixa fica na coluna, quando ela não tem posição livre na página.
 */
export type Quadro = {
  largura: number
  altura: number | null
  forma: FormaQuadro
  fundo: string | null
  contorno: string | null
  espessura: number
  margem: number
  cauda: Cauda
  posicao: "esquerda" | "centro" | "direita"
  volta: Volta | null
  livre: Livre | null
  camada: number
}

export const QUADRO_PADRAO: Quadro = {
  largura: 60, altura: null, forma: "retangulo", fundo: "#fffdf8", contorno: "#7a5c1e", espessura: 1, margem: 3,
  cauda: "baixo-esquerda", posicao: "direita", volta: null, livre: null, camada: 0,
}

/** O tipo do callout que é caixa de texto. */
export const TIPO_QUADRO = "quadro"

export function lerQuadro(v: unknown): Quadro {
  const a = objeto(v) ?? {}
  const largura = numero(a.largura), altura = numero(a.altura), espessura = numero(a.espessura), margem = numero(a.margem)
  return {
    largura: largura === undefined ? QUADRO_PADRAO.largura : Math.round(limitar(largura, 10, 400) * 10) / 10,
    altura: altura === undefined || altura <= 0 ? null : Math.round(limitar(altura, 5, 500) * 10) / 10,
    forma: FORMAS_QUADRO.some(f => f.valor === a.forma) ? a.forma as FormaQuadro : QUADRO_PADRAO.forma,
    fundo: a.fundo === null ? null : corValida(a.fundo) ?? QUADRO_PADRAO.fundo,
    contorno: a.contorno === null ? null : corValida(a.contorno) ?? QUADRO_PADRAO.contorno,
    espessura: espessura === undefined ? QUADRO_PADRAO.espessura : Math.round(limitar(espessura, 0, 12) * 4) / 4,
    margem: margem === undefined ? QUADRO_PADRAO.margem : Math.round(limitar(margem, 0, 30) * 10) / 10,
    cauda: (CAUDAS as readonly unknown[]).includes(a.cauda) ? a.cauda as Cauda : QUADRO_PADRAO.cauda,
    posicao: a.posicao === "esquerda" || a.posicao === "centro" ? a.posicao : "direita",
    volta: lerVolta(a.volta), livre: lerLivre(a.livre), camada: Math.round(limitar(numero(a.camada) ?? 0, -99, 99)),
  }
}

/**
 * O contorno de uma caixa de texto de `largura` × `altura` px, com a ponta do balão para fora da caixa (`ponta` px).
 * Coordenadas a partir do canto da caixa; a ponta sai do retângulo.
 */
export function caminhoDoQuadro(q: Pick<Quadro, "forma" | "cauda">, largura: number, altura: number, ponta = 18): string {
  const c: Caixa = { x: 0, y: 0, l: largura, a: altura }
  switch (q.forma) {
    case "nenhuma": return ""
    case "retangulo": return poligono(c, [[0, 0], [1, 0], [1, 1], [0, 1]])
    case "arredondado": return arredondado(c, Math.min(12, largura / 4, altura / 4))
    case "pensamento": {
      const baixo = q.cauda.startsWith("baixo"), esquerda = q.cauda.endsWith("esquerda")
      const x = esquerda ? largura * 0.2 : largura * 0.8, y = baixo ? altura + ponta * 0.45 : -ponta * 0.45
      const x2 = esquerda ? largura * 0.12 : largura * 0.88, y2 = baixo ? altura + ponta : -ponta
      return elipse(largura / 2, altura / 2, largura / 2 * 1.08, altura / 2 * 1.12) + elipse(x, y, ponta * 0.35, ponta * 0.28) + elipse(x2, y2, ponta * 0.2, ponta * 0.16)
    }
    case "balao": {
      const r = Math.min(14, largura / 4, altura / 4)
      const esquerda = q.cauda.endsWith("esquerda"), baixo = q.cauda.startsWith("baixo")
      const base = esquerda ? largura * 0.18 : largura * 0.82, w = Math.min(largura * 0.16, 28)
      const pontaX = esquerda ? base - w * 0.8 : base + w * 0.8
      const de = esquerda ? base : base - w, ate = esquerda ? base + w : base
      const p = (x: number, y: number) => `${r1(x)},${r1(y)}`
      const arco = (x: number, y: number) => `A${r1(r)},${r1(r)} 0 0 1 ${p(x, y)}`
      const topo = baixo ? `H${r1(largura - r)}` : `H${r1(de)}L${p(pontaX, -ponta)}L${p(ate, 0)}H${r1(largura - r)}`
      const fundo = baixo ? `H${r1(ate)}L${p(pontaX, altura + ponta)}L${p(de, altura)}H${r1(r)}` : `H${r1(r)}`
      return `M${p(r, 0)}${topo}${arco(largura, r)}V${r1(altura - r)}${arco(largura - r, altura)}${fundo}${arco(0, altura - r)}V${r1(r)}${arco(r, 0)}Z`
    }
  }
}
