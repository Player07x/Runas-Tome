import { useEffect, useRef, useState, type FormEvent } from "react"
import { gravarCapitulo } from "../nucleo/cofre"
import { abrirPar, salvarPar } from "../nucleo/par"
import { VERSAO } from "../versao"
import { EditorPaginado, type RecursoImagem, type ResultadoBusca } from "./vista"

export type Anfitriao = "codex" | "sozinho"

export type TomeAppProps = {
  anfitriao: Anfitriao
  /**
   * Par já lido pelo anfitrião. Sem um par, abre um documento vazio. O editor só abre de novo quando chega um par
   * diferente do último que ele mesmo entregou ao `aoSalvar`: devolver o par salvo mantém cursor, histórico e o que
   * foi digitado durante o salvamento.
   */
  documento?: { md: string; aux?: string | null }
  /** O anfitrião grava o par quando o usuário aciona Salvar. */
  aoSalvar?: (documento: DocumentoSalvo) => void | Promise<void>
  /**
   * No Codex: se outro `.md` do cofre já usa este id de auxiliar. Uma cópia de capítulo feita fora do Tome traz a
   * propriedade `tome` junto; ao salvar, ela ganha um id só dela.
   */
  idDeOutro?: (id: string) => boolean
  /** Imagens locais em URLs Blob ou data, com suas dimensões quando conhecidas. */
  resolverImagem?: (src: string) => RecursoImagem | undefined
}

/**
 * O que o anfitrião grava. No Codex, o `.md` já sai com a propriedade `tome`, e o auxiliar vai para
 * `caminhoDoAuxiliar` (relativo à raiz do cofre); no app sozinho não há id nem caminho.
 */
export type DocumentoSalvo = { md: string; aux: string; id?: string; caminhoDoAuxiliar?: string }

const NOME: Record<Anfitriao, string> = { codex: "Runas-Codex", sozinho: "app Runas-Tome" }

export function TomeApp({ anfitriao, documento, aoSalvar, idDeOutro, resolverImagem }: TomeAppProps) {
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
  const outro = useRef(idDeOutro)
  outro.current = idDeOutro
  const md = documento?.md ?? "", aux = documento?.aux
  // O par aberto (ou o último salvo pelo próprio editor). Só um par diferente dele abre o editor de novo.
  const aberto = useRef({ md, aux, versao: 0 })
  if (md !== aberto.current.md || aux !== aberto.current.aux) aberto.current = { md, aux, versao: aberto.current.versao + 1 }
  const versao = aberto.current.versao

  useEffect(() => {
    if (!palco.current || !papelaria.current || !area.current) return
    fonte.current = abrirPar(aberto.current.md, aberto.current.aux)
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
  }, [versao])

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
    const rev = vista.view.state.doc, antes = aberto.current
    setSalvando(true)
    try {
      const doc = vista.documentoAtual()
      const gravado: DocumentoSalvo = anfitriao === "codex" ?
        gravarCapitulo(doc, original, { idDeOutro: id => outro.current?.(id) ?? false }) : salvarPar(doc, original.fonte, original.aux)
      // Antes do aoSalvar: o anfitrião pode devolver o par nas props antes de terminar de gravar.
      aberto.current = { md: gravado.md, aux: gravado.aux, versao: antes.versao }
      await aoSalvar(anfitriao === "codex" ? { md: gravado.md, aux: gravado.aux, id: gravado.id, caminhoDoAuxiliar: gravado.caminhoDoAuxiliar } :
        { md: gravado.md, aux: gravado.aux })
      if (editor.current === vista) {
        fonte.current = abrirPar(gravado.md, gravado.aux)
        setSujo(vista.view.state.doc !== rev)
        setMensagem("Documento salvo.")
      }
    } catch {
      if (aberto.current.versao === antes.versao) aberto.current = antes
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
