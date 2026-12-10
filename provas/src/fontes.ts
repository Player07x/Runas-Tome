// As fontes livres (OFL) que o Codex usa nos livros, nos mesmos pacotes e versões.
import "@fontsource/eb-garamond/latin-400.css"
import "@fontsource/eb-garamond/latin-400-italic.css"
import "@fontsource/eb-garamond/latin-700.css"
import "@fontsource/eb-garamond/latin-700-italic.css"
import "@fontsource/crimson-pro/latin-400.css"
import "@fontsource/crimson-pro/latin-400-italic.css"
import "@fontsource/crimson-pro/latin-700.css"
import "@fontsource/libre-baskerville/latin-400.css"
import "@fontsource/source-serif-4/latin-400.css"
import "@fontsource/alegreya/latin-400.css"
import "@fontsource/playfair-display/latin-400.css"
import "@fontsource/geist/latin-400.css"
import "@fontsource/atkinson-hyperlegible-next/latin-400.css"
import "@fontsource/cinzel/latin-400.css"

import type { Run } from "./texto"

export type Fonte = { nome: string; familia: string; tamanho: number; rica: boolean }

export const FONTES: Fonte[] = [
  { nome: "EB Garamond", familia: '"EB Garamond"', tamanho: 14, rica: true },
  { nome: "Crimson Pro", familia: '"Crimson Pro"', tamanho: 14, rica: true },
  { nome: "Libre Baskerville", familia: '"Libre Baskerville"', tamanho: 13, rica: false },
  { nome: "Source Serif 4", familia: '"Source Serif 4"', tamanho: 13, rica: false },
  { nome: "Alegreya", familia: '"Alegreya"', tamanho: 14, rica: false },
  { nome: "Playfair Display", familia: '"Playfair Display"', tamanho: 13, rica: false },
  { nome: "Geist", familia: '"Geist"', tamanho: 13, rica: false },
  { nome: "Atkinson Hyperlegible Next", familia: '"Atkinson Hyperlegible Next"', tamanho: 13, rica: false },
  { nome: "Cinzel", familia: '"Cinzel"', tamanho: 16, rica: false },
]

/** A fonte no formato do canvas e do CSS (`font:`), para um trecho. */
export const fonteCss = (f: Fonte, r?: Run): string =>
  `${r?.italico ? "italic " : ""}${r?.negrito ? 700 : 400} ${f.tamanho}px ${f.familia}`

/** Espera todas as variantes usadas estarem carregadas (o canvas só mede certo com a fonte pronta). */
export async function carregar(): Promise<void> {
  const pedidos: string[] = []
  for (const f of FONTES) {
    pedidos.push(fonteCss(f))
    if (f.rica) pedidos.push(fonteCss(f, { texto: "", italico: true }), fonteCss(f, { texto: "", negrito: true }), fonteCss(f, { texto: "", negrito: true, italico: true }))
  }
  await Promise.all(pedidos.map(p => document.fonts.load(p, "Ação çãõ")))
  await document.fonts.ready
}
