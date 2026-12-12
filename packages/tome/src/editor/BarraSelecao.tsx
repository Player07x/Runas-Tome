import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react"
import { TextSelection, type Command } from "prosemirror-state"
import type { EditorView } from "prosemirror-view"
import { alternarMarca, limparFormatacao, MARCAS, type EstadoFormatacao } from "./formatacao"
import { Icone } from "./icones"
import { porNoPonto, segurar } from "./Menus"

const SINAL: Record<string, string> = { negrito: "B", italico: "I", sublinhado: "U", tachado: "S", destaque: "ab" }
const ALTURA = 44

/**
 * A barra que aparece sobre o texto selecionado, como no Runas-Codex: os formatos do dia a dia sem ir à faixa.
 * Aparece quando se solta o mouse ou se seleciona pelo teclado; Alt+F10 leva o foco até ela, as setas andam e Esc
 * volta ao texto.
 */
export function BarraSelecao({ editor, formato, executar }: {
  editor: RefObject<{ view: EditorView } | null>
  formato: EstadoFormatacao | null
  executar: (comando: Command, focar?: boolean) => void
}) {
  const [lugar, setLugar] = useState<{ x: number; y: number } | null>(null)
  const barra = useRef<HTMLDivElement>(null)
  const arrastando = useRef(false)
  useEffect(() => {
    let quadro = 0
    const medir = () => {
      cancelAnimationFrame(quadro)
      quadro = requestAnimationFrame(() => {
        const view = editor.current?.view
        const naBarra = !!barra.current?.contains(document.activeElement)
        if (naBarra) return
        const s = document.getSelection()
        if (!view || arrastando.current || !view.hasFocus() || !(view.state.selection instanceof TextSelection) ||
          view.state.selection.empty || !s?.rangeCount || s.isCollapsed) { setLugar(null); return }
        const raiz = view.dom.closest(".runas-tome")
        const retangulos = [...s.getRangeAt(0).getClientRects()].filter(r => r.width > 1 && r.height > 1)
        if (!raiz || !retangulos.length) { setLugar(null); return }
        const base = raiz.getBoundingClientRect()
        const teto = Math.max(0, raiz.querySelector(":scope > .tome-faixa")?.getBoundingClientRect().bottom ?? base.top)
        const chao = Math.min(innerHeight, raiz.querySelector(":scope > .tome-status")?.getBoundingClientRect().top ?? innerHeight)
        const primeiro = retangulos[0], ultimo = retangulos[retangulos.length - 1]
        const acima = primeiro.top - ALTURA - 6 >= teto
        const linha = acima ? primeiro : ultimo
        const y = acima ? primeiro.top - ALTURA - 6 : ultimo.bottom + 6
        if (linha.bottom < teto || linha.top > chao || y + ALTURA > chao) { setLugar(null); return }
        const centro = Math.min(Math.max(linha.left + Math.min(linha.width, 480) / 2, base.left + 170), Math.max(base.left + 170, base.right - 170))
        setLugar({ x: centro, y })
      })
    }
    const apertou = (e: PointerEvent) => {
      if (editor.current?.view.dom.contains(e.target as Node)) { arrastando.current = true; setLugar(null) }
    }
    const soltou = () => { if (arrastando.current) { arrastando.current = false; medir() } }
    const atalho = (e: globalThis.KeyboardEvent) => {
      if (!e.altKey || e.key !== "F10" || !barra.current) return
      e.preventDefault()
      barra.current.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus()
    }
    document.addEventListener("selectionchange", medir)
    document.addEventListener("scroll", medir, true)
    document.addEventListener("focusin", medir)
    document.addEventListener("pointerdown", apertou, true)
    document.addEventListener("pointerup", soltou, true)
    document.addEventListener("keydown", atalho, true)
    addEventListener("resize", medir)
    return () => {
      cancelAnimationFrame(quadro)
      document.removeEventListener("selectionchange", medir)
      document.removeEventListener("scroll", medir, true)
      document.removeEventListener("focusin", medir)
      document.removeEventListener("pointerdown", apertou, true)
      document.removeEventListener("pointerup", soltou, true)
      document.removeEventListener("keydown", atalho, true)
      removeEventListener("resize", medir)
    }
  }, [editor])
  useLayoutEffect(() => { if (lugar && barra.current) porNoPonto(barra.current, lugar.x, lugar.y, true) }, [lugar, formato])
  if (!lugar || !formato?.permiteMarcas) return null
  function teclas(e: KeyboardEvent<HTMLDivElement>) {
    const itens = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")]
    const i = itens.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === "Escape") { e.preventDefault(); editor.current?.view.focus() }
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault()
      itens[(i + (e.key === "ArrowRight" ? 1 : -1) + itens.length) % itens.length]?.focus()
    }
  }
  return <div ref={barra} className="tome-barra-selecao" role="toolbar" aria-label="Formatar a seleção (Alt+F10)"
    style={{ visibility: "hidden" }} onMouseDown={segurar} onKeyDown={teclas}>
    {MARCAS.map(({ nome, rotulo }, i) => <button key={nome} type="button" data-tome-formato={nome} aria-label={rotulo} title={rotulo}
      aria-pressed={formato.marcas[i]} tabIndex={i === 0 ? 0 : -1} onClick={() => executar(alternarMarca(nome))}>
      {nome === "codigo" ? <Icone nome="codigo" /> : SINAL[nome]}</button>)}
    <span className="tome-separador" aria-hidden="true" />
    <button type="button" aria-label="Limpar formatação" title="Limpar formatação" tabIndex={-1} onClick={() => executar(limparFormatacao)}><Icone nome="limpar" /></button>
  </div>
}
