/**
 * O que o paginador recebe: o livro em seções, cada seção com o modelo da página e os blocos já com fonte e medidas.
 * Quem monta isso a partir do documento é `documento.ts`; o paginador não conhece o ProseMirror.
 *
 * Medidas em px do CSS. `chave` é a identidade do bloco no documento (o nó do ProseMirror): é por ela que o editor
 * acha a posição de um bloco e que a recomposição sabe o que não mudou.
 */
import type { AlinhamentoVertical, BordasCelula, EstiloTabela } from "../nucleo/tabelas"
import type { VisualImagem, Volta } from "../nucleo/imagens"
import type { Cauda, FormaQuadro } from "../nucleo/formas"
import type { Alinhamento, Capitular, Trecho } from "./linhas"

export type EstiloParagrafo = {
  entrelinha: number
  antes: number
  depois: number
  /** Recuo da primeira linha. */
  recuo: number
  esquerda: number
  direita: number
  alinhamento: Alinhamento
  hifenizar: boolean
  viuvas: number
  orfas: number
  manterComProximo: boolean
  manterJunto: boolean
}

/** Uma caixa desenhada em volta de vários blocos seguidos (callout, ficha, citação). */
export type Moldura = { id: object; tipo: string; fundo?: string | null; borda?: string | null; bordaEsquerda?: string | null; manterJunto: boolean }

type Comum = {
  chave: object
  /** Atravessa todas as colunas (o bloco largo do Codex). */
  largo?: boolean
  moldura?: Moldura | null
  quebraAntes?: "pagina" | "coluna" | "direita" | null
  /**
   * O parágrafo do documento que inclui este bloco (`![[Nota]]` sozinho na linha): o texto vem da nota incluída, é
   * gerado (sem cursor), e o clique nele seleciona o parágrafo da inclusão.
   */
  incluidoDe?: object
}

/** `rotulo`: o número que se pinta. `naLinha`: nota escrita na chamada (`^[...]`), sem bloco próprio no documento. */
export type NotaRodape = { rotulo: string; blocos: BlocoTexto[]; naLinha?: boolean }

export type BlocoTexto = Comum & {
  tipo: "texto"
  texto: string
  trechos: readonly Trecho[]
  /** Offset de cada limite no nó de origem, quando os átomos ou comentários mudam o comprimento visível. */
  posicoes?: readonly number[]
  estilo: EstiloParagrafo
  capitular?: Capitular | null
  /**
   * Texto que o Tome gera e que não está no documento (o sumário, a nota escrita na chamada): o editor o pinta no
   * papel, sem cursor.
   */
  gerado?: boolean
  /** O marcador da lista, pintado na margem da primeira linha. */
  marcador?: { texto: string; fonte: string } | null
  /** Título do livro (vira o capítulo corrente do cabeçalho e o sumário). */
  titulo?: { nivel: number } | null
  /** As notas chamadas neste bloco, pela posição da chamada no texto. */
  notas?: ReadonlyMap<number, NotaRodape> | null
}

/**
 * O lugar de um objeto (imagem, forma, caixa de texto) em relação ao texto. `volta`: como o texto contorna o objeto.
 * `livre`: o canto do objeto na folha (px), quando ele tem posição livre na página; sem ela, o objeto fica no ponto do
 * texto onde está (o parágrafo dele), alinhado na coluna. `camada`: a ordem entre os objetos atrás ou na frente do texto.
 */
type Lugar = {
  /** Imagem flutuante: o texto corre do outro lado. */
  flutua?: "esquerda" | "direita" | null
  alinhamento: "esquerda" | "centro" | "direita"
  volta?: Volta
  livre?: { x: number; y: number } | null
  camada?: number
  antes: number
  depois: number
  /** Espaço entre o objeto e o texto que corre em volta. */
  margem: number
}

/** `largura` e `altura`: o quadro da imagem (já recortada), antes do giro. */
export type BlocoImagem = Comum & Lugar & {
  tipo: "imagem"
  src: string
  alt: string
  largura: number
  altura: number
  /** O recorte, o giro, o espelho, a borda, a sombra e os ajustes de cor (sem eles, a imagem como veio). */
  visual?: VisualImagem | null
}

