import { useEffect, useRef, useState, type FormEvent } from "react"
import { abrirPar, salvarPar } from "../nucleo/par"
import { VERSAO } from "../versao"
import { EditorPaginado, type RecursoImagem, type ResultadoBusca } from "./vista"

export type Anfitriao = "codex" | "sozinho"

export type TomeAppProps = {
  anfitriao: Anfitriao
  /** Par já lido pelo anfitrião. Sem um par, abre um documento vazio. */
  documento?: { md: string; aux?: string | null }
  /** O anfitrião grava o par quando o usuário aciona Salvar. */
  aoSalvar?: (documento: { md: string; aux: string }) => void | Promise<void>
  /** Imagens locais em URLs Blob ou data, com suas dimensões quando conhecidas. */
  resolverImagem?: (src: string) => RecursoImagem | undefined
}

const NOME: Record<Anfitriao, string> = { codex: "Runas-Codex", sozinho: "app Runas-Tome" }

export function TomeApp({ anfitriao, documento, aoSalvar, resolverImagem }: TomeAppProps) {
  const palco = useRef<HTMLDivElement>(null)
  const papelaria = useRef<HTMLDivElement>(null)
  const area = useRef<HTMLDivElement>(null)
  const busca = useRef<HTMLInputElement>(null)
  const editor = useRef<EditorPaginado | null>(null)
  const fonte = useRef<ReturnType<typeof abrirPar> | null>(null)
  const recursos = useRef(resolverImagem)
  recursos.current = resolverImagem
  const [buscando, setBuscando] = useState(false)
  const [termo, setTermo] = useState("")
  const [resultado, setResultado] = useState<ResultadoBusca | null>(null)
  const [sujo, setSujo] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [mensagem, setMensagem] = useState("")
  const md = documento?.md ?? "", aux = documento?.aux

  useEffect(() => {
    if (!palco.current || !papelaria.current || !area.current) return
    fonte.current = abrirPar(md, aux)
    const largura = palco.current.parentElement?.clientWidth ?? 794
    const vista = new EditorPaginado(palco.current, area.current, papelaria.current, fonte.current.doc, largura, {
      resolverImagem: src => recursos.current?.(src),
      abrirBusca: () => { setBuscando(true); busca.current?.select() },
      aoEditar: () => setSujo(true),
    })
    editor.current = vista
    setSujo(false)
    setResultado(null)
    return () => { vista.fechar(); editor.current = null }
  }, [md, aux])

  useEffect(() => { if (buscando) busca.current?.select() }, [buscando])

  function fecharBusca() {
    setBuscando(false)
    setResultado(null)
    editor.current?.view.focus()
  }

  function encontrar(e?: FormEvent, dir: 1 | -1 = 1) {
    e?.preventDefault()
    if (!termo.trim()) { busca.current?.focus(); return }
    setResultado(editor.current?.buscar(termo, dir) ?? null)
  }

  async function salvar() {
    const vista = editor.current, original = fonte.current
    if (!vista || !original || !aoSalvar || salvando) return
    const rev = vista.view.state.doc
    setSalvando(true)
    try {
      const gravado = salvarPar(vista.documentoAtual(), original.fonte, original.aux)
      await aoSalvar({ md: gravado.md, aux: gravado.aux })
      if (editor.current === vista) {
        fonte.current = abrirPar(gravado.md, gravado.aux)
        setSujo(vista.view.state.doc !== rev)
        setMensagem("Documento salvo.")
      }
    } catch {
      if (editor.current === vista) setMensagem("Não foi possível salvar o documento.")
    } finally { setSalvando(false) }
  }

  return (
    <section className="runas-tome" aria-label="Editor do Tome" lang="pt-BR" onKeyDown={e => {
      if (e.key === "Escape" && buscando && !e.nativeEvent.isComposing) { e.preventDefault(); fecharBusca() }
    }}>
      <div className="tome-controles">
        {buscando ? (
          <form className="tome-busca" onSubmit={e => encontrar(e)}>
            <label>
              <span>Buscar no documento</span>
              <input ref={busca} type="search" value={termo} onChange={e => {
                setTermo(e.currentTarget.value)
                setResultado(null)
              }} />
            </label>
            <button type="button" onClick={() => encontrar(undefined, -1)}>Anterior</button>
            <button type="submit">Próximo</button>
            <button type="button" onClick={fecharBusca}>Fechar busca</button>
            <span role="status">
              {resultado && (resultado.total ? `${resultado.atual} de ${resultado.total}` : "Nenhum resultado.")}
            </span>
          </form>
        ) : <button type="button" onClick={() => setBuscando(true)}>Buscar no documento</button>}
        {aoSalvar && <button type="button" disabled={!sujo || salvando} onClick={() => void salvar()}>{salvando ? "Salvando…" : "Salvar"}</button>}
        {mensagem && <span role="status">{mensagem}</span>}
      </div>
      <div className="tome-viewport">
        <div className="tome-palco" ref={palco}>
          <div className="tome-papelaria" ref={papelaria} aria-hidden="true" />
          <div ref={area} />
        </div>
      </div>
      <footer className="tome-contexto">{NOME[anfitriao]} · Tome {VERSAO}</footer>
    </section>
  )
}
