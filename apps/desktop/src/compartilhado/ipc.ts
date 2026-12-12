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
  estado: "tome:estado",
  fechar: "tome:fechar",
  /** Do processo principal para a janela: o usuário pediu para salvar antes de fechar. */
  salvarEFechar: "tome:salvar-e-fechar",
} as const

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
  estado(sujo: boolean): void
  fechar(): void
  aoPedirSalvarEFechar(fn: () => void): void
}
