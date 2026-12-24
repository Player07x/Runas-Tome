/** As fontes que vêm com o Tome. O tema e os estilos aceitam também as instaladas no sistema, pelo nome da família. */
export const FONTES_TEMA = ["EB Garamond", "Cinzel", "Georgia", "Arial", "Geist", "Source Serif 4", "Atkinson Hyperlegible Next"] as const
export type FonteTema = string

export type EstiloNomeado = {
  id: string
  nome: string
  fonte?: FonteTema
  tamanho?: number
  cor?: string
  negrito?: boolean
  italico?: boolean
}

/** As colunas de uma seção: `n` de 1 a 6, `vao` (mm) entre elas e `fio`, a linha entre as colunas. */
export type Colunas = { n: number; vao?: number; fio?: boolean }
export const MAX_COLUNAS = 6
export type TemaDocumento = { corpo?: FonteTema; titulos?: FonteTema; texto?: string; papel?: string; colunas?: Colunas; pagina?: PaginaTema }

/** Os tamanhos de papel prontos, em mm (retrato). */
export const TAMANHOS_PAPEL = {
  A4: { largura: 210, altura: 297, nome: "A4 (210 × 297 mm)" },
  A5: { largura: 148, altura: 210, nome: "A5 (148 × 210 mm)" },
  Carta: { largura: 215.9, altura: 279.4, nome: "Carta (216 × 279 mm)" },
  "6x9": { largura: 152.4, altura: 228.6, nome: "6 × 9 pol. (152 × 229 mm)" },
} as const
export type TamanhoPapel = keyof typeof TAMANHOS_PAPEL | "personalizado"
export type MargensTema = { cima: number; baixo: number; interna: number; externa: number }
/** Um texto em cada lugar da faixa; `{pagina}`, `{paginas}`, `{capitulo}` e `{livro}` são trocados ao paginar. */
export type FaixasTema = { esquerda?: string; centro?: string; direita?: string }
export type FormatoNumero = "arabico" | "romano" | "romano-maiusculo"
/**
 * A página do documento (Configurar página, como no Word). Medidas em mm. Sem `pagina`, vale o modelo do manual: A4,
 * margens de 18 mm, sem cabeçalho nem rodapé.
 */
export type PaginaTema = {
  tamanho?: TamanhoPapel
  /** Só no tamanho personalizado. */
  largura?: number
  altura?: number
  paisagem?: boolean
  margens?: MargensTema
  /** Páginas espelhadas: a margem interna fica do lado da lombada, e nas páginas pares as faixas trocam de lado. */
  espelhada?: boolean
  cabecalho?: FaixasTema
  rodape?: FaixasTema
  numeracao?: FormatoNumero
  /** O número da primeira página. */
  inicio?: number
  /** A primeira página sai sem cabeçalho (a abertura do capítulo); o padrão é sim. */
  primeiraSemCabecalho?: boolean
}
export const LIMITES_PAPEL = { min: 50, max: 600 } as const
export const MAX_MARGEM = 100
export const MAX_FAIXA = 120
export type EstilosDocumento = { paragrafo: EstiloNomeado[]; caractere: EstiloNomeado[]; tema: TemaDocumento }
export type TipoEstilo = "paragrafo" | "caractere"

const PADROES: Record<TipoEstilo, readonly EstiloNomeado[]> = {
  paragrafo: [
    { id: "normal", nome: "Normal" },
    ...Array.from({ length: 6 }, (_, i) => ({ id: "titulo-" + (i + 1), nome: "Título " + (i + 1) })),
    { id: "citacao", nome: "Citação", italico: true },
    { id: "legenda", nome: "Legenda", tamanho: 9, italico: true },
  ],
  caractere: [
    { id: "enfase", nome: "Ênfase", italico: true },
    { id: "forte", nome: "Forte", negrito: true },
  ],
}

const VAZIO: EstilosDocumento = { paragrafo: [], caractere: [], tema: {} }
const objeto = (v: unknown) => typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {}
/**
 * O nome de uma família de fonte, se é aceitável: letras, números, espaço e `.-_'&+`, até 64 caracteres. O nome vai
 * para o CSS (entre aspas) e para o auxiliar; nada além disso passa.
 */
