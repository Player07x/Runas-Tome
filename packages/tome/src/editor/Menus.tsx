import { Children, Fragment, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react"
import { Icone, type NomeIcone } from "./icones"

/** O clique num botão da faixa não tira o foco (nem a seleção) do editor. */
export const segurar = (e: MouseEvent) => { if (e.button === 0) e.preventDefault() }

type Botao = { rotulo: string; icone: NomeIcone; dica?: string; desativado?: boolean; pressionado?: boolean | "mixed"; onClick(): void }

/**
 * Põe um elemento `position: fixed` no ponto `x`, `y` da janela. Mede onde o (0, 0) dele cai de fato: um ancestral com
 * `transform`, `filter` ou `contain` (no anfitrião) muda a referência do fixo, e assim o lugar não depende disso.
 */
export function porNoPonto(el: HTMLElement, x: number, y: number, centrar = false) {
  el.style.left = "0px"
  el.style.top = "0px"
  const zero = el.getBoundingClientRect()
  const largura = zero.width, altura = zero.height
  let esquerda = centrar ? x - largura / 2 : x
  esquerda = Math.max(4, Math.min(esquerda, innerWidth - largura - 4))
  const topo = Math.max(4, Math.min(y, innerHeight - altura - 4))
  el.style.left = esquerda - zero.left + "px"
  el.style.top = topo - zero.top + "px"
  el.style.visibility = ""
}

/** Botão grande da faixa, como no Word: ícone em cima e o nome embaixo. */
export function BotaoGrande({ rotulo, icone, dica, desativado, pressionado, onClick }: Botao) {
  return <button type="button" className="tome-grande" title={dica} disabled={desativado} aria-pressed={pressionado}
    onMouseDown={segurar} onClick={onClick}><Icone nome={icone} /><span>{rotulo}</span></button>
}

/** Botão pequeno com ícone e nome ao lado (a faixa da Tabela). */
export function BotaoPequeno({ rotulo, icone, dica, desativado, pressionado, onClick, so }: Botao & { so?: boolean }) {
  return <button type="button" className={so ? "tome-icone-so" : "tome-pequeno"} title={dica ?? (so ? rotulo : undefined)} aria-label={so ? rotulo : undefined}
    disabled={desativado} aria-pressed={pressionado} onMouseDown={segurar} onClick={onClick}><Icone nome={icone} />{!so && <span>{rotulo}</span>}</button>
}

type SuspensoProps = {
  rotulo: string
  icone?: NomeIcone
  /** Botão grande (ícone em cima), pequeno (ícone e nome) ou só o ícone. */
  forma?: "grande" | "pequeno" | "icone"
  /** `menu`: itens com setas; `dialog`: um formulário pequeno. */
  papel?: "menu" | "dialog"
  desativado?: boolean
  dica?: string
  /** O nome para o leitor de tela, quando o texto do botão sozinho não diz o que ele é ("Corpo" → "Estilo: Corpo"). */
  nome?: string
  /** O que vem antes do rótulo no botão (o ¶ da galeria de estilos). */
  antes?: ReactNode
  classe?: string
  children: (fechar: () => void) => ReactNode
}

/**
 * Menu ou painel que abre embaixo do botão. Esc fecha e volta ao botão; clicar fora ou rolar a página fecha. No menu,
 * as setas, Home e End andam pelos itens.
 */
export function Suspenso({ rotulo, icone, forma = "grande", papel = "menu", desativado, dica, nome, antes, classe: extra, children }: SuspensoProps) {
  const [aberto, setAberto] = useState(false)
  const botao = useRef<HTMLButtonElement>(null), caixa = useRef<HTMLDivElement>(null)
  const id = useId()
  const fechar = (voltar = true) => {
    setAberto(false)
    if (voltar) botao.current?.focus()
  }
  useLayoutEffect(() => {
    if (!aberto || !botao.current || !caixa.current) return
    const r = botao.current.getBoundingClientRect()
    porNoPonto(caixa.current, r.left, r.bottom + 4)
  }, [aberto])
  useEffect(() => {
    if (!aberto) return
    const fora = (e: Event) => {
      const alvo = e.target as Node
      if (!caixa.current?.contains(alvo) && !botao.current?.contains(alvo)) fechar(false)
    }
    const rolou = (e: Event) => { if (!(e.target instanceof Node && caixa.current?.contains(e.target))) fechar(false) }
    document.addEventListener("pointerdown", fora, true)
    document.addEventListener("scroll", rolou, true)
    addEventListener("resize", rolou)
    const quadro = requestAnimationFrame(() => {
      const alvo = papel === "menu" ? "[role^=menuitem]:not(:disabled)" : "button:not([tabindex='-1']):not(:disabled), input, select, textarea"
      caixa.current?.querySelector<HTMLElement>(alvo)?.focus()
    })
    return () => {
      document.removeEventListener("pointerdown", fora, true)
      document.removeEventListener("scroll", rolou, true)
      removeEventListener("resize", rolou)
      cancelAnimationFrame(quadro)
    }
  }, [aberto, papel])
  function teclas(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fechar(); return }
    if (papel !== "menu") return
    if (e.key === "Tab") { fechar(false); return }
    const itens = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("[role^=menuitem]:not(:disabled)")]
    const i = itens.indexOf(document.activeElement as HTMLButtonElement)
    const destino = e.key === "ArrowDown" ? (i + 1) % itens.length : e.key === "ArrowUp" ? (i - 1 + itens.length) % itens.length :
      e.key === "Home" ? 0 : e.key === "End" ? itens.length - 1 : null
    if (destino === null) return
    e.preventDefault()
    itens[destino]?.focus()
  }
  const classe = forma === "grande" ? "tome-grande" : forma === "pequeno" ? "tome-pequeno" : "tome-icone-so"
  return <>
    <button ref={botao} type="button" className={classe + " tome-abre" + (extra ? " " + extra : "")} aria-haspopup={papel} aria-expanded={aberto}
      aria-controls={aberto ? id : undefined} aria-label={nome ?? (forma === "icone" ? rotulo : undefined)} title={dica ?? (forma === "icone" ? rotulo : undefined)}
      disabled={desativado} onMouseDown={segurar} onClick={() => aberto ? fechar() : setAberto(true)}
      onKeyDown={e => { if (e.key === "ArrowDown" && !aberto) { e.preventDefault(); setAberto(true) } }}>
      {antes}{icone && <Icone nome={icone} />}{forma !== "icone" && <span className="tome-rotulo">{rotulo}</span>}<Icone nome="abaixo" />
    </button>
    {aberto && <div ref={caixa} id={id} role={papel} aria-label={rotulo} className={papel === "menu" ? "tome-suspenso tome-menu" : "tome-suspenso tome-dialogo"}
      style={{ visibility: "hidden" }} onKeyDown={teclas}>
      {children(() => fechar())}
    </div>}
  </>
}

