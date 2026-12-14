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
export type TemaDocumento = { corpo?: FonteTema; titulos?: FonteTema; texto?: string; papel?: string; colunas?: Colunas }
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
  return { paragrafo: lerCatalogo(a.paragrafo), caractere: lerCatalogo(a.caractere), tema }
}

export function catalogoEstilos(config: EstilosDocumento, tipo: TipoEstilo): EstiloNomeado[] {
  const resultado = new Map(PADROES[tipo].map(e => [e.id, e]))
  for (const e of config[tipo]) resultado.set(e.id, e)
  return [...resultado.values()]
}