export function fonteDoTema(v: unknown): FonteTema | undefined {
  if (typeof v !== "string") return undefined
  const nome = v.trim()
  return nome.length <= 64 && /^[\p{L}\p{N}][\p{L}\p{N} ._'&+-]*$/u.test(nome) ? nome : undefined
}
export function corDoTema(v: unknown): string | undefined {
  if (typeof v === "string" && /^#[\da-f]{6}$/i.test(v)) return v.toLowerCase()
}

export function lerColunas(v: unknown): Colunas | undefined {
  const a = objeto(v), n = a.n
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > MAX_COLUNAS) return
  const c: Colunas = { n }
  if (typeof a.vao === "number" && a.vao >= 0 && a.vao <= 50) c.vao = Math.round(a.vao * 10) / 10
  if (typeof a.fio === "boolean") c.fio = a.fio
  return c
}

const medida = (v: unknown, min: number, max: number) =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? Math.round(v * 10) / 10 : undefined

function lerFaixas(v: unknown): FaixasTema | undefined {
  const a = objeto(v), f: FaixasTema = {}
  for (const lado of ["esquerda", "centro", "direita"] as const) {
    const t = a[lado]
    // Uma linha só: o cabeçalho é uma faixa, e quebras ou caracteres de controle não têm onde ir.
    if (typeof t === "string" && t.trim()) f[lado] = t.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, MAX_FAIXA)
  }
  return Object.keys(f).length ? f : undefined
}

export function lerPagina(v: unknown): PaginaTema | undefined {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return
  const a = objeto(v), p: PaginaTema = {}
  if (typeof a.tamanho === "string" && (a.tamanho in TAMANHOS_PAPEL || a.tamanho === "personalizado")) p.tamanho = a.tamanho as TamanhoPapel
  if (p.tamanho === "personalizado") {
    const largura = medida(a.largura, LIMITES_PAPEL.min, LIMITES_PAPEL.max), altura = medida(a.altura, LIMITES_PAPEL.min, LIMITES_PAPEL.max)
    if (largura && altura) Object.assign(p, { largura, altura })
    else delete p.tamanho
  }
  if (a.paisagem === true) p.paisagem = true
  const m = objeto(a.margens)
  const margens = { cima: medida(m.cima, 0, MAX_MARGEM), baixo: medida(m.baixo, 0, MAX_MARGEM), interna: medida(m.interna, 0, MAX_MARGEM), externa: medida(m.externa, 0, MAX_MARGEM) }
  if (Object.values(margens).every(x => x !== undefined)) p.margens = margens as MargensTema
  if (typeof a.espelhada === "boolean") p.espelhada = a.espelhada
  const cabecalho = lerFaixas(a.cabecalho), rodape = lerFaixas(a.rodape)
  if (cabecalho) p.cabecalho = cabecalho
  if (rodape) p.rodape = rodape
  if (a.numeracao === "romano" || a.numeracao === "romano-maiusculo" || a.numeracao === "arabico") p.numeracao = a.numeracao
  if (typeof a.inicio === "number" && Number.isInteger(a.inicio) && a.inicio >= 1 && a.inicio <= 9999) p.inicio = a.inicio
  if (a.primeiraSemCabecalho === false) p.primeiraSemCabecalho = false
  return Object.keys(p).length ? p : undefined
}

/**
 * O marcador de seção de um bloco do topo (atributo `secao`, só no auxiliar). Arquivos de antes da 0.11 têm só as
 * colunas (`{ n, vao, fio }`, seção contínua). Desde a 0.11 a seção pode começar numa página nova (`comeca`) e ter a
 * própria página (`pagina`, o papel, as margens e as faixas dela); sem `n`, as colunas continuam as da seção de antes.
 */
export type MarcaSecao = { colunas?: Colunas; comeca?: "pagina" | "direita"; pagina?: PaginaTema }

export function lerSecao(v: unknown): MarcaSecao | undefined {
  const a = objeto(v), m: MarcaSecao = {}
  const colunas = lerColunas(v)
  if (colunas) m.colunas = colunas
  if (a.comeca === "pagina" || a.comeca === "direita") {
    m.comeca = a.comeca
    // Uma folha diferente só cabe numa página nova.
    const pagina = lerPagina(a.pagina)
    if (pagina) m.pagina = pagina
  }
  return m.colunas || m.comeca ? m : undefined
}

/** O valor do atributo `secao` para o marcador `m` (`null` quando não sobra nada). */
export function escreverSecao(m: MarcaSecao | undefined): Record<string, unknown> | null {
  if (!m || !m.colunas && !m.comeca) return null
  return { ...m.colunas, ...m.comeca ? { comeca: m.comeca } : {}, ...m.comeca && m.pagina ? { pagina: m.pagina } : {} }
}

/** A largura e a altura da folha (mm), com a orientação. */
export function folhaDaPagina(p: PaginaTema | undefined): { largura: number; altura: number } {
  const base = p?.tamanho === "personalizado" && p.largura && p.altura ? { largura: p.largura, altura: p.altura }
    : TAMANHOS_PAPEL[p?.tamanho && p.tamanho !== "personalizado" ? p.tamanho : "A4"]
  const menor = Math.min(base.largura, base.altura), maior = Math.max(base.largura, base.altura)
  return p?.paisagem ? { largura: maior, altura: menor } : p?.tamanho === "personalizado" ? { largura: base.largura, altura: base.altura } : { largura: menor, altura: maior }
}

export const mesmasColunas = (a: Colunas, b: Colunas) => a.n === b.n && a.vao === b.vao && a.fio === b.fio

