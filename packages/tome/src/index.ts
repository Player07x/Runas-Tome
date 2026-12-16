/**
 * O que o Runas-Codex e o app Runas-Tome usam do Tome. Tudo o que sai daqui é a interface pública do pacote: mudar
 * ou tirar algo é mudança que quebra, e pede versão maior (docs/lancamentos.md).
 */
export { TomeApp, type Anfitriao, type ControleTome, type DocumentoSalvo, type TomeAppProps } from "./editor/TomeApp"
export type { LinksAutomaticos } from "./editor/links-automaticos"
export { contarPaginas, contarPalavras } from "./editor/contar"
export { CabecalhoDoCapitulo, CapitulosPintados, DocumentoInteiro, type CapituloInteiro, type CliqueNaPagina } from "./editor/DocumentoInteiro"
export { VERSAO } from "./versao"
export { Icone, type NomeIcone } from "./editor/icones"

// O núcleo do documento (fase 2): o par .md + auxiliar, o arquivo .tom e a fusão para a sincronização.
export { abrirPar, salvarPar, idDoAuxiliar, vincularAuxiliar, type Par, type Salvo } from "./nucleo/par"
export type { Perda } from "./nucleo/auxiliar"
export { caminhoDoAuxiliar, gravarCapitulo, idDoCaminho, idValido, novoIdDoAuxiliar, PASTA_DOS_AUXILIARES, type CapituloGravado, type OpcoesDeGravacao } from "./nucleo/cofre"
export { fundirAuxiliares, type Conflito, type Fundido } from "./nucleo/fusao"
export { caminhoSeguro, escreverTom, lerTom, FORMATO_TOM, LIMITES, MIMETYPE, type CapituloTom, type Limites, type Tom } from "./nucleo/tom"