/** Item de menu; com `marcado`, um item de escolha única (`menuitemradio`). */
export function ItemMenu({ rotulo, icone, marcado, desativado, detalhe, onClick }: {
  rotulo: string; icone?: NomeIcone; marcado?: boolean; desativado?: boolean; detalhe?: string; onClick(): void
}) {
  return <button type="button" role={marcado === undefined ? "menuitem" : "menuitemradio"} aria-checked={marcado}
    disabled={desativado} onMouseDown={segurar} onClick={onClick}>
    {icone ? <Icone nome={icone} /> : <span className="tome-icone" aria-hidden="true" />}
    <span className="tome-item-texto"><span>{rotulo}</span>{detalhe && <span className="tome-item-detalhe">{detalhe}</span>}</span>
    {marcado && <Icone nome="concluida" />}
  </button>
}

export const SeparadorMenu = () => <div role="separator" className="tome-menu-separador" />

/**
 * Um grupo da linha de ferramentas. `prioridade`: 1 é o que fica até o fim; quando falta espaço, os grupos de número
 * maior vão inteiros para o menu "Mais" (regra 5 do AGENTS.md), nunca pela metade.
 */
export type GrupoFaixa = { id: string; nome: string; prioridade: number; conteudo: ReactNode }

/** O que sobra entre os grupos visíveis: o separador de 1 px com 6 px de cada lado. */
const ENTRE_GRUPOS = 13

/**
 * A linha de ferramentas (44 px) que nunca quebra. Mede cada grupo quando ele aparece e guarda a largura; com a linha
 * estreita, tira os grupos de prioridade menor, que passam a morar no "Mais".
 */
