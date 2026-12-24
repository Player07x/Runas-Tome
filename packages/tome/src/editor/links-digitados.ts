import { Plugin, type EditorState, type Transaction } from "prosemirror-state"

/**
 * `[[Nota]]` e `![[Nota]]` digitados, como no Obsidian (fase 5): ao fechar os colchetes, `[[alvo]]` e
 * `[[alvo|texto]]` viram link do cofre, `[[#Título]]` vira referência cruzada e `![[alvo]]` vira inclusão da nota.
 * O que o Tome já faria ao ler o mesmo `.md`. Desfazer (Ctrl+Z) volta ao texto digitado.
 */
const DIGITADO = /(!?)\[\[([^[\]\n|]+)(?:\|([^[\]\n]*))?\]$/

/**
 * A troca de `[[…]` + o `]` que fecha; null quando o texto não fecha um link. `texto` é o que entra de uma vez (uma
 * letra, ou um trecho inteiro, como no teclado virtual e no ditado), e só conta quando termina no `]`.
 */
export function trocarLinkDigitado(estado: EditorState, de: number, ate: number, texto: string): Transaction | null {
  if (!texto.endsWith("]")) return null
  const $de = estado.doc.resolve(de)
  if (!$de.parent.inlineContent || $de.parent.type.spec.code || !$de.sameParent(estado.doc.resolve(ate))) return null
  const digitado = texto.slice(0, -1)
  const antes = $de.parent.textBetween(Math.max(0, $de.parentOffset - 500), $de.parentOffset, null, "\ufffc") + digitado
  const achado = DIGITADO.exec(antes)
  if (!achado) return null
  const [inteiro, exclamacao, alvoBruto, apelido] = achado
  const alvo = alvoBruto!.trim()
  if (!alvo) return null
  const inicio = de - (inteiro!.length - digitado.length)
  // Dentro de código ou de outro link, o texto fica como está.
  const { nodes: n, marks: m } = estado.schema
  let bloqueado = false
  if (inicio < de) estado.doc.nodesBetween(inicio, de, no => { if (no.marks.some(mk => mk.type === m.codigo || mk.type === m.link || mk.type === m.link_cofre)) bloqueado = true })
  if (bloqueado) return null
  const tr = estado.tr
  if (exclamacao) {
    if (!n.inclusao) return null
    // Imagem (`![[foto.png]]`) o Tome lê como imagem: fica para o fluxo de imagens.
    if (/\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(alvo)) return null
    tr.replaceWith(inicio, ate, n.inclusao.create({ alvo: apelido === undefined ? alvo : `${alvo}|${apelido}` }))
  } else if (apelido === undefined && /^#\^?[^#\s^]/.test(alvo) && n.referencia) {
    tr.replaceWith(inicio, ate, n.referencia.create({ alvo }))
  } else {
    const mostrado = apelido?.trim() || alvo
    const marcas = $de.marks().filter(mk => mk.type !== m.link_cofre)
    tr.replaceWith(inicio, ate, estado.schema.text(mostrado, [...marcas, m.link_cofre!.create({ alvo })]))
    tr.setStoredMarks(marcas)
  }
  return tr.scrollIntoView()
}

export function pluginLinksDigitados(): Plugin {
  return new Plugin({
    props: {
      handleTextInput(view, de, ate, texto) {
        const tr = trocarLinkDigitado(view.state, de, ate, texto)
        if (!tr) return false
        view.dispatch(tr)
        return true
      },
    },
  })
}
