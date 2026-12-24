import { comTemaDoLivro, type EstiloDoLivro } from "../nucleo/estilos"
import { abrirPar } from "../nucleo/par"
import { ConversorDocumento } from "../paginas/documento"
import { medidorCanvas, type Medidor } from "../paginas/medir"
import { Paginador, type Composicao } from "../paginas/paginar"
import { DocumentoDaVista } from "./documento"
import { modeloEditavel } from "./vista"
import { paginaDoTema } from "./pagina"

let medidor: Medidor | null = null

/**
 * Quantas páginas um capítulo ocupa no tamanho de página do livro, sem abrir o editor: o app sozinho usa isso para
 * mostrar a página em que cada capítulo começa. Mede com as fontes já carregadas; imagens sem dimensão conhecida
 * contam como o editor as conta antes de carregar.
 */
export function contarPaginas(md: string, aux?: string | null): number {
  return Math.max(1, comporCapitulo(md, aux).paginas.length)
}

/** As páginas de um capítulo como o editor as compõe, sem abrir o editor (a vista do documento inteiro as pinta). */
export function comporCapitulo(md: string, aux?: string | null, dimensoesImagem?: (src: string) => { largura: number; altura: number } | undefined, espaco = Number.MAX_SAFE_INTEGER,
  inclusao?: (alvo: string) => string | null | undefined, livro?: EstiloDoLivro): Composicao {
  medidor ??= medidorCanvas()
  const documento = new DocumentoDaVista()
  const aberto = abrirPar(md, aux).doc
  const doc = documento.abrir(livro?.tema ? aberto.type.create({ ...aberto.attrs, tomeEstilos: comTemaDoLivro(aberto.attrs.tomeEstilos, livro.tema) }, aberto.content) : aberto)
  const indice = documento.projetar(doc)
  const conversor = new ConversorDocumento(medidor, { ...livro?.texto, dimensoesImagem, ...inclusao ? { inclusao } : {} })
  const secoes = conversor.secoesDeGrupos(indice.grupos.map(g => g.conteudo), { modelo: modeloEditavel(espaco, paginaDoTema(doc.attrs.tomeEstilos)) }, doc.attrs.tomeEstilos,
    false, p => modeloEditavel(espaco, p))
  return new Paginador(medidor).compor({ secoes })
}

/** Contagem de palavras como a do Word: sequências sem espaço, nos blocos de texto do documento. */
export function contarPalavras(texto: string): number {
  return texto.match(/[\p{L}\p{N}](?:[\p{L}\p{N}'’\-.]|,(?=\p{N}))*/gu)?.length ?? 0
}