export function LinhaFerramentas({ grupos, inicio, fim, rotulo, id }: {
  grupos: GrupoFaixa[]; inicio?: ReactNode; fim?: ReactNode; rotulo: string; id?: string
}) {
  const linha = useRef<HTMLDivElement>(null)
  const larguras = useRef(new Map<string, number>())
  const [fora, setFora] = useState<readonly string[]>([])
  const calcular = () => {
    const el = linha.current
    if (!el) return
    for (const g of el.querySelectorAll<HTMLElement>(":scope > .tome-grupos > [data-grupo]")) {
      larguras.current.set(g.dataset.grupo!, g.getBoundingClientRect().width + (g.previousElementSibling ? 0 : ENTRE_GRUPOS))
    }
    const fixos = [...el.querySelectorAll<HTMLElement>(":scope > [data-fixo]")].reduce((s, f) => s + f.getBoundingClientRect().width, 0)
    const cs = getComputedStyle(el)
    const total = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0) - fixos -
      (parseFloat(cs.columnGap) || 0) * 3
    const ordem = [...grupos].sort((a, b) => a.prioridade - b.prioridade)
    // Sem largura conhecida, o grupo aparece uma vez para ser medido (a linha corta o que passa, antes da pintura).
    const caber = (disponivel: number) => {
      const saem: string[] = []
      let usado = 0
      for (const g of ordem) {
        const w = larguras.current.get(g.id)
        if (w === undefined) continue
        if (saem.length || usado + w > disponivel) saem.push(g.id)
        else usado += w
      }
      return saem
    }
    let saem = caber(total)
    // Com algo no "Mais", o botão dele também ocupa a linha.
    if (saem.length) saem = caber(total - LARGURA_MAIS)
    setFora(atual => atual.length === saem.length && atual.every((g, i) => g === saem[i]) ? atual : saem)
  }
  useLayoutEffect(calcular)
  useEffect(() => {
    const el = linha.current
    if (!el) return
    const ro = new ResizeObserver(() => calcular())
    ro.observe(el)
    for (const g of el.querySelectorAll(":scope > .tome-grupos > [data-grupo]")) ro.observe(g)
    return () => ro.disconnect()
  })
  const visiveis = grupos.filter(g => !fora.includes(g.id)), escondidos = grupos.filter(g => fora.includes(g.id))
  return <div ref={linha} id={id} className="tome-ferramentas" role="toolbar" aria-label={rotulo}>
    {inicio && <div className="tome-ferramentas-ponta" data-fixo="">{inicio}</div>}
    <div className="tome-grupos">
      {visiveis.map(g => <div key={g.id} className="tome-grupo-faixa" data-grupo={g.id} role="group" aria-label={g.nome}>{g.conteudo}</div>)}
    </div>
    {escondidos.length > 0 && <div className="tome-ferramentas-mais">
      <Suspenso rotulo="Mais" forma="pequeno" papel="dialog" dica="O que não cabe na linha">
        {() => <div className="tome-mais">
          {escondidos.map(g => <div key={g.id} className="tome-mais-grupo" role="group" aria-label={g.nome}>
            <div className="tome-mais-titulo" aria-hidden="true">{g.nome}</div>
            <div className="tome-grupo-faixa" data-no-mais="">{g.conteudo}</div>
          </div>)}
        </div>}
      </Suspenso>
    </div>}
    <span className="tome-ferramentas-vao" />
    {fim && <div className="tome-ferramentas-ponta" data-fixo="">{fim}</div>}
  </div>
}
const LARGURA_MAIS = 76

/** Um separador da linha de ferramentas: `dividir` parte a linha nele. */
export const Separador = () => <span className="tome-separador" aria-hidden="true" />

/**
 * Parte uma linha de ferramentas antiga (um fragmento com separadores) em grupos da `LinhaFerramentas`. `grupos` dá o
 * nome e a prioridade de cada parte, na ordem; as que sobram ficam com a prioridade da posição.
 */
export function dividir(prefixo: string, linha: ReactNode, grupos: readonly (readonly [nome: string, prioridade: number])[]): GrupoFaixa[] {
  const partes: ReactNode[][] = [[]]
  const percorrer = (n: ReactNode) => Children.forEach(n, filho => {
    if (isValidElement(filho) && filho.type === Fragment) percorrer((filho.props as { children?: ReactNode }).children)
    else if (isValidElement(filho) && (filho.type === Separador ||
      filho.type === "span" && (filho.props as { className?: string }).className === "tome-separador")) partes.push([])
    else if (filho !== null && filho !== undefined && typeof filho !== "boolean" && filho !== "") partes.at(-1)!.push(filho)
  })
  percorrer(linha)
  return partes.filter(p => p.length).map((p, i) => ({
    id: prefixo + "-" + i, nome: grupos[i]?.[0] ?? prefixo, prioridade: grupos[i]?.[1] ?? i + 1,
    conteudo: p.map((x, j) => <Fragment key={j}>{x}</Fragment>),
  }))
}
