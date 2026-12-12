import type { Linha } from "./linhas"
import type { BlocoImagem, BlocoRegua, BlocoTabela, BlocoTexto, CelulaTabela, ModeloPagina, Moldura, NotaRodape } from "./modelo"

export type Retangulo = { x: number; y: number; largura: number; altura: number }

export type LinhaPosta = { bloco: BlocoTexto; linha: Linha; y: number; altura: number; repetida?: boolean }
export type ImagemPosta = Retangulo & { bloco: BlocoImagem }
export type ReguaPosta = Retangulo & { bloco: BlocoRegua }
export type CelulaPosta = Retangulo & { celula: CelulaTabela; linhas: LinhaPosta[] }
export type LinhaTabelaPosta = Retangulo & {
  bloco: BlocoTabela
  indice: number
  repetida: boolean
  /** Até que linha (exclusive) as células desta descem: a linha não se separa delas numa quebra. */
  alcance: number
  celulas: CelulaPosta[]
}
export type MolduraPosta = Retangulo & { moldura: Moldura }
export type MarcadorPosto = { texto: string; fonte: string; x: number; y: number; altura: number }
export type NotaPosta = Retangulo & { nota: NotaRodape; linhas: LinhaPosta[] }

export type Conteudo = {
  linhas: LinhaPosta[]
  imagens: ImagemPosta[]
  reguas: ReguaPosta[]
  tabela: LinhaTabelaPosta[]
  molduras: MolduraPosta[]
  marcadores: MarcadorPosto[]
  notas: NotaPosta[]
  fioNotas?: Retangulo & { cor?: string | null }
}
export type ColunaPosta = Retangulo & Conteudo
export type BandaPosta = { colunas: ColunaPosta[]; equilibrada: boolean; fio?: string | null }
export type FaixaPosta = { texto: string; fonte: string; x: number; y: number; alinhamento: "esquerda" | "centro" | "direita" }

export type Pagina = {
  numero: number
  rotulo: string
  modelo: ModeloPagina
  vazia: boolean
  bandas: BandaPosta[]
  cabecalho: FaixaPosta[]
  rodape: FaixaPosta[]
}

export function linhasDaPagina(pagina: Pagina): LinhaPosta[] {
  return pagina.bandas.flatMap(banda => banda.colunas.flatMap(coluna => [
    ...coluna.linhas,
    ...coluna.tabela.flatMap(linha => linha.celulas.flatMap(celula => celula.linhas)),
    ...coluna.notas.flatMap(nota => nota.linhas),
  ]))
}
