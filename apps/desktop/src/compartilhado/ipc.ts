import type { EstadoAtualizacao } from "./atualizacoes"

/** Canais entre a janela e o processo principal. A janela nunca escolhe um caminho: quem escolhe é o diálogo. */
export const IPC = {
  versao: "tome:versao",
  /** O livro com que esta janela foi aberta (pelo gerenciador de arquivos, por "Abrir" em outra janela ou no smoke). */
  inicial: "tome:inicial",
  abrir: "tome:abrir",
  abrirRecente: "tome:abrir-recente",
  recentes: "tome:recentes",
  esquecerRecente: "tome:esquecer-recente",
  gravar: "tome:gravar",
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
} as const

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
  atualizacao: {
    estado(): Promise<EstadoAtualizacao>
    procurar(): Promise<EstadoAtualizacao>
    /** Baixa, confere e instala a versão que a última consulta achou; o app reinicia (ou fecha, no Windows). */
    instalar(): Promise<void>
    automatica(ligada: boolean): Promise<void>
    aoMudar(fn: (estado: EstadoAtualizacao) => void): () => void
  }
}
