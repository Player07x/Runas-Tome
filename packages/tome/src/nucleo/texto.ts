/**
 * O texto de cada bloco, como o auxiliar o vê. A formatação se prende a ele por posição e por citação.
 *
 * Dentro de um bloco de texto do ProseMirror, cada caractere ocupa uma posição e cada átomo (imagem, fórmula, nota)
 * ocupa uma. Aqui cada átomo vira um caractere (`￼`, e a quebra de linha vira `\n`), então a posição no texto é a
 * posição no bloco: o auxiliar não precisa converter nada.
 */
import type { Node } from "prosemirror-model"

export const ATOMO = "￼"

export function textoDoBloco(bloco: Node): string {
  let s = ""
  bloco.forEach(f => {
    if (f.isText) s += f.text
    else s += f.type.name === "quebra" ? "\n" : ATOMO
  })
  return s
}

/** Os blocos de texto do documento, na ordem de leitura (inclusive dentro de listas, citações, caixas e tabelas). */
export function blocosDeTexto(doc: Node): Node[] {
  const out: Node[] = []
  doc.descendants(no => {
    if (no.isTextblock) { out.push(no); return false }
    return true
  })
  return out
}

/** FNV-1a de 32 bits: basta para saber se dois blocos têm o mesmo texto. */
export function fnv(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return h
}

export const hash = (s: string): string => fnv(s).toString(16).padStart(8, "0")
