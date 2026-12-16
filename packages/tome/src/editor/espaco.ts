import { createContext } from "react"

/**
 * A largura (px, sem zoom) que o editor tem para as páginas. Os capítulos pintados em volta do editor (documento
 * inteiro) compõem as páginas com a mesma largura, senão um clique no pintado cairia em outro ponto no editor. Fora do
 * editor, `null`: a página do livro inteira.
 */
export const EspacoDasPaginas = createContext<number | null>(null)
