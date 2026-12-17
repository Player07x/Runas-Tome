/**
 * A aparência e o lugar de uma imagem (ou forma) na página, como no Word: a volta do texto, a posição livre na página,
 * o recorte, o giro, o espelho, a borda, a sombra, os ajustes de cor e a camada. Tudo isso mora no auxiliar, nos
 * atributos do átomo `imagem`; o `.md` guarda só o arquivo, o texto alternativo, a posição e o tamanho (ADR 0012 do
 * Codex). Cada leitor aqui aceita qualquer valor e devolve um valor válido: um auxiliar estranho não quebra a página.
 *
 * TypeScript puro, sem DOM: o motor de páginas, o editor e o Codex leem pelas mesmas regras.
 */

/**
 * Como o texto contorna a imagem. `linha`: a imagem fica no fluxo (no meio da linha, ou sozinha no parágrafo);
 * `quadrado`: o texto corre do lado; `acima-abaixo`: o texto para em cima e continua embaixo; `atras` e `frente`: o
 * texto passa por cima ou por baixo, sem desviar.
 */
export type Volta = "linha" | "quadrado" | "acima-abaixo" | "atras" | "frente"
export const VOLTAS: readonly Volta[] = ["linha", "quadrado", "acima-abaixo", "atras", "frente"]

/** O quanto se corta de cada lado, em fração da imagem original (0 a 0,9; a soma de lados opostos fica abaixo de 0,95). */
export type Recorte = { cima: number; baixo: number; esquerda: number; direita: number }
/** Ajustes de cor, em %: 100 é o original (cinza e sépia: 0 é o original). */
export type Filtro = { brilho: number; contraste: number; saturacao: number; cinza: number; sepia: number; opacidade: number }
/** `largura` em pt. */
export type Borda = { cor: string; largura: number }
/** Recorte numa forma. */
export type Mascara = "elipse" | "arredondado" | "losango" | "hexagono"
export const MASCARAS: readonly Mascara[] = ["elipse", "arredondado", "losango", "hexagono"]
/** A posição livre na página: o canto de cima e da esquerda da imagem, em mm a partir do canto da folha. */
export type Livre = { x: number; y: number }

export type VisualImagem = {
  volta: Volta | null
  livre: Livre | null
  recorte: Recorte | null
  /** Graus no sentido do relógio, de -180 a 180. */
  giro: number
  espelharH: boolean
  espelharV: boolean
  borda: Borda | null
  sombra: boolean
  filtro: Filtro | null
  mascara: Mascara | null
  /** Ordem entre os objetos que ficam atrás ou na frente do texto: maior fica por cima. */
  camada: number
}

export const FILTRO_ORIGINAL: Filtro = { brilho: 100, contraste: 100, saturacao: 100, cinza: 0, sepia: 0, opacidade: 100 }
export const VISUAL_PADRAO: VisualImagem = {
  volta: null, livre: null, recorte: null, giro: 0, espelharH: false, espelharV: false, borda: null, sombra: false,
  filtro: null, mascara: null, camada: 0,
}

/** Os atributos do átomo `imagem` que vão para o auxiliar. */
export const ATRIBUTOS_VISUAIS = ["volta", "livre", "recorte", "giro", "espelhar", "borda", "sombra", "filtro", "mascara", "camada", "forma"] as const

const numero = (v: unknown): number | undefined => typeof v === "number" && Number.isFinite(v) ? v : undefined
const objeto = (v: unknown): Record<string, unknown> | undefined =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : undefined
const limitar = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
const arredondar = (v: number, casas = 2) => Math.round(v * 10 ** casas) / 10 ** casas