export function lerEstilo(v: unknown): EstiloNomeado | undefined {
  const a = objeto(v)
  if (typeof a.id !== "string" || !/^[a-z][a-z0-9-]{0,47}$/.test(a.id) || typeof a.nome !== "string" || !a.nome.trim()) return
  const e: EstiloNomeado = { id: a.id, nome: a.nome.trim().slice(0, 64) }
  const fonte = fonteDoTema(a.fonte), cor = corDoTema(a.cor)
  if (fonte) e.fonte = fonte
  if (cor) e.cor = cor
  if (typeof a.tamanho === "number" && a.tamanho >= 6 && a.tamanho <= 48) e.tamanho = a.tamanho
  if (typeof a.negrito === "boolean") e.negrito = a.negrito
  if (typeof a.italico === "boolean") e.italico = a.italico
  return e
}

function lerCatalogo(v: unknown): EstiloNomeado[] {
  if (!Array.isArray(v)) return []
  const resultado = new Map<string, EstiloNomeado>()
  for (const valor of v) {
    const estilo = lerEstilo(valor)
    if (estilo) resultado.set(estilo.id, estilo)
  }
  return [...resultado.values()]
}

export function lerEstilos(v: unknown): EstilosDocumento {
  if (!v) return VAZIO
  const a = objeto(v), t = objeto(a.tema), tema: TemaDocumento = {}
  const corpo = fonteDoTema(t.corpo), titulos = fonteDoTema(t.titulos), texto = corDoTema(t.texto), papel = corDoTema(t.papel)
  if (corpo) tema.corpo = corpo
  if (titulos) tema.titulos = titulos
  if (texto) tema.texto = texto
  if (papel) tema.papel = papel
  const colunas = lerColunas(t.colunas)
  if (colunas) tema.colunas = colunas
  const pagina = lerPagina(t.pagina)
  if (pagina) tema.pagina = pagina
  return { paragrafo: lerCatalogo(a.paragrafo), caractere: lerCatalogo(a.caractere), tema }
}

export function catalogoEstilos(config: EstilosDocumento, tipo: TipoEstilo): EstiloNomeado[] {
  const resultado = new Map(PADROES[tipo].map(e => [e.id, e]))
  for (const e of config[tipo]) resultado.set(e.id, e)
  return [...resultado.values()]
}

/**
 * O texto do livro, que vale em todos os capítulos (o Estilo do livro do Codex): o tamanho do corpo em pt, a entrelinha,
 * o alinhamento, o recuo da primeira linha (em em), o espaço entre parágrafos (em linhas), a hifenização e a largura
 * das tabelas.
 */
export type TextoDoLivro = {
  corpoPt?: number; entrelinha?: number; alinhamento?: "esquerda" | "justificado"; recuoEm?: number
  espacamentoLinhas?: number; hifenizar?: boolean; tabelaLarguraToda?: boolean
}
/**
 * O estilo do livro: o tema que os capítulos usam enquanto não escolhem o seu (fontes, cores, colunas e página) e o
 * texto do livro. O capítulo guarda só o que muda por cima.
 */
export type EstiloDoLivro = { tema?: TemaDocumento; texto?: TextoDoLivro }

const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** O tema do capítulo por cima do tema do livro: o que o capítulo não escolheu vem do livro. */
export function comTemaDoLivro(tomeEstilos: unknown, livro: TemaDocumento | undefined): unknown {
  const base = lerEstilos({ tema: livro }).tema
  if (!Object.keys(base).length) return tomeEstilos
  const config = lerEstilos(tomeEstilos)
  // Um nível abaixo: o capítulo que só muda o cabeçalho continua com o tamanho e as margens do livro.
  const tema: Record<string, unknown> = { ...base }
  for (const [k, v] of Object.entries(config.tema)) tema[k] = simples(v) && simples(tema[k]) ? { ...tema[k], ...v } : v
  return lerEstilos({ ...config, tema })
}

const simples = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)

/** O contrário, para gravar: sai do tema o que é igual ao do livro, e o capítulo continua seguindo o livro. */
export function semTemaDoLivro(tomeEstilos: unknown, livro: TemaDocumento | undefined): unknown {
  const base = lerEstilos({ tema: livro }).tema
  if (!Object.keys(base).length || !tomeEstilos) return tomeEstilos
  const config = lerEstilos(tomeEstilos)
  const tema: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(config.tema)) {
    const doLivro: unknown = base[k as keyof TemaDocumento]
    if (igual(v, doLivro)) continue
    if (!simples(v) || !simples(doLivro)) { tema[k] = v; continue }
    const resto = Object.fromEntries(Object.entries(v).filter(([sk, sv]) => !igual(sv, doLivro[sk])))
    if (Object.keys(resto).length) tema[k] = resto
  }
  const proprio = { ...config, tema }
  return config.paragrafo.length || config.caractere.length || Object.keys(tema).length ? lerEstilos(proprio) : null
}
