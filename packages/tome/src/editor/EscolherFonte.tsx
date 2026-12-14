import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { FONTES_TEMA, fonteDoTema } from "../nucleo/estilos"
import { Icone } from "./icones"

type FonteLocal = { family: string }
let doSistema: Promise<string[]> | null = null

/**
 * As fontes instaladas no sistema, pela API de fontes locais do Chromium (o Electron do app e do Codex a têm; no
 * Linux ela lê o fontconfig, no Windows o DirectWrite). Sem a API, ou recusada, a lista fica vazia.
 */
export function fontesDoSistema(): Promise<string[]> {
  doSistema ??= (async () => {
    const consultar = (globalThis as { queryLocalFonts?: () => Promise<FonteLocal[]> }).queryLocalFonts
    if (!consultar) return []
    try {
      const familias = new Set((await consultar()).map(f => f.family).filter(f => fonteDoTema(f)))
      return [...familias].sort((a, b) => a.localeCompare(b, "pt-BR"))
    } catch { return [] }
  })()
  return doSistema
}

const CHAVE_RECENTES = "runas-tome:fontes-recentes"
function recentes(): string[] {
  try {
    const lista = JSON.parse(globalThis.localStorage?.getItem(CHAVE_RECENTES) ?? "[]") as unknown
    return Array.isArray(lista) ? lista.filter((f): f is string => typeof f === "string" && !!fonteDoTema(f)).slice(0, 6) : []
  } catch { return [] }
}
function lembrar(fonte: string) {
  try { globalThis.localStorage?.setItem(CHAVE_RECENTES, JSON.stringify([fonte, ...recentes().filter(f => f !== fonte)].slice(0, 6))) } catch { /* só nesta sessão */ }
}
const sem = (s: string) => s.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{M}/gu, "")

/**
 * Escolher a fonte como no Word: o nome aparece escrito na própria fonte, uma busca filtra, e a lista separa as
 * recentes, as que vêm com o Tome e as instaladas neste computador. `""` é a fonte padrão do documento.
 */
export function EscolherFonte({ rotulo, valor, aoEscolher }: { rotulo: string; valor: string; aoEscolher(fonte: string): void }) {
  const id = useId()
  const [aberto, setAberto] = useState(false)
  const [busca, setBusca] = useState("")
  const [sistema, setSistema] = useState<string[] | null>(null)
  const [ativo, setAtivo] = useState(0)
  const campo = useRef<HTMLInputElement>(null)
  const botao = useRef<HTMLButtonElement>(null)
  const lista = useRef<HTMLDivElement>(null)
  useEffect(() => { void fontesDoSistema().then(setSistema) }, [])
  useEffect(() => { if (aberto) { setBusca(""); setAtivo(0); campo.current?.focus() } }, [aberto])
  const grupos = useMemo(() => {
    const filtro = sem(busca.trim())
    const passa = (f: string) => !filtro || sem(f).includes(filtro)
    const doApp = FONTES_TEMA.filter(passa)
    return [
      { nome: "Padrão", fontes: !filtro ? [""] : [] },
      { nome: "Recentes", fontes: aberto ? recentes().filter(passa) : [] },
      { nome: "Do Tome", fontes: doApp },
      { nome: "Do sistema", fontes: (sistema ?? []).filter(f => passa(f) && !(FONTES_TEMA as readonly string[]).includes(f)).slice(0, 400) },
    ].filter(g => g.fontes.length)
  }, [busca, sistema, aberto])
  const opcoes = grupos.flatMap(g => g.fontes)
  const instalada = !valor || (FONTES_TEMA as readonly string[]).includes(valor) || sistema === null || sistema.includes(valor)

  function escolher(fonte: string) {
    if (fonte) lembrar(fonte)
    aoEscolher(fonte)
    setAberto(false)
    botao.current?.focus()
  }
  function teclas(e: KeyboardEvent) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setAberto(false); botao.current?.focus(); return }
    if (e.key === "Enter") { e.preventDefault(); if (opcoes[ativo] !== undefined) escolher(opcoes[ativo]); return }
    const passo = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0
    if (!passo || !opcoes.length) return
    e.preventDefault()
    const novo = (ativo + passo + opcoes.length) % opcoes.length
    setAtivo(novo)
    lista.current?.querySelector(`#${CSS.escape(id + "-" + novo)}`)?.scrollIntoView({ block: "nearest" })
  }

  let n = -1
  return <div className="tome-fonte">
    <span className="tome-fonte-rotulo" id={id + "-rotulo"}>{rotulo}</span>
    <button ref={botao} type="button" className="tome-fonte-botao" aria-haspopup="listbox" aria-expanded={aberto}
      aria-labelledby={id + "-rotulo " + id + "-valor"} onClick={() => setAberto(v => !v)}>
      <span id={id + "-valor"} style={valor ? { fontFamily: JSON.stringify(valor) } : undefined}>{valor || "Padrão"}</span>
      <Icone nome="abaixo" />
    </button>
    {!instalada && <span className="tome-nota-painel" role="note">“{valor}” não está instalada neste computador: o Tome usa Georgia no lugar.</span>}
    {aberto && <div className="tome-fonte-painel" onKeyDown={teclas}>
      <input ref={campo} type="search" role="combobox" aria-expanded="true" aria-controls={id + "-lista"} aria-label={"Procurar " + rotulo.toLocaleLowerCase("pt-BR")}
        aria-activedescendant={opcoes.length ? id + "-" + ativo : undefined} placeholder="Procurar fonte" value={busca}
        onChange={e => { setBusca(e.currentTarget.value); setAtivo(0) }} />
      <div ref={lista} className="tome-fonte-lista" role="listbox" id={id + "-lista"} aria-label={rotulo}>
        {grupos.map(g => <div key={g.nome} role="group" aria-label={g.nome}>
          <div className="tome-fonte-grupo" aria-hidden="true">{g.nome}</div>
          {g.fontes.map(f => {
            const i = ++n
            return <div key={g.nome + f} id={id + "-" + i} role="option" aria-selected={f === valor} data-ativo={i === ativo}
              style={f ? { fontFamily: JSON.stringify(f) } : undefined} onMouseDown={e => e.preventDefault()} onClick={() => escolher(f)}>{f || "Padrão do documento"}</div>
          })}
        </div>)}
        {!opcoes.length && <div className="tome-fonte-grupo">Nenhuma fonte com esse nome.</div>}
        {sistema !== null && !sistema.length && !busca && <div className="tome-fonte-grupo">As fontes do sistema não estão disponíveis aqui.</div>}
      </div>
    </div>}
  </div>
}