/**
 * Uma caixa de texto (ou balão): o texto dentro dela é composto à parte, na largura da caixa, e a caixa se põe na página
 * como uma imagem. `altura`: a altura mínima (a caixa cresce com o texto). Medidas em px.
 */
export type BlocoQuadro = Comum & Lugar & {
  tipo: "quadro"
  blocos: BlocoTexto[]
  largura: number
  altura: number | null
  /** O espaço entre a borda da caixa e o texto. */
  preenchimento: number
  forma: FormaQuadro
  fundo: string | null
  contorno: string | null
  espessura: number
  cauda: Cauda
}

/** `coluna`: onde a célula começa na grade; sem ela, logo depois da anterior. `rowspan` desce pelas linhas de baixo. */
export type CelulaTabela = {
  blocos: BlocoTexto[]; colspan: number; rowspan?: number; coluna?: number; cabecalho: boolean; fundo?: string | null
  bordas?: BordasCelula | null; vertical?: AlinhamentoVertical | null
}
export type BlocoTabela = Comum & {
  tipo: "tabela"
  linhas: { celulas: CelulaTabela[] }[]
  /** Quantas linhas do começo são o cabeçalho (repetido quando a tabela continua noutra coluna). */
  cabecalhos: number
  repetirCabecalho: boolean
  larguraToda: boolean
  preenchimento: number
  antes: number
  depois: number
  borda?: string | null
  listrada?: boolean
  estilo?: EstiloTabela | null
  /** A largura de cada coluna como fração da largura disponível (a soma é até 1); sem elas, o Tome mede o conteúdo. */
  larguras?: number[] | null
  /** Sem as linhas das células (o sumário). */
  semBordas?: boolean
}

export type BlocoQuebra = Comum & { tipo: "quebra"; de: "pagina" | "coluna" }
export type BlocoRegua = Comum & { tipo: "regua"; antes: number; depois: number; cor?: string | null }

export type Bloco = BlocoTexto | BlocoImagem | BlocoQuadro | BlocoTabela | BlocoQuebra | BlocoRegua

/** O que vai no cabeçalho e no rodapé: `{livro}`, `{capitulo}`, `{pagina}` e `{paginas}` são trocados. */
export type Faixas = { esquerda?: string; centro?: string; direita?: string }
export type Margens = { cima: number; baixo: number; interna: number; externa: number }

export type ModeloPagina = {
  corPapel?: string
  corTexto?: string
  largura: number
  altura: number
  margens: Margens
  /** Páginas espelhadas: a margem interna fica do lado da lombada. */
  espelhada: boolean
  colunas: number
  vao: number
  linhaEntreColunas?: string | null
  cabecalho?: { par: Faixas; impar: Faixas } | null
  rodape?: { par: Faixas; impar: Faixas } | null
  fonteCabecalho: string
  fonteRodape: string
  /** Nota de rodapé: fonte do texto vem dos blocos; aqui o espaço e o fio que separam do texto. */
  notas: { antes: number; fio: number; corFio?: string | null }
}

export type Numeracao = { reiniciar?: number | null; formato: "arabico" | "romano" | "romano-maiusculo" }

export type Secao = {
  chave: object
  titulo?: string | null
  modelo: ModeloPagina
  /** Continua na mesma página, começa numa página nova ou numa página da direita (ímpar). */
  comeca: "continua" | "pagina" | "direita"
  numeracao?: Numeracao | null
  /** A primeira página da seção sai sem cabeçalho (a abertura do capítulo). */
  semCabecalhoNaPrimeira: boolean
  /** As colunas terminam equilibradas no fim da seção. */
  equilibrar: boolean
  blocos: readonly Bloco[]
}

/**
 * `paginasAntes`: quantas folhas vêm antes deste documento no livro (o PDF do livro inteiro compõe um capítulo por vez).
 * A numeração, o lado (par ou ímpar) e a margem espelhada continuam de onde o capítulo anterior parou.
 * `paginasDoLivro`: o total que o campo `{paginas}` mostra; sem ele, o total deste documento.
 */
export type Livro = { titulo?: string | null; secoes: readonly Secao[]; paginasAntes?: number; paginasDoLivro?: number }
