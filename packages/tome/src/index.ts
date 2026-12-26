/**
 * O que o Runas-Codex e o app Runas-Tome usam do Tome. Tudo o que sai daqui é a interface pública do pacote: mudar
 * ou tirar algo é mudança que quebra, e pede versão maior (docs/lancamentos.md).
 */
export { TomeApp, type Anfitriao, type ControleTome, type DocumentoSalvo, type ImagemParaGuardar, type TomeAppProps } from "./editor/TomeApp"
export type { RecursoImagem } from "./editor/vista"
// As imagens (0.9): o tamanho lido do arquivo e o tipo pela extensão, para o anfitrião resolver e guardar imagens.
export { dimensoesDaImagem, tipoDaImagem } from "./nucleo/imagens"
export type { LinkApontado, LinksAutomaticos, Retangulo } from "./editor/links-automaticos"
export { contarPaginas, contarPalavras } from "./editor/contar"
export { CabecalhoDoCapitulo, CapitulosPintados, DocumentoInteiro, type CapituloInteiro, type CliqueNaPagina } from "./editor/DocumentoInteiro"
// O estilo do livro (0.13): o tema e o texto que os capítulos usam enquanto não escolhem os seus.
export type { Colunas, EstiloDoLivro, FonteTema, PaginaTema, TemaDocumento, TextoDoLivro } from "./nucleo/estilos"
export { exportarDocx, type CapituloParaExportar, type ImagemParaExportar, type OpcoesDocx } from "./exportar/docx"
export { exportarHtml, type OpcoesPublicar } from "./exportar/html"
export { exportarEpub, type OpcoesEpub } from "./exportar/epub"
export { exportarMarkdown, exportarTexto, type OpcoesMarkdown, type OpcoesTexto } from "./exportar/texto"
// O PDF (0.15): o livro inteiro com a numeração seguindo, para a tela ou para a gráfica (sangria e marcas de corte).
export { LivroImpresso, type LivroImpressoProps } from "./editor/LivroImpresso"
export { comporLivro, type CapituloDoLivro } from "./editor/contar"
export { cssDasPaginas, nomeDaPagina, vestimenta, vestirFolhas, CSS_IMPRESSAO, type FolhaImpressa, type OpcoesImpressao, type PerfilPdf, type Vestimenta } from "./exportar/impressao"
export { VERSAO } from "./versao"
export { Icone, type NomeIcone } from "./editor/icones"

// O núcleo do documento (fase 2): o par .md + auxiliar, o arquivo .tom e a fusão para a sincronização.
export { abrirPar, salvarPar, idDoAuxiliar, vincularAuxiliar, type Par, type Salvo } from "./nucleo/par"
export type { Perda } from "./nucleo/auxiliar"
export { caminhoDoAuxiliar, gravarCapitulo, idDoCaminho, idValido, novoIdDoAuxiliar, PASTA_DOS_AUXILIARES, type CapituloGravado, type OpcoesDeGravacao } from "./nucleo/cofre"
export { fundirAuxiliares, type Conflito, type Fundido } from "./nucleo/fusao"
export { caminhoSeguro, escreverTom, lerTom, FORMATO_TOM, LIMITES, MIMETYPE, type CapituloTom, type Limites, type Tom } from "./nucleo/tom"