/** Uma cor `#rrggbb` (minúscula), ou undefined. */
export function corValida(v: unknown): string | undefined {
  if (typeof v === "string" && /^#[\da-f]{6}$/i.test(v)) return v.toLowerCase()
}

export function lerVolta(v: unknown): Volta | null {
  return typeof v === "string" && (VOLTAS as readonly string[]).includes(v) ? v as Volta : null
}

export function lerLivre(v: unknown): Livre | null {
  const a = objeto(v), x = numero(a?.x), y = numero(a?.y)
  // A folha maior que o Tome conhece é o A3; a imagem pode sangrar até 50 mm para fora dela.
  return x === undefined || y === undefined ? null : { x: arredondar(limitar(x, -50, 500), 1), y: arredondar(limitar(y, -50, 500), 1) }
}

export function lerRecorte(v: unknown): Recorte | null {
  const a = objeto(v)
  if (!a) return null
  const lado = (k: string) => arredondar(limitar(numero(a[k]) ?? 0, 0, 0.9), 4)
  let cima = lado("cima"), baixo = lado("baixo"), esquerda = lado("esquerda"), direita = lado("direita")
  if (cima + baixo > 0.95) { const k = 0.95 / (cima + baixo); cima *= k; baixo *= k }
  if (esquerda + direita > 0.95) { const k = 0.95 / (esquerda + direita); esquerda *= k; direita *= k }
  return cima || baixo || esquerda || direita ? { cima, baixo, esquerda, direita } : null
}

export function lerFiltro(v: unknown): Filtro | null {
  const a = objeto(v)
  if (!a) return null
  const f: Filtro = {
    brilho: limitar(Math.round(numero(a.brilho) ?? 100), 0, 200), contraste: limitar(Math.round(numero(a.contraste) ?? 100), 0, 200),
    saturacao: limitar(Math.round(numero(a.saturacao) ?? 100), 0, 200), cinza: limitar(Math.round(numero(a.cinza) ?? 0), 0, 100),
    sepia: limitar(Math.round(numero(a.sepia) ?? 0), 0, 100), opacidade: limitar(Math.round(numero(a.opacidade) ?? 100), 5, 100),
  }
  return (Object.keys(f) as (keyof Filtro)[]).every(k => f[k] === FILTRO_ORIGINAL[k]) ? null : f
}

export function lerBorda(v: unknown): Borda | null {
  const a = objeto(v), cor = corValida(a?.cor), largura = numero(a?.largura)
  return cor && largura !== undefined && largura > 0 ? { cor, largura: arredondar(limitar(largura, 0.25, 12), 2) } : null
}

/** O giro entre -180 (exclusive) e 180 graus, com uma casa. */
export function normalizarGiro(v: unknown): number {
  const g = arredondar((((numero(v) ?? 0) % 360) + 540) % 360 - 180, 1)
  return g === -180 ? 180 : g === 0 ? 0 : g
}

/** Lê os atributos visuais do átomo `imagem`, com os valores fora da regra trocados pelo padrão. */
export function lerVisual(attrs: Readonly<Record<string, unknown>>): VisualImagem {
  const espelhar = typeof attrs.espelhar === "string" ? attrs.espelhar : ""
  return {
    volta: lerVolta(attrs.volta), livre: lerLivre(attrs.livre), recorte: lerRecorte(attrs.recorte), giro: normalizarGiro(attrs.giro),
    espelharH: espelhar.includes("h"), espelharV: espelhar.includes("v"), borda: lerBorda(attrs.borda), sombra: attrs.sombra === true,
    filtro: lerFiltro(attrs.filtro), mascara: typeof attrs.mascara === "string" && (MASCARAS as readonly string[]).includes(attrs.mascara) ? attrs.mascara as Mascara : null,
    camada: limitar(Math.round(numero(attrs.camada) ?? 0), -99, 99),
  }
}

/**
 * A volta que vale de fato: sem volta escolhida, a imagem que flutua (`esquerda`/`direita` no `.md`) tem o texto em
 * quadrado; a posição livre sem volta fica na frente do texto, como no Word; o resto fica no fluxo.
 */
export function voltaEfetiva(visual: Pick<VisualImagem, "volta" | "livre">, posicao: unknown): Volta {
  if (visual.volta && !(visual.volta === "linha" && visual.livre)) return visual.volta
  if (visual.livre) return "frente"
  return posicao === "esquerda" || posicao === "direita" ? "quadrado" : "linha"
}

/** A caixa que uma imagem de `largura` × `altura` ocupa depois de girar `giro` graus (o retângulo em volta). */
export function caixaGirada(largura: number, altura: number, giro: number): { largura: number; altura: number } {
  const r = Math.abs(giro) * Math.PI / 180
  const c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r))
  return { largura: largura * c + altura * s, altura: largura * s + altura * c }
}

