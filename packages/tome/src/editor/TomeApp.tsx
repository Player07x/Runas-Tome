import { useEffect, useId, useRef, useState, type FormEvent } from "react"
import type { Command, EditorState } from "prosemirror-state"
import { lerEstilos } from "../nucleo/estilos"
import { gravarCapitulo } from "../nucleo/cofre"
import { abrirPar, salvarPar } from "../nucleo/par"
import { VERSAO } from "../versao"
import { Faixa, Inspetor } from "./Ferramentas"
import { listarDestinos } from "./referencias"
import { estadoFormatacao, mesmaFormatacao, type EstadoFormatacao } from "./formatacao"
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
  const [painelBusca, setPainelBusca] = useState<"localizar" | "substituir" | null>(null)
  const [maiusculas, setMaiusculas] = useState(false)
  const [palavraInteira, setPalavraInteira] = useState(false)
  const [troca, setTroca] = useState("")
  const [substituidas, setSubstituidas] = useState<number | null>(null)
  const [inspetor, setInspetor] = useState(false)
  const inspetorId = useId()
  const [formato, setFormato] = useState<EstadoFormatacao | null>(null)
  const formatoAtual = useRef<EstadoFormatacao | null>(null)
  const origemEstilos = useRef<unknown>(null)
  const [estilos, setEstilos] = useState(() => lerEstilos(null))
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

  function abrirBusca(substituir = false) {
    setPainelBusca(substituir ? "substituir" : "localizar")
    busca.current?.focus()
    busca.current?.select()
  }

  function atualizarFormato(estado: EditorState) {
    if (origemEstilos.current !== estado.doc.attrs.tomeEstilos) {
      origemEstilos.current = estado.doc.attrs.tomeEstilos
      setEstilos(lerEstilos(origemEstilos.current))
    }
    const novo = estadoFormatacao(estado)
    if (!mesmaFormatacao(formatoAtual.current, novo)) {
      formatoAtual.current = novo
      setFormato(novo)
    }
  }

  useEffect(() => {
    if (!palco.current || !papelaria.current || !area.current) return
    fonte.current = abrirPar(aberto.current.md, aberto.current.aux)
    const largura = palco.current.parentElement?.clientWidth ?? 794
    const vista = new EditorPaginado(palco.current, area.current, papelaria.current, fonte.current.doc, largura, {
      resolverImagem: src => recursos.current?.(src),
      abrirBusca,
      aoMudarSelecao: atualizarFormato,
      aoEditar: () => {
        setSujo(true)
        if (busca.current) { setResultado(null); setSubstituidas(null) }
      },
    })
    editor.current = vista
    atualizarFormato(vista.view.state)
    setSujo(false)
    setResultado(null)
    return () => { vista.fechar(); editor.current = null }
  }, [versao])

  useEffect(() => {
    if (painelBusca) {
      busca.current?.focus()
      busca.current?.select()
    }
  }, [painelBusca])

  useEffect(() => {
    setResultado(painelBusca && termo ? editor.current?.buscar(termo, 1, false, { maiusculas, palavraInteira }) ?? null : null)
    setSubstituidas(null)
  }, [painelBusca, termo, maiusculas, palavraInteira, versao])

  function fecharBusca() {
    setPainelBusca(null)
    setResultado(null)
    editor.current?.view.focus()
  }

  function encontrar(e?: FormEvent, dir: 1 | -1 = 1) {
    e?.preventDefault()
    if (!termo) { busca.current?.focus(); return }
    setSubstituidas(null)
    setResultado(editor.current?.buscar(termo, dir, true, { maiusculas, palavraInteira }) ?? null)
  }

  function substituir(todas: boolean) {
    const feito = editor.current?.substituir(termo, troca, todas, { maiusculas, palavraInteira })
    if (!feito) return
    setResultado(feito.resultado)
    setSubstituidas(feito.substituidas)
  }

  function executar(comando: Command, focar = false) {
    const view = editor.current?.view
    if (!view || view.composing) return
    // Com `focar`, o foco volta ao texto depois do comando, como no Word (Ctrl+Z, digitação e setas seguem dali).
    if (comando(view.state, view.dispatch, view) && focar) view.focus()
  }

  function inserirQuebra() {
    const view = editor.current?.view
    if (!view || view.composing) return
    const { state } = view
    const tipo = state.schema.nodes.quebra
    const { $from } = state.selection
    if (!$from.parent.canReplaceWith($from.index(), $from.index(), tipo)) return
    view.dispatch(state.tr.replaceSelectionWith(tipo.create()).scrollIntoView())
    view.focus()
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
    <section className="runas-tome" data-tome-anfitriao={anfitriao} aria-label="Editor do Tome" lang="pt-BR" onKeyDownCapture={e => {
      if (e.nativeEvent.isComposing) return
      if (e.key === "Escape" && painelBusca) { e.preventDefault(); fecharBusca(); return }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && ["f", "h"].includes(e.key.toLowerCase())) {
        e.preventDefault()
        abrirBusca(e.key.toLowerCase() === "h")
      } else if (painelBusca && e.key === "F3") {
        e.preventDefault()
        encontrar(undefined, e.shiftKey ? -1 : 1)
      }
    }}>
      <Faixa formato={formato} estilos={estilos} executar={executar} inserirQuebra={inserirQuebra} abrirBusca={abrirBusca}
        inspetor={{ id: inspetorId, aberto: inspetor, alternar: () => setInspetor(v => !v) }}
        destinos={() => editor.current ? listarDestinos(editor.current.view.state) : []}
        salvar={aoSalvar && <button type="button" disabled={!sujo || salvando} onClick={() => void salvar()}>{salvando ? "Salvando…" : "Salvar"}</button>} />
      {painelBusca && <form className="tome-busca" aria-label="Localizar e substituir" onSubmit={e => encontrar(e)}>
        <div className="tome-busca-campos">
          <label>Buscar no documento<input ref={busca} type="search" value={termo} onChange={e => setTermo(e.target.value)} /></label>
          {painelBusca === "substituir" && <label>Substituir por<input value={troca} onChange={e => setTroca(e.target.value)} /></label>}
        </div>
        <div className="tome-busca-opcoes">
          <label><input type="checkbox" checked={maiusculas} onChange={e => setMaiusculas(e.target.checked)} />Diferenciar maiúsculas e minúsculas</label>
          <label><input type="checkbox" checked={palavraInteira} onChange={e => setPalavraInteira(e.target.checked)} />Palavra inteira</label>
        </div>
        <div className="tome-acoes">
          <button type="button" disabled={!termo} onClick={() => encontrar(undefined, -1)}>Anterior</button>
          <button type="submit" disabled={!termo}>Próximo</button>
          {painelBusca === "substituir" && <>
            <button type="button" disabled={!termo} onClick={() => substituir(false)}>Substituir</button>
            <button type="button" disabled={!termo} onClick={() => substituir(true)}>Substituir todas</button>
          </>}
          <button type="button" onClick={fecharBusca}>Fechar busca</button>
        </div>
        <span role="status" aria-atomic="true">
          {substituidas !== null && (substituidas === 1 ? "1 ocorrência substituída. " : substituidas + " ocorrências substituídas. ")}
          {resultado && (resultado.total ? resultado.atual + " de " + resultado.total : "Nenhum resultado.")}
        </span>
      </form>}
      {mensagem && <div className="tome-mensagem" role="status">{mensagem}</div>}
      <div className="tome-area-editor" data-inspetor={inspetor}>
        <Inspetor id={inspetorId} aberto={inspetor} formato={formato} executar={executar} />
        <div className="tome-viewport">
          <div className="tome-palco" ref={palco}>
            <div className="tome-papelaria" ref={papelaria} aria-hidden="true" />
            <div ref={area} />
          </div>
        </div>
      </div>
      <footer className="tome-contexto">{NOME[anfitriao]} · Tome {VERSAO}</footer>
    </section>
  )
}
