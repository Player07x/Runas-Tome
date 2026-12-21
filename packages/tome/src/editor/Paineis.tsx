import { useEffect, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react"
import { Icone, type NomeIcone } from "./icones"

/** As larguras dos painéis (regra 8 do AGENTS.md): capítulos 248 e inspetor 300, de 200 a 420 px, múltiplos de 4. */
export const LARGURA = { capitulos: 248, direito: 300, min: 200, max: 420 } as const
const CHAVE = "runas-tome:paineis"
type Larguras = { capitulos: number; direito: number }
const naGrade = (n: number) => Math.min(LARGURA.max, Math.max(LARGURA.min, Math.round(n / 4) * 4))

function guardadas(): Larguras {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(CHAVE) ?? "null") as Partial<Larguras> | null
    return {
      capitulos: typeof v?.capitulos === "number" ? naGrade(v.capitulos) : LARGURA.capitulos,
      direito: typeof v?.direito === "number" ? naGrade(v.direito) : LARGURA.direito,
    }
  } catch { return { capitulos: LARGURA.capitulos, direito: LARGURA.direito } }
}

/** As larguras dos dois painéis, guardadas entre uma vez e outra. */
export function useLarguras() {
  const [larguras, setLarguras] = useState(guardadas)
  useEffect(() => {
    try { globalThis.localStorage?.setItem(CHAVE, JSON.stringify(larguras)) } catch { /* fica só nesta sessão */ }
  }, [larguras])
  return { ...larguras, mudar: (lado: keyof Larguras, n: number) => setLarguras(l => ({ ...l, [lado]: naGrade(n) })) }
}

/**
 * Painel aberto ou fechado, lembrado nesta janela: trocar de capítulo remonta o editor, e o painel que a pessoa
 * fechou continua fechado. `padrao` vale na primeira vez (depende da largura da janela).
 */
export function usePainelAberto(nome: "capitulos" | "inspetor", padrao: () => boolean) {
  const chave = "runas-tome:aberto:" + nome
  const [aberto, setAberto] = useState(() => {
    try { const v = globalThis.sessionStorage?.getItem(chave); if (v === "1" || v === "0") return v === "1" } catch { /* sem armazenamento */ }
    return padrao()
  })
  useEffect(() => { try { globalThis.sessionStorage?.setItem(chave, aberto ? "1" : "0") } catch { /* fica só agora */ } }, [chave, aberto])
  return [aberto, setAberto] as const
}

/**
 * A borda arrastável de um painel: arrastar ou as setas (Shift: 40 px) mudam a largura; Home e End vão aos limites.
 * `lado`: de que lado das páginas o painel fica (o arrasto para dentro da tela aumenta a largura).
 */
export function Divisa({ rotulo, largura, lado, mudar }: { rotulo: string; largura: number; lado: "esquerda" | "direita"; mudar: (n: number) => void }) {
  const sinal = lado === "esquerda" ? 1 : -1
  function apertar(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return
    e.preventDefault()
    const x0 = e.clientX, l0 = largura, alvo = e.currentTarget
    alvo.setPointerCapture(e.pointerId)
    const mover = (ev: globalThis.PointerEvent) => mudar(l0 + (ev.clientX - x0) * sinal)
    const soltar = () => { alvo.removeEventListener("pointermove", mover); alvo.removeEventListener("pointerup", soltar); alvo.removeEventListener("pointercancel", soltar) }
    alvo.addEventListener("pointermove", mover)
    alvo.addEventListener("pointerup", soltar)
    alvo.addEventListener("pointercancel", soltar)
  }
  function teclas(e: KeyboardEvent<HTMLDivElement>) {
    const passo = e.shiftKey ? 40 : 8
    const novo = e.key === "ArrowRight" ? largura + passo * sinal : e.key === "ArrowLeft" ? largura - passo * sinal :
      e.key === "Home" ? LARGURA.min : e.key === "End" ? LARGURA.max : null
    if (novo === null) return
    e.preventDefault()
    mudar(novo)
  }
  return <div className="tome-divisa" data-lado={lado} role="separator" aria-orientation="vertical" aria-label={rotulo} tabIndex={0}
    aria-valuemin={LARGURA.min} aria-valuemax={LARGURA.max} aria-valuenow={largura} onPointerDown={apertar} onKeyDown={teclas} />
}

/** Um painel recolhido vira um trilho de 44 px com o botão que o abre de novo. */
export function Trilho({ rotulo, icone, abrir, controla }: { rotulo: string; icone: NomeIcone; abrir: () => void; controla: string }) {
  return <div className="tome-trilho">
    <button type="button" className="tome-icone-so" aria-label={"Abrir " + rotulo.toLowerCase()} title={"Abrir " + rotulo.toLowerCase()}
      aria-controls={controla} aria-expanded={false} onClick={abrir}><Icone nome={icone} /></button>
  </div>
}

/** O cabeçalho de um painel (40 px): o título e, à direita, botões. */
export function CabecalhoPainel({ titulo, id, children }: { titulo: string; id?: string; children?: ReactNode }) {
  return <div className="tome-painel-cabecalho"><h2 id={id}>{titulo}</h2>{children && <div className="tome-painel-botoes">{children}</div>}</div>
}
