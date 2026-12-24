import { comTemaDoLivro, type EstiloDoLivro } from "../nucleo/estilos"
import { abrirPar } from "../nucleo/par"
import { ConversorDocumento } from "../paginas/documento"
import { medidorCanvas, type Medidor } from "../paginas/medir"
import { Paginador, type Composicao } from "../paginas/paginar"
import type { Livro, Secao } from "../paginas/modelo"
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
  return new Paginador(medidor).compor({ secoes: secoesDoCapitulo(medidor, md, aux, dimensoesImagem, espaco, inclusao, livro) })
}

function secoesDoCapitulo(medidor: Medidor, md: string, aux: string | null | undefined, dimensoesImagem: ((src: string) => { largura: number; altura: number } | undefined) | undefined,
  espaco: number, inclusao: ((alvo: string) => string | null | undefined) | undefined, livro: EstiloDoLivro | undefined): Secao[] {
  const documento = new DocumentoDaVista()
  const aberto = abrirPar(md, aux).doc
  const doc = documento.abrir(livro?.tema ? aberto.type.create({ ...aberto.attrs, tomeEstilos: comTemaDoLivro(aberto.attrs.tomeEstilos, livro.tema) }, aberto.content) : aberto)
  const indice = documento.projetar(doc)
  const conversor = new ConversorDocumento(medidor, { ...livro?.texto, dimensoesImagem, ...inclusao ? { inclusao } : {} })
  return conversor.secoesDeGrupos(indice.grupos.map(g => g.conteudo), { modelo: modeloEditavel(espaco, paginaDoTema(doc.attrs.tomeEstilos)) }, doc.attrs.tomeEstilos,
    false, p => modeloEditavel(espaco, p))
}

/** Um capítulo do livro para compor: o par e o nome (o cabeçalho usa o título dele). */
export type CapituloDoLivro = { md: string; aux?: string | null }

/**
 * As páginas do livro inteiro, um capítulo depois do outro, como o PDF do livro sai: a numeração continua de um
 * capítulo ao outro (com as folhas em branco que um capítulo "na página ímpar" pede), o lado par ou ímpar e a margem
 * espelhada seguem o livro, e o `{paginas}` dos cabeçalhos é o total do livro. A segunda volta só troca as faixas.
 */
export function comporLivro(capitulos: readonly CapituloDoLivro[], opcoes: {
  titulo?: string
  dimensoesImagem?: (src: string) => { largura: number; altura: number } | undefined
  inclusao?: (alvo: string) => string | null | undefined
  estiloDoLivro?: EstiloDoLivro
} = {}): Composicao[] {
  const m = medidor ??= medidorCanvas()
  const titulo = opcoes.titulo ? { titulo: opcoes.titulo } : {}
  let antes = 0
  const primeiras = capitulos.map(c => {
    const paginador = new Paginador(m)
    const secoes = secoesDoCapitulo(m, c.md, c.aux, opcoes.dimensoesImagem, Number.MAX_SAFE_INTEGER, opcoes.inclusao, opcoes.estiloDoLivro)
    const composicao = paginador.compor({ secoes, ...titulo, paginasAntes: antes })
    const livro: Livro = { secoes, ...titulo, paginasAntes: antes }
    antes += composicao.paginas.length
    return { paginador, livro, composicao }
  })
  // As mesmas seções e as mesmas folhas: o paginador só refaz o cabeçalho e o rodapé, agora com o total do livro.
  return primeiras.map(({ paginador, livro, composicao }) => paginador.recompor({ ...livro, paginasDoLivro: antes }, composicao))
}

/** Contagem de palavras como a do Word: sequências sem espaço, nos blocos de texto do documento. */
export function contarPalavras(texto: string): number {
  return texto.match(/[\p{L}\p{N}](?:[\p{L}\p{N}'’\-.]|,(?=\p{N}))*/gu)?.length ?? 0
}
