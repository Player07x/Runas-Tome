/** Ícones de traço da faixa (24 × 24, na cor do texto). Decorativos: o nome fica no botão (`aria-label`). */
const CAMINHOS = {
  esquerda: "M4 6h16M4 10h10M4 14h16M4 18h10",
  centro: "M4 6h16M7 10h10M4 14h16M7 18h10",
  direita: "M4 6h16M10 10h10M4 14h16M10 18h10",
  justificado: "M4 6h16M4 10h16M4 14h16M4 18h16",
  marcadores: "M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01",
  numerada: "M10 7h10M10 12h10M10 17h10M4 5.5l1.5-1V9M3.8 14.2a1.3 1.3 0 0 1 2.4.6c0 .8-2.4 1.9-2.4 3h2.6",
  tarefas: "M10 7h10M10 12h10M10 17h10M3.5 6.5l1.3 1.3 2.4-2.6M4 11h3v3H4zM4 16h3v3H4z",
  recuar: "M11 6h9M11 12h9M11 18h9M4 9l3 3-3 3",
  desrecuar: "M11 6h9M11 12h9M11 18h9M7 9l-3 3 3 3",
  localizar: "M10.5 4.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM15 15l5 5",
  codigo: "M9 7l-5 5 5 5M15 7l5 5-5 5",
  inspetor: "M4 4h16v16H4zM14 4v16M16.5 8h1.5M16.5 12h1.5",
  salvar: "M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6",
  menos: "M5 12h14",
  mais: "M12 5v14M5 12h14",
  abaixo: "M7 10l5 5 5-5",
  acima: "M7 14l5-5 5 5",
  fechar: "M6 6l12 12M18 6L6 18",
  ficha: "M7 4h10a2 2 0 0 1 2 2v13l-3-2-3 2-3-2-3 2V6a2 2 0 0 1 2-2zM9 9h6M9 13h6",
  fonte: "M4 19l5-14h1l5 14M6.2 13.5h6.6M16 19v-6.5a2.5 2.5 0 0 1 5 0V19M16 15.5h5",
  // Inserir e Layout
  tabela: "M4 5h16v14H4zM4 10h16M4 15h16M10 5v14M15 5v14",
  quebraPagina: "M6 3v5h12V3M6 21v-5h12v5M3 12h2.5M8.5 12h3M14.5 12h3M20.5 12H21",
  quebraColuna: "M4 5h6M4 9h6M4 13h6M4 17h3M14 5h6M14 9h6M14 13h6M14 17h6M9.5 20l2-2-2-2",
  quebraDireita: "M6 3v5h12V3M14 21v-5h4v5M3 12h2.5M8.5 12h3M14.5 12h3M20.5 12H21",
  quebraLinha: "M19 5v6a3 3 0 0 1-3 3H6M9.5 10.5L6 14l3.5 3.5",
  semQuebra: "M6 3v5h12V3M6 21v-5h12v5M9 10l6 4M15 10l-6 4",
  colunas1: "M6 4h12v16H6zM9 8h6M9 11.5h6M9 15h6",
  colunas2: "M4 4h7v16H4zM13 4h7v16h-7z",
  colunas3: "M3 4h4.5v16H3zM9.75 4h4.5v16h-4.5zM16.5 4H21v16h-4.5z",
  colunasMais: "M4 4h7v16H4zM13 4h7v7h-7zM16.5 14.5v6M13.5 17.5h6",
  estilos: "M3 19L8 5l5 14M5 14h6M15.5 13a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM18 11v8",
  tema: "M12 3a9 9 0 1 0 0 18c1 0 1.5-.7 1.5-1.5 0-1-.9-1.5-.9-2.5s.8-1.7 1.7-1.7H17a4 4 0 0 0 4-4C21 6.7 17 3 12 3zM7.5 11.5h.01M9.5 7.5h.01M14.5 7.5h.01",
  // Referências e Revisão
  nota: "M4 5h16M4 9h16M4 13h8M4 19h7M16 15l2-1.5V20",
  irNota: "M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14",
  voltarChamada: "M12 20V9M7.5 13.5L12 9l4.5 4.5M5 4h14",
  sumario: "M4 6h9M4 11h9M4 16h9M17 6h3M17 11h3M17 16h3",
  referencia: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  ancora: "M12 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM12 8v13M5 13a7 7 0 0 0 14 0M8.5 11.5h7",
  substituir: "M4 7.5h12M13 4.5l3 3-3 3M20 16.5H8M11 13.5l-3 3 3 3",
  limpar: "M4 16l8-8 6 6-4 4H8zM9 11l6 6M13 21h8",
  // Tabela
  linhaAcima: "M4 11h16v9H4zM4 15.5h16M12 3v5M9.5 5.5h5",
  linhaAbaixo: "M4 4h16v9H4zM4 8.5h16M12 16v5M9.5 18.5h5",
  colunaEsquerda: "M11 4h9v16h-9zM15.5 4v16M3 12h5M5.5 9.5v5",
  colunaDireita: "M4 4h9v16H4zM8.5 4v16M16 12h5M18.5 9.5v5",
  excluir: "M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10.5 11v5.5M13.5 11v5.5",
  mesclar: "M4 5v14M20 5v14M7 12h3.5M13.5 12H17M9 9.5l2.5 2.5L9 14.5M15 9.5L12.5 12l2.5 2.5",
  dividir: "M4 5h16v14H4zM12 5v14",
  // Capítulos (app)
  lapis: "M4 20l4.5-1L19 8.5 15.5 5 5 15.5zM13.5 7l3.5 3.5",
  subir: "M12 19V5M6.5 10.5L12 5l5.5 5.5",
  descer: "M12 5v14M6.5 13.5L12 19l5.5-5.5",
  concluida: "M4 12.5l5 5L20 6.5",
} as const

export type NomeIcone = keyof typeof CAMINHOS

export function Icone({ nome }: { nome: NomeIcone }) {
  return <svg className="tome-icone" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={CAMINHOS[nome]} /></svg>
}
