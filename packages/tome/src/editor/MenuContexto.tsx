import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react"
import type { Command } from "prosemirror-state"
import { catalogoEstilos, type EstilosDocumento } from "../nucleo/estilos"
import { quebraDeSecao } from "./colunas"
import { aplicarEstiloParagrafo } from "./estilos"
import type { EstadoFormatacao } from "./formatacao"
import { porNoPonto, segurar } from "./Menus"
import { inserirQuebraDe } from "./quebras"
import { apagarColuna, apagarLinha, inserirColunaDireita, inserirColunaEsquerda, inserirLinhaAbaixo, inserirLinhaAcima, mesclarCelulas } from "./tabelas"

/** Um item do menu de contexto; "-" é a linha entre os grupos. Com `sub`, o item abre outro menu ao lado. */
export type ItemContexto = "-" | { rotulo: string; atalho?: string; fazer?: () => void; desativado?: boolean; marcado?: boolean; sub?: ItemContexto[] }

export type ContextoMenu = {
  formato: EstadoFormatacao | null
  /** Há algo selecionado (texto, imagem, células): sem isso, recortar e copiar ficam apagados. */
  temSelecao: boolean
  estilos: EstilosDocumento
  executar: (comando: Command, focar?: boolean) => boolean
  recortar: () => void
  copiar: () => void
  colar: (soTexto: boolean) => void
  inserirQuebraLinha: () => void
  /** A palavra errada sob o ponteiro, com as sugestões do corretor do anfitrião. */
  ortografia?: { palavra: string; sugestoes: readonly string[]; trocar: (nova: string) => void; adicionar: () => void } | null
}

/** O menu do botão direito: só o que vale onde está o cursor (na tabela, os comandos da tabela). */
export function itensDoContexto(c: ContextoMenu): ItemContexto[] {
  const f = c.formato, ex = (comando: Command) => () => { c.executar(comando, true) }
  const semSelecao = !c.temSelecao
  const o = c.ortografia
  const itens: ItemContexto[] = [
    ...o ? [
      ...o.sugestoes.map(s => ({ rotulo: s, fazer: () => o.trocar(s) })),
      ...o.sugestoes.length ? [] : [{ rotulo: "Sem sugestões", desativado: true }],
      { rotulo: `Adicionar “${o.palavra}” ao dicionário`, fazer: o.adicionar },
      "-" as const,
    ] : [],
    { rotulo: "Recortar", atalho: "Ctrl+X", fazer: c.recortar, desativado: semSelecao },
    { rotulo: "Copiar", atalho: "Ctrl+C", fazer: c.copiar, desativado: semSelecao },
    { rotulo: "Colar", atalho: "Ctrl+V", fazer: () => c.colar(false) },
    { rotulo: "Colar só o texto", atalho: "Ctrl+Shift+V", fazer: () => c.colar(true) },
    "-",
  ]
  if (f?.tabela) itens.push({ rotulo: "Tabela", sub: [
    { rotulo: "Inserir linha acima", fazer: ex(inserirLinhaAcima) },
    { rotulo: "Inserir linha abaixo", fazer: ex(inserirLinhaAbaixo) },
    { rotulo: "Inserir coluna à esquerda", fazer: ex(inserirColunaEsquerda) },
    { rotulo: "Inserir coluna à direita", fazer: ex(inserirColunaDireita) },
    "-",
    { rotulo: "Mesclar células", fazer: ex(mesclarCelulas) },
    "-",
    { rotulo: "Apagar linha", fazer: ex(apagarLinha) },
    { rotulo: "Apagar coluna", fazer: ex(apagarColuna) },
  ] })
  if (f && f.paragrafo.alinhamento !== undefined) itens.push({ rotulo: "Estilo do parágrafo", sub: catalogoEstilos(c.estilos, "paragrafo").map(e => ({
    rotulo: e.nome, marcado: f.estiloParagrafo === e.id, fazer: ex(aplicarEstiloParagrafo(e.id)),
  })) })
  if (f && f.quebra !== undefined) {
    itens.push("-", { rotulo: "Quebra", sub: [
      { rotulo: "Quebra de página", fazer: ex(inserirQuebraDe("pagina")) },
      { rotulo: "Quebra de coluna", fazer: ex(inserirQuebraDe("coluna")) },
      { rotulo: "Quebra para a página ímpar", fazer: ex(inserirQuebraDe("direita")) },
      { rotulo: "Quebra de linha", atalho: "Shift+Enter", fazer: c.inserirQuebraLinha },
      "-",
      { rotulo: "Seção na próxima página", fazer: ex(quebraDeSecao("pagina")) },
      { rotulo: "Seção na página ímpar", fazer: ex(quebraDeSecao("direita")) },
    ] })
  }
  while (itens.at(-1) === "-") itens.pop()
  return itens
}

