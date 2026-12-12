import { useEffect, useId, useImperativeHandle, useRef, useState, type FormEvent, type Ref } from "react"
import { TextSelection, type Command, type EditorState } from "prosemirror-state"
import { lerEstilos } from "../nucleo/estilos"
import { gravarCapitulo } from "../nucleo/cofre"
import type { Node } from "prosemirror-model"
import { abrirPar, salvarPar, type Par } from "../nucleo/par"
import { VERSAO } from "../versao"
import { Faixa, Inspetor } from "./Ferramentas"
import { listarDestinos } from "./referencias"
import { chaveDoNome, definirNomes, pluginLinksAutomaticos, type LinksAutomaticos } from "./links-automaticos"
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
  /**
   * O anfitrião grava o par quando o usuário aciona Salvar (o botão ou Ctrl+S). Devolver `false` quer dizer que o
   * usuário desistiu (fechou o diálogo de onde salvar): nada muda e nenhum aviso aparece.
   */
  aoSalvar?: (documento: DocumentoSalvo) => void | boolean | Promise<void | boolean>
  /** O anfitrião tem mudanças a gravar além do texto (no app sozinho, capítulos novos ou renomeados): Salvar fica ativo. */
  alteradoFora?: boolean
  /** O texto passou a ter (ou deixou de ter) mudanças que o Salvar ainda não gravou. */
  aoMudar?: (sujo: boolean) => void
  /** Nomes que ficam sublinhados no texto e abrem com Ctrl + clique ou Alt+Enter. */
  linksAutomaticos?: LinksAutomaticos
  /** Para o anfitrião pegar o texto, salvar ou ir a um título sem depender dos botões do editor. */
  ref?: Ref<ControleTome>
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

export type ControleTome = {
  /** O par como o Salvar o entregaria agora, sem gravar nem mudar o editor. Null antes de o editor abrir. */
  documento(): DocumentoSalvo | null
  /** O mesmo que o botão Salvar. Diz se gravou. */
  salvar(): Promise<boolean>
  /** Põe o cursor no começo do primeiro título com esse texto (sem diferença de maiúsculas) e rola até ele. */
  irPara(titulo: string): boolean
}

const NOME: Record<Anfitriao, string> = { codex: "Runas-Codex", sozinho: "app Runas-Tome" }

export function TomeApp({ anfitriao, documento, aoSalvar, alteradoFora, aoMudar, linksAutomaticos, ref, idDeOutro, resolverImagem }: TomeAppProps) {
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
  const links = useRef(linksAutomaticos)
  links.current = linksAutomaticos
  const mudou = useRef(aoMudar)
  mudou.current = aoMudar
  const [linkAtual, setLinkAtual] = useState<string | null>(null)
  const nomes = linksAutomaticos?.nomes.join("\n") ?? ""
  const md = documento?.md ?? "", aux = documento?.aux
  // O par aberto (ou o último salvo pelo próprio editor). Só um par diferente dele abre o editor de novo. Enquanto o
  // Salvar espera o anfitrião, o par que está indo para o disco também não reabre: a tela pode redesenhar com o par
  // antigo ou já com o novo, conforme o anfitrião atualiza as props antes ou depois de gravar.
  const aberto = useRef({ md, aux, versao: 0 })
  const indo = useRef<{ md: string; aux: string } | null>(null)
  const props = useRef({ md, aux })
  props.current = { md, aux }
  const ehIndo = indo.current !== null && md === indo.current.md && aux === indo.current.aux
  if ((md !== aberto.current.md || aux !== aberto.current.aux) && !ehIndo) aberto.current = { md, aux, versao: aberto.current.versao + 1 }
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
      extras: [pluginLinksAutomaticos({
        nomes: () => links.current?.nomes ?? [],
        abrir: nome => links.current?.abrir(nome),
        aoMudarAtual: setLinkAtual,
      })],
    })
    editor.current = vista
    atualizarFormato(vista.view.state)
    setSujo(false)
    setResultado(null)
    return () => { vista.fechar(); editor.current = null }
  }, [versao])

  useEffect(() => {
    const view = editor.current?.view
    if (view) definirNomes(view, links.current?.nomes ?? [])
  }, [nomes])

  useEffect(() => { mudou.current?.(sujo) }, [sujo])

  useImperativeHandle(ref, () => ({
    documento: () => {
      const vista = editor.current, original = fonte.current
      return vista && original ? serializar(vista.documentoAtual(), original) : null
    },
    salvar,
    irPara: titulo => {
      const view = editor.current?.view
      if (!view) return false
      const procurado = chaveDoNome(titulo)
      let achado = -1
      view.state.doc.descendants((no, pos) => {
        if (achado >= 0) return false
        if (no.type.name === "titulo" && chaveDoNome(no.textContent) === procurado) { achado = pos + 1; return false }
        return !no.isTextblock
      })
      if (achado < 0) return false
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, achado)).scrollIntoView())
      view.focus()
      return true
    },
  }))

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

  function serializar(doc: Node, original: Par): DocumentoSalvo {
    if (anfitriao !== "codex") {
      const { md, aux } = salvarPar(doc, original.fonte, original.aux)
      return { md, aux }
    }
    const g = gravarCapitulo(doc, original, { idDeOutro: id => outro.current?.(id) ?? false })
    return { md: g.md, aux: g.aux, id: g.id, caminhoDoAuxiliar: g.caminhoDoAuxiliar }
  }

  const salvandoAgora = useRef(false)
  async function salvar(): Promise<boolean> {
    const vista = editor.current, original = fonte.current
    if (!vista || !original || !aoSalvar || salvandoAgora.current) return false
    const rev = vista.view.state.doc, antes = aberto.current
    salvandoAgora.current = true
    setSalvando(true)
    let gravado: DocumentoSalvo | null = null
    try {
      gravado = serializar(vista.documentoAtual(), original)
      indo.current = { md: gravado.md, aux: gravado.aux }
      if (await aoSalvar(gravado) === false) return false
      if (aberto.current.versao === antes.versao) aberto.current = { md: gravado.md, aux: gravado.aux, versao: antes.versao }
      if (editor.current === vista) {
        fonte.current = abrirPar(gravado.md, gravado.aux)
        setSujo(vista.view.state.doc !== rev)
        setMensagem("Documento salvo.")
      }
      return true
    } catch {
      if (editor.current === vista) setMensagem("Não foi possível salvar o documento.")
      return false
    } finally {
      // Sem gravar, o anfitrião pode ter ficado com o par novo (guardado na memória): ele passa a ser o aberto.
      const p = props.current
      if (gravado && aberto.current.versao === antes.versao && p.md === gravado.md && p.aux === gravado.aux) {
        aberto.current = { md: gravado.md, aux: gravado.aux, versao: antes.versao }
      }
      indo.current = null
      salvandoAgora.current = false
      setSalvando(false)
    }
  }

  return (
    <section className="runas-tome" data-tome-anfitriao={anfitriao} aria-label="Editor do Tome" lang="pt-BR" onKeyDownCapture={e => {
      if (e.nativeEvent.isComposing) return
      if (e.key === "Escape" && painelBusca) { e.preventDefault(); fecharBusca(); return }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "s" && aoSalvar) {
        e.preventDefault()
        void salvar()
        return
      }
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
        salvar={aoSalvar && <button type="button" disabled={!(sujo || alteradoFora) || salvando} onClick={() => void salvar()}>{salvando ? "Salvando…" : "Salvar"}</button>} />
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
      {linkAtual && <div className="tome-mensagem tome-dica-link" role="status">“{linkAtual}”: Alt+Enter ou Ctrl + clique abre.</div>}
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
