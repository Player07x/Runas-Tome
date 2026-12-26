import type { EstadoAtualizacao } from "./atualizacoes"
import type { BarraDaJanela, BotaoDaJanela, ModoDaBarra } from "./janela"

/** Canais entre a janela e o processo principal. A janela nunca escolhe um caminho: quem escolhe é o diálogo. */
/** Os formatos de “Exportar…” (o PDF tem a janela e o caminho próprios). */
export const FORMATOS = {
  docx: { nome: "Documento do Word", extensao: "docx" },
  epub: { nome: "Livro digital (EPUB)", extensao: "epub" },
  html: { nome: "Página da web (HTML)", extensao: "html" },
  md: { nome: "Markdown", extensao: "md" },
  txt: { nome: "Texto", extensao: "txt" },
} as const
export type FormatoExportado = keyof typeof FORMATOS

export const IPC = {
  versao: "tome:versao",
  /** O livro com que esta janela foi aberta (pelo gerenciador de arquivos, por "Abrir" em outra janela ou no smoke). */
  inicial: "tome:inicial",
  abrir: "tome:abrir",
  abrirRecente: "tome:abrir-recente",
  recentes: "tome:recentes",
  esquecerRecente: "tome:esquecer-recente",
  gravar: "tome:gravar",
  /** Grava um arquivo exportado (o `.docx`) onde o diálogo de salvar escolher. */
  exportar: "tome:exportar",
  pdf: "tome:pdf",
  novaJanela: "tome:nova-janela",
  /** A janela voltou à tela Início: não tem mais livro aberto. */
  fecharLivro: "tome:fechar-livro",
  /** Do processo principal para a janela: abrir o livro pedido pelo gerenciador de arquivos (fica no `inicial`). */
  abrirPedido: "tome:abrir-pedido",
  estado: "tome:estado",
  fechar: "tome:fechar",
  /** Do processo principal para a janela: o usuário pediu para salvar antes de fechar. */
  salvarEFechar: "tome:salvar-e-fechar",
  atualizacao: "tome:atualizacao",
  procurarAtualizacao: "tome:procurar-atualizacao",
  instalarAtualizacao: "tome:instalar-atualizacao",
  atualizacaoAutomatica: "tome:atualizacao-automatica",
  /** Do processo principal para todas as janelas: o estado da atualização mudou. */
  mudouAtualizacao: "tome:mudou-atualizacao",
  /** Do processo principal para a janela: um botão direito, com a palavra errada e as sugestões do corretor. */
  menuPedido: "tome:menu-pedido",
  /** A janela não usou o pedido (o clique foi fora do texto do Tome): o processo principal mostra o menu do sistema. */
  menuNativo: "tome:menu-nativo",
  adicionarPalavra: "tome:adicionar-palavra",
  /** A barra de título: o estado (modo, botões, imagens do tema, foco, maximizada) e o que os botões fazem. */
  barra: "tome:barra",
  /** Do processo principal para a janela: o foco, o maximizar ou o tema mudaram. */
  mudouBarra: "tome:mudou-barra",
  botaoDaJanela: "tome:botao-da-janela",
  escolherBarra: "tome:escolher-barra",
  /** Fecha e abre o app de novo (para a escolha da barra valer); não faz nada se algum livro tiver mudanças. */
  reabrir: "tome:reabrir",
} as const

/** O modo da barra vai na linha de comando da janela, para o primeiro quadro já sair com o leiaute certo. */
export const ARGUMENTO_DA_BARRA = "--tome-barra="

/** O que o botão direito achou: a palavra errada sob o ponteiro (vazia se não houver) e as sugestões. */
export type PedidoDeMenu = { palavra: string; sugestoes: string[] }

export type Aberto = { caminho: string; nome: string; bytes: Uint8Array }
export type Recente = { caminho: string; nome: string; quando: number; existe: boolean }
export type Gravado = { caminho: string; nome: string }

/** `aqui`: a janela está livre (tela inicial ou livro novo sem mudanças) e o livro pode abrir nela. */
export type PonteTome = {
  versao(): Promise<string>
  inicial(): Promise<Aberto | null>
  abrir(aqui: boolean): Promise<Aberto | null>
  abrirRecente(caminho: string, aqui: boolean): Promise<Aberto | null>
  recentes(): Promise<Recente[]>
  esquecerRecente(caminho: string): Promise<void>
  /** Grava no arquivo da janela; sem arquivo, ou com `como`, pergunta onde. Null se o usuário desistir. */
  gravar(bytes: Uint8Array, como: boolean, nomeSugerido: string): Promise<Gravado | null>
  /** O caminho gravado, ou null se a pessoa cancelou. */
  exportar(bytes: Uint8Array, nomeSugerido: string, formato: FormatoExportado): Promise<string | null>
  /**
   * Imprime a janela como PDF (as folhas do `LivroImpresso` já pintadas, o resto escondido na impressão) e grava onde a
   * pessoa escolher. `perfil` "tela" leva os títulos como marcadores e o PDF com tags. O caminho, ou null se cancelou.
   */
  pdf(nomeSugerido: string, perfil: "tela" | "grafica"): Promise<string | null>
  novaJanela(): Promise<void>
  fecharLivro(): void
  /** O gerenciador de arquivos pediu outro livro: a janela troca de livro (perguntando antes se há algo a salvar). */
  aoPedirAbrir(fn: () => void): void
  estado(sujo: boolean): void
  fechar(): void
  aoPedirSalvarEFechar(fn: () => void): void
  /** O botão direito: `fn` diz se a janela cuidou do menu; senão, sai o menu do sistema. */
  aoPedirMenu(fn: (pedido: PedidoDeMenu) => boolean): void
  adicionarPalavra(palavra: string): void
  janela: {
    /** O modo desta janela, já no primeiro quadro. */
    modo: ModoDaBarra
    estado(): Promise<BarraDaJanela>
    aoMudar(fn: (barra: BarraDaJanela) => void): () => void
    /** Fechar passa pela pergunta de salvar, como o botão do sistema. */
    botao(botao: BotaoDaJanela): void
    escolher(barra: "app" | "sistema"): Promise<void>
    /** Reabre o app; `false` se algum livro tem mudanças (nada acontece). */
    reabrir(): Promise<boolean>
  }
  atualizacao: {
    estado(): Promise<EstadoAtualizacao>
    procurar(): Promise<EstadoAtualizacao>
    /** Baixa, confere e instala a versão que a última consulta achou; o app reinicia (ou fecha, no Windows). */
    instalar(): Promise<void>
    automatica(ligada: boolean): Promise<void>
    aoMudar(fn: (estado: EstadoAtualizacao) => void): () => void
  }
}
