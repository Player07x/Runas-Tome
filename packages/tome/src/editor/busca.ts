import { closeHistory } from "prosemirror-history"
import type { Node } from "prosemirror-model"
import type { EditorState } from "prosemirror-state"

export type OpcoesBusca = { maiusculas?: boolean; palavraInteira?: boolean }
export type Ocorrencia = { de: number; ate: number; texto: string }

export function localizar(doc: Node, termo: string, opcoes: OpcoesBusca = {}): Ocorrencia[] {
  if (!termo) return []
  const literal = termo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const palavra = "[\\p{L}\\p{M}\\p{N}\\p{Pc}]"
  const padrao = new RegExp(opcoes.palavraInteira ? "(?<!" + palavra + ")" + literal + "(?!" + palavra + ")" : literal,
    opcoes.maiusculas ? "gu" : "giu")
  const lugares: Ocorrencia[] = []
  doc.descendants((no, pos) => {
    if (!no.isTextblock) return
    let trecho = "", base = pos + 1
    const registrar = () => {
      for (const achou of trecho.matchAll(padrao)) {
        const de = base + achou.index
        lugares.push({ de, ate: de + achou[0].length, texto: achou[0] })
      }
    }
    no.forEach((filho, offset) => {
      if (filho.isText) trecho += filho.text
      else {
        registrar()
        trecho = ""
        base = pos + 1 + offset + filho.nodeSize
      }
    })
    registrar()
    return false
  })
  return lugares
}

export function substituirOcorrencias(estado: EditorState, lugares: readonly Ocorrencia[], texto: string) {
  const tr = closeHistory(estado.tr)
  // Do fim para o começo, cada posição ainda pertence ao documento original.
  for (const p of [...lugares].reverse()) {
    if (p.texto === texto) continue
    if (texto) {
      const marcas = estado.doc.resolve(p.de).nodeAfter?.marks
      tr.replaceWith(p.de, p.ate, estado.schema.text(texto, marcas))
    } else tr.delete(p.de, p.ate)
  }
  return tr
}

/**
 * Onde está, no texto de um parágrafo, a palavra do corretor (`palavra`) que toca o cursor (`cursor`, contado no
 * mesmo texto). O corretor do Chromium marca só um pedaço quando a palavra tem hífen ou apóstrofo ("vindu" em
 * "bem-vindu"), por isso a palavra não é expandida até os separadores: vale a ocorrência que toca o cursor e não
 * está colada a outra letra. Sem ela, null.
 */
export function palavraEmVolta(texto: string, cursor: number, palavra: string): { de: number; ate: number } | null {
  if (!palavra) return null
  const letra = /[\p{L}\p{M}\p{N}]/u
  for (let i = texto.indexOf(palavra, Math.max(0, cursor - palavra.length)); i >= 0 && i <= cursor; i = texto.indexOf(palavra, i + 1)) {
    const antes = i > 0 ? texto[i - 1]! : "", depois = texto[i + palavra.length] ?? ""
    if (letra.test(antes) || letra.test(depois)) continue
    return { de: i, ate: i + palavra.length }
  }
  return null
}
