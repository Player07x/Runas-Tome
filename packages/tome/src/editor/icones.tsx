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
} as const

export type NomeIcone = keyof typeof CAMINHOS

export function Icone({ nome }: { nome: NomeIcone }) {
  return <svg className="tome-icone" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={CAMINHOS[nome]} /></svg>
}