/** O filtro CSS dos ajustes de cor (vazio no original). */
export function filtroCss(f: Filtro | null): string {
  if (!f) return ""
  const partes: string[] = []
  if (f.brilho !== 100) partes.push(`brightness(${f.brilho}%)`)
  if (f.contraste !== 100) partes.push(`contrast(${f.contraste}%)`)
  if (f.saturacao !== 100) partes.push(`saturate(${f.saturacao}%)`)
  if (f.cinza) partes.push(`grayscale(${f.cinza}%)`)
  if (f.sepia) partes.push(`sepia(${f.sepia}%)`)
  return partes.join(" ")
}

/** O recorte em forma, em CSS. */
export function mascaraCss(m: Mascara | null): string {
  switch (m) {
    case "elipse": return "ellipse(50% 50% at 50% 50%)"
    case "arredondado": return "inset(0 round 12%)"
    case "losango": return "polygon(50% 0, 100% 50%, 50% 100%, 0 50%)"
    case "hexagono": return "polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%)"
    default: return ""
  }
}

// ---------- tamanho do arquivo ----------

const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1]
const u16le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8)
const u24le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)
const u32be = (b: Uint8Array, i: number) => ((b[i] << 24) >>> 0) + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3])

/**
 * A largura e a altura (em px) de uma imagem PNG, JPEG, GIF, WebP, BMP ou SVG, lidas do cabeçalho do arquivo, sem
 * decodificar a imagem. Null se o formato não for conhecido ou o arquivo estiver cortado.
 */
export function dimensoesDaImagem(b: Uint8Array): { largura: number; altura: number } | null {
  const ok = (largura: number, altura: number) => largura > 0 && altura > 0 && largura < 1e6 && altura < 1e6 ? { largura, altura } : null
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return ok(u32be(b, 16), u32be(b, 20))
  if (b.length >= 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return ok(u16le(b, 6), u16le(b, 8))
  if (b.length >= 26 && b[0] === 0x42 && b[1] === 0x4d) {
    const altura = Math.abs(new DataView(b.buffer, b.byteOffset, b.byteLength).getInt32(22, true))
    return ok(new DataView(b.buffer, b.byteOffset, b.byteLength).getInt32(18, true), altura)
  }
  if (b.length >= 30 && String.fromCharCode(...b.subarray(0, 4)) === "RIFF" && String.fromCharCode(...b.subarray(8, 12)) === "WEBP") {
    const tipo = String.fromCharCode(...b.subarray(12, 16))
    if (tipo === "VP8X") return ok(u24le(b, 24) + 1, u24le(b, 27) + 1)
    if (tipo === "VP8 " && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return ok(u16le(b, 26) & 0x3fff, u16le(b, 28) & 0x3fff)
    if (tipo === "VP8L" && b[20] === 0x2f) {
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)
      return ok((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1)
    }
    return null
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue }
      const marca = b[i + 1]
      if (marca === 0xd8 || marca === 0x01 || (marca >= 0xd0 && marca <= 0xd7) || marca === 0xff) { i += marca === 0xff ? 1 : 2; continue }
      // SOF0 a SOF15, menos DHT (C4), JPG (C8) e DAC (CC)
      if (marca >= 0xc0 && marca <= 0xcf && marca !== 0xc4 && marca !== 0xc8 && marca !== 0xcc) return ok(u16be(b, i + 7), u16be(b, i + 5))
      i += 2 + u16be(b, i + 2)
    }
    return null
  }
  // SVG: width/height em px (ou sem unidade), senão o viewBox.
  const inicio = new TextDecoder().decode(b.subarray(0, 4096))
  const svg = /<svg\b[^>]*>/i.exec(inicio)?.[0]
  if (!svg) return null
  const attr = (nome: string) => new RegExp(`\\s${nome}\\s*=\\s*["']\\s*([\\d.]+)(px)?\\s*["']`, "i").exec(svg)
  const w = attr("width"), h = attr("height")
  if (w && h) return ok(Number(w[1]), Number(h[1]))
  const vb = /\sviewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/i.exec(svg)
  return vb ? ok(Number(vb[1]), Number(vb[2])) : null
}

/** O tipo MIME pela extensão do arquivo, para as imagens que o Tome mostra. */
export function tipoDaImagem(nome: string): string | undefined {
  return ({
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif",
    svg: "image/svg+xml", bmp: "image/bmp",
  } as Record<string, string>)[nome.split(".").pop()?.toLowerCase() ?? ""]
}