type Props = { x: number; y: number; itens: readonly ItemContexto[]; fechar: () => void; rotulo?: string; nivel?: number; voltar?: () => void }

/**
 * Menu flutuante no ponto (x, y) da tela. As setas andam pelos itens, → ou Enter abrem o submenu, ← ou Esc voltam, e
 * qualquer clique fora fecha tudo. Ao fechar, o foco volta para onde estava (o texto).
 */
export function MenuDeContexto({ x, y, itens, fechar, rotulo = "Menu de contexto", nivel = 0, voltar }: Props) {
  const caixa = useRef<HTMLDivElement>(null)
  const [sub, setSub] = useState<{ indice: number; x: number; y: number } | null>(null)
  useLayoutEffect(() => { if (caixa.current) porNoPonto(caixa.current, x, y) }, [x, y])
  useEffect(() => {
    const antes = nivel === 0 && document.activeElement instanceof HTMLElement ? document.activeElement : null
    caixa.current?.querySelector<HTMLElement>("[role^=menuitem]:not(:disabled)")?.focus()
    if (nivel) return
    const fora = (e: Event) => { if (!(e.target as Element | null)?.closest?.(".tome-menu-contexto")) fechar() }
    const sair = () => fechar()
    document.addEventListener("pointerdown", fora, true)
    addEventListener("resize", sair)
    addEventListener("blur", sair)
    return () => {
      document.removeEventListener("pointerdown", fora, true)
      removeEventListener("resize", sair)
      removeEventListener("blur", sair)
      antes?.focus({ preventScroll: true })
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const abrirSub = (indice: number, botao: HTMLElement) => {
    const r = botao.getBoundingClientRect()
    setSub({ indice, x: r.right + 2, y: r.top - 5 })
  }
  function teclas(e: KeyboardEvent<HTMLDivElement>) {
    if (e.target instanceof Node && !caixa.current?.contains(e.target)) return
    const botoes = [...caixa.current!.querySelectorAll<HTMLButtonElement>(":scope > [role^=menuitem]:not(:disabled)")]
    const i = botoes.indexOf(document.activeElement as HTMLButtonElement)
    const ir = (n: number) => { e.preventDefault(); botoes[(n + botoes.length) % botoes.length]?.focus() }
    if (e.key === "ArrowDown") ir(i + 1)
    else if (e.key === "ArrowUp") ir(i - 1)
    else if (e.key === "Home") ir(0)
    else if (e.key === "End") ir(botoes.length - 1)
    else if (e.key === "Escape" || e.key === "ArrowLeft" && voltar) { e.preventDefault(); e.stopPropagation(); (voltar ?? fechar)() }
    else if (e.key === "ArrowRight" && botoes[i]?.dataset.indice && botoes[i].getAttribute("aria-haspopup")) {
      e.preventDefault()
      abrirSub(Number(botoes[i].dataset.indice), botoes[i])
    } else if (e.key === "Tab") { e.preventDefault(); fechar() }
  }
  const aberto = sub ? itens[sub.indice] : null
  return <>
    <div ref={caixa} className="tome-suspenso tome-menu tome-menu-contexto" role="menu" aria-label={rotulo} onKeyDown={teclas}
      onContextMenu={e => e.preventDefault()}>
      {itens.map((item, i) => item === "-"
        ? <div key={i} role="separator" className="tome-menu-separador" />
        : <button key={i} type="button" role={item.marcado === undefined ? "menuitem" : "menuitemradio"} aria-checked={item.marcado}
          aria-haspopup={item.sub ? "menu" : undefined} aria-expanded={item.sub ? sub?.indice === i : undefined}
          data-indice={i} disabled={item.desativado} onMouseDown={segurar}
          onPointerEnter={e => { if (item.sub) abrirSub(i, e.currentTarget); else if (sub) setSub(null) }}
          onClick={e => {
            if (item.sub) { abrirSub(i, e.currentTarget); return }
            fechar()
            // Depois de fechar, com o foco de volta no texto: recortar e colar valem para onde está o cursor.
            requestAnimationFrame(() => item.fazer?.())
          }}>
          <span className="tome-item-texto">{item.rotulo}</span>
          {item.marcado && <span className="tome-item-marca" aria-hidden="true">✓</span>}
          {item.atalho && <kbd>{item.atalho}</kbd>}
          {item.sub && <span className="tome-item-seta" aria-hidden="true">›</span>}
        </button>)}
    </div>
    {aberto && aberto !== "-" && aberto.sub && <MenuDeContexto key={sub!.indice} x={sub!.x} y={sub!.y} itens={aberto.sub} rotulo={aberto.rotulo}
      nivel={nivel + 1} fechar={fechar} voltar={() => {
        const indice = sub!.indice
        setSub(null)
        caixa.current?.querySelector<HTMLElement>(`[data-indice="${indice}"]`)?.focus()
      }} />}
  </>
}
