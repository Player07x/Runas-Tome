import { useEffect, useId, useImperativeHandle, useRef, useState, type FormEvent, type ReactNode, type Ref } from "react"
import { TextSelection, type Command, type EditorState } from "prosemirror-state"
import { catalogoEstilos, comTemaDoLivro, lerEstilos, semTemaDoLivro, type EstiloDoLivro } from "../nucleo/estilos"
import { gravarCapitulo } from "../nucleo/cofre"
import type { Node } from "prosemirror-model"
import { abrirPar, salvarPar, type Par } from "../nucleo/par"
import { VERSAO } from "../versao"
import { Faixa, Inspetor, type MedidasHerdadas, type SecaoInspetor } from "./Ferramentas"
import { Divisa, Trilho, useLarguras, usePainelAberto } from "./Paineis"
import { segurar, Suspenso } from "./Menus"
import { listarDestinos } from "./referencias"
import { chaveDoNome, definirNomes, pluginLinksAutomaticos, type LinkApontado, type LinksAutomaticos } from "./links-automaticos"
import { estadoFormatacao, mesmaFormatacao, type EstadoFormatacao } from "./formatacao"
import { BarraSelecao } from "./BarraSelecao"
import { EditorPaginado, type RecursoImagem, type ResultadoBusca } from "./vista"
import { EspacoDasPaginas } from "./espaco"
import { contarPalavras } from "./contar"
import { Icone } from "./icones"
import { ProcurarComando, comandosDoTome } from "./ProcurarComando"
import { MenuDeContexto, itensDoContexto } from "./MenuContexto"
import { inserirImagem } from "./objetos"
import type { AcoesDeObjeto } from "./FerramentasObjeto"
import { dimensoesDaImagem, tipoDaImagem } from "../nucleo/imagens"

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
  /**
   * No Codex: os `[[links]]` do texto abrem com Ctrl + clique ou Alt+Enter, como os nomes. `abrir` recebe o alvo como
   * está no Markdown (`Nota`, `Pasta/Nota`, `Nota#Título`), sem o apelido.
   */
  linksDoCofre?: { abrir: (alvo: string) => void }
  /**
   * O mouse parou sobre um link (um `[[link]]` ou um nome dos links automáticos) ou saiu dele (null): o anfitrião
   * mostra a prévia perto do `retangulo`, em px da janela.
   */
  aoApontarLink?: (link: LinkApontado | null) => void
  /** Para o anfitrião pegar o texto, salvar ou ir a um título sem depender dos botões do editor. */
  ref?: Ref<ControleTome>
  /**
   * No Codex: se outro `.md` do cofre já usa este id de auxiliar. Uma cópia de capítulo feita fora do Tome traz a
   * propriedade `tome` junto; ao salvar, ela ganha um id só dela.
   */
  idDeOutro?: (id: string) => boolean
  /** Imagens locais em URLs Blob ou data, com suas dimensões quando conhecidas. */
  resolverImagem?: (src: string) => RecursoImagem | undefined
  /**
   * O Markdown que uma inclusão mostra (`![[Nota]]`, `![[Nota#Seção]]` ou `![[Nota#^bloco]]` sozinho na linha), já sem
   * o frontmatter; null ou undefined se a nota não existe. O texto entra nas páginas como no livro, sem cursor. Trocar
   * a função (uma nota do cofre mudou) compõe de novo com o texto novo. Sem ela, a inclusão mostra só o nome do alvo.
   */
  resolverInclusao?: (alvo: string) => string | null | undefined
  /**
   * O estilo do livro (no Codex, o Estilo do livro): o tema que o capítulo usa enquanto não escolhe o seu e o texto do
   * livro. Ao salvar, o capítulo guarda só o que muda por cima. Vale a partir da próxima vez que o documento abre.
   */
  estiloDoLivro?: EstiloDoLivro
  /**
   * Guarda uma imagem que o usuário inseriu (escolhida no computador, colada ou arrastada) e devolve o caminho que vai
   * no texto (`![[caminho]]`), que o `resolverImagem` passa a conhecer; null se não guardou. Sem ele, o editor não
   * insere imagens de arquivo (as formas, sim: elas vão embutidas no texto).
   */
  guardarImagem?: (imagem: ImagemParaGuardar) => Promise<string | null>
  /**
   * Numeração do livro na barra de status: quantas páginas vêm antes deste documento e quantas o livro tem. Sem elas,
   * a barra conta só as páginas do documento aberto.
   */
  paginas?: { antes: number; livro: number }
  /** O documento passou a ter outro número de páginas (o anfitrião soma as do livro). */
  aoContarPaginas?: (total: number) => void
  /** O que o anfitrião põe na barra de status, entre a contagem e o zoom (por exemplo, o aviso de atualização). */
  status?: ReactNode
  /**
   * O que vem antes e depois das páginas deste documento, na mesma rolagem e no mesmo zoom: no documento inteiro do
   * app sozinho, os outros capítulos pintados (B5).
   */
  contexto?: { antes?: ReactNode; depois?: ReactNode }
  /**
   * A barra do livro (48 px), no app sozinho: `titulo` (o livro › o capítulo), o estado de salvo, desfazer e refazer e,
   * à direita, as `acoes` do anfitrião (Exportar, Configurações). Sem ela (no Codex), a barra é a do anfitrião, e
   * desfazer, refazer e as `acoes` vão para a ponta direita da linha das abas.
   */
  barraDoLivro?: {
    titulo: ReactNode
    /**
     * Os botões da janela (minimizar, maximizar, fechar), quando o app sozinho tira a barra do sistema: `inicio` vai
     * antes da marca e `fim` depois das ações, como o sistema ordena. Com eles, o vão da barra arrasta a janela.
     */
    janela?: { inicio?: ReactNode; fim?: ReactNode }
  }
  /**
   * O corretor ortográfico do anfitrião (no app do PC, o do Chromium). Com ele, o botão direito no texto deixa o evento
   * seguir até o anfitrião, que responde em `aoClicar` com a palavra errada e as sugestões; elas entram no topo do menu.
   */
  ortografia?: { aoClicar(fn: (pedido: { palavra: string; sugestoes: readonly string[] }) => void): () => void; adicionar(palavra: string): void }
  /** Botões do anfitrião (Exportar, Configurações), na barra do livro ou na linha das abas. */
  acoes?: ReactNode
  /** O painel de capítulos (248 px, à esquerda): o anfitrião dá o conteúdo; o Tome dá o painel, o trilho e a largura. */
  capitulos?: ReactNode
  /** Outras abas no painel da direita, ao lado do Inspetor (no Codex, a Wiki). */
  paineis?: readonly { id: string; nome: string; conteudo: ReactNode }[]
  /** A barra de status mostra o capítulo ("Capítulo 2 de 6") quando o anfitrião sabe. */
  capitulo?: { atual: number; total: number }
}

/** Uma imagem que o editor pede para o anfitrião guardar: o nome do arquivo, o tipo MIME e os bytes. */
export type ImagemParaGuardar = { nome: string; tipo: string; bytes: Uint8Array }

/** O maior arquivo de imagem que o editor aceita inserir. */
const LIMITE_IMAGEM = 25 * 1024 * 1024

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
  /** Rola até a página `n` do documento (contada de 1) e põe o cursor nela. */
  irParaPagina(n: number): boolean
  /**
   * Põe o cursor no ponto (`x`, `y`) da página `n`, em px da folha sem zoom, e rola para o topo da folha ficar em
   * `topoNaTela` (px da janela). Sem ponto, o começo da página.
   */
  irParaPonto(n: number, x?: number, y?: number, topoNaTela?: number): boolean
}

/** A largura de dentro de um elemento (sem o padding), como o ResizeObserver do editor mede. */
function larguraUtil(el: HTMLElement | null): number | null {
  if (!el) return null
  const cs = el.ownerDocument.defaultView!.getComputedStyle(el)
  return Math.floor(el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0))
}

const NOME: Record<Anfitriao, string> = { codex: "Runas-Codex", sozinho: "app Runas-Tome" }
const ZOOM = [0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const
const CHAVE_ZOOM = "runas-tome:zoom"
function zoomGuardado(): number {
  try {
    const v = Number(globalThis.localStorage?.getItem(CHAVE_ZOOM))
    return (ZOOM as readonly number[]).includes(v) ? v : 1
  } catch { return 1 }
}

export function TomeApp({ anfitriao, documento, aoSalvar, alteradoFora, aoMudar, linksAutomaticos, linksDoCofre, aoApontarLink, ref, idDeOutro, resolverImagem, resolverInclusao, estiloDoLivro, guardarImagem, paginas, aoContarPaginas, status, contexto, barraDoLivro, ortografia, acoes: acoesDoAnfitriao, capitulos, paineis, capitulo }: TomeAppProps) {
  const palco = useRef<HTMLDivElement>(null)
  const papelaria = useRef<HTMLDivElement>(null)
  const area = useRef<HTMLDivElement>(null)
  const busca = useRef<HTMLInputElement>(null)
  const editor = useRef<EditorPaginado | null>(null)
  const fonte = useRef<ReturnType<typeof abrirPar> | null>(null)
  const recursos = useRef(resolverImagem)
  recursos.current = resolverImagem
  const inclusoes = useRef(resolverInclusao)
  inclusoes.current = resolverInclusao
  const livro = useRef(estiloDoLivro)
  livro.current = estiloDoLivro
  // O estilo do livro que valia quando o documento abriu: é dele que o salvamento tira o que o capítulo não mudou.
  const livroAberto = useRef<EstiloDoLivro | undefined>(undefined)
  const guardar = useRef(guardarImagem)
  guardar.current = guardarImagem
  // As imagens inseridas agora: o editor as mostra já, antes de o anfitrião as conhecer pelo `resolverImagem`.
  const guardadas = useRef(new Map<string, RecursoImagem>())
  useEffect(() => () => { for (const r of guardadas.current.values()) URL.revokeObjectURL(r.url); guardadas.current.clear() }, [])
  const escolherArquivo = useRef<HTMLInputElement>(null)
  const [emRecorte, setEmRecorte] = useState(false)
  const [painelBusca, setPainelBusca] = useState<"localizar" | "substituir" | null>(null)
  const [maiusculas, setMaiusculas] = useState(false)
  const [palavraInteira, setPalavraInteira] = useState(false)
  const [troca, setTroca] = useState("")
  const [substituidas, setSubstituidas] = useState<number | null>(null)
  // O inspetor começa aberto onde cabe ao lado das páginas, como na maquete do PC.
  const [inspetor, setInspetor] = usePainelAberto("inspetor", () => typeof window !== "undefined" && window.innerWidth >= 1180)
  const [painelCapitulos, setPainelCapitulos] = usePainelAberto("capitulos", () => typeof window !== "undefined" && window.innerWidth >= 900)
  const [abaDireita, setAbaDireita] = useState("inspetor")
  const larguras = useLarguras()
  const [herdado, setHerdado] = useState<MedidasHerdadas | null>(null)
  const [procurando, setProcurando] = useState(false)
  const [pedirPagina, setPedirPagina] = useState(0)
  const [anuncio, setAnuncio] = useState("")
  // Ao passar para a tela estreita, os painéis viram camadas sobre a página: fecham, para o texto ficar à vista.
  useEffect(() => {
    const el = raiz.current
    if (!el || typeof ResizeObserver === "undefined") return
    let estreito = el.clientWidth <= 720
    const ver = new ResizeObserver(() => {
      const agora = el.clientWidth <= 720
      if (agora && !estreito) { setPainelCapitulos(false); setInspetor(false) }
      estreito = agora
    })
    ver.observe(el)
    return () => ver.disconnect()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [erro, setErro] = useState<{ palavra: string; sugestoes: readonly string[] } | null>(null)
  const [secaoPedida, setSecaoPedida] = useState<{ secao: SecaoInspetor; vez: number } | null>(null)
  const abrirSecao = (secao: SecaoInspetor) => { setInspetor(true); setSecaoPedida(p => ({ secao, vez: (p?.vez ?? 0) + 1 })) }
  const [pagina, setPagina] = useState({ atual: 1, total: 1 })
  const [palavras, setPalavras] = useState(0)
  const [escala, setEscala] = useState(zoomGuardado)
  // A largura da área das páginas, medida como o editor mede: os capítulos pintados em volta usam a mesma.
  const [espaco, setEspaco] = useState<number | null>(null)
  const viewport = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = viewport.current
    if (!el || !contexto) return
    setEspaco(larguraUtil(el))
    const ro = new (el.ownerDocument.defaultView!.ResizeObserver)(([e]) => setEspaco(Math.floor(e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [!!contexto])
  const escalaAtual = useRef(escala)
  escalaAtual.current = escala
  const contar = useRef(aoContarPaginas)
  contar.current = aoContarPaginas
  const totalAvisado = useRef(0)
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
  const cofre = useRef(linksDoCofre)
  cofre.current = linksDoCofre
  const apontar = useRef(aoApontarLink)
  apontar.current = aoApontarLink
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

  // As medidas herdadas do parágrafo pedem o leiaute em dia: leem-se depois do quadro, não no meio da transação.
  const quadroHerdado = useRef(0)
  function agendarHerdado() {
    cancelAnimationFrame(quadroHerdado.current)
    quadroHerdado.current = requestAnimationFrame(() => {
      const m = editor.current?.medidasDoParagrafo() ?? null
      setHerdado(a => a && m && a.recuo === m.recuo && a.entrelinha === m.entrelinha && a.espacoAntes === m.espacoAntes && a.espacoDepois === m.espacoDepois ? a : m)
    })
  }
  useEffect(() => () => cancelAnimationFrame(quadroHerdado.current), [])

  /** O leitor de tela lê o texto da região viva; limpar antes faz o mesmo texto ser lido de novo. */
  function anunciar(texto: string) {
    setAnuncio("")
    requestAnimationFrame(() => setAnuncio(texto))
  }
  // Com o cursor andando pelo texto, o leitor de tela ouve só o que mudou: a página, a coluna e o estilo do parágrafo.
  const lugarAnunciado = useRef<{ pagina: number; coluna: number; colunas: number; estilo: string } | null>(null)
  const tempoAnuncio = useRef<ReturnType<typeof setTimeout>>(undefined)
  function agendarAnuncio() {
    clearTimeout(tempoAnuncio.current)
    tempoAnuncio.current = setTimeout(() => {
      const vista = editor.current
      const lugar = vista?.lugarDoCursor()
      if (!vista || !lugar) return
      const estilo = formatoAtual.current?.estiloParagrafo ?? ""
      const antes = lugarAnunciado.current
      lugarAnunciado.current = { ...lugar, estilo }
      if (!antes || !area.current?.contains(document.activeElement)) return
      const partes: string[] = []
      if (lugar.pagina !== antes.pagina) partes.push("Página " + lugar.pagina)
      if (lugar.colunas > 1 && (lugar.coluna !== antes.coluna || lugar.pagina !== antes.pagina)) partes.push("coluna " + lugar.coluna + " de " + lugar.colunas)
      if (estilo && estilo !== antes.estilo) {
        const nome = catalogoEstilos(lerEstilos(origemEstilos.current), "paragrafo").find(e => e.id === estilo)?.nome
        if (nome) partes.push(nome)
      }
      if (partes.length) anunciar(partes.join(", "))
    }, 700)
  }
  useEffect(() => () => clearTimeout(tempoAnuncio.current), [])

  /** F6 e Shift+F6: a barra do livro, as ferramentas, os capítulos, o documento, o inspetor e a barra de status. */
  function pularRegiao(passo: 1 | -1) {
    const regioes = [...raiz.current?.querySelectorAll<HTMLElement>(
      ":scope > .tome-barra-livro, :scope > .tome-faixa, .tome-corpo > :is(.tome-painel, .tome-trilho), .tome-viewport, :scope > .tome-status") ?? []]
    if (!regioes.length) return
    const atual = regioes.findIndex(r => r.contains(document.activeElement))
    const alvo = regioes[atual < 0 ? (passo > 0 ? 0 : regioes.length - 1) : (atual + passo + regioes.length) % regioes.length]
    if (alvo.classList.contains("tome-viewport")) { editor.current?.view.focus(); return }
    const focavel = alvo.querySelector<HTMLElement>("[role=tab][aria-selected=true], button:not(:disabled):not([tabindex='-1']), input:not(:disabled), select, summary, a[href], [tabindex='0']:not(.tome-divisa)")
    focavel?.focus()
  }
  const contagem = useRef<ReturnType<typeof setTimeout>>(undefined)
  function contarAgora() {
    const view = editor.current?.view
    if (view) setPalavras(contarPalavras(view.state.doc.textBetween(0, view.state.doc.content.size, " ", " ")))
  }
  function agendarContagem() {
    clearTimeout(contagem.current)
    contagem.current = setTimeout(contarAgora, 400)
  }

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
    agendarHerdado()
    agendarAnuncio()
  }

  useEffect(() => {
    if (!palco.current || !papelaria.current || !area.current) return
    fonte.current = abrirPar(aberto.current.md, aberto.current.aux)
    const largura = larguraUtil(palco.current.parentElement) ?? 794
    livroAberto.current = livro.current
    const doc0 = fonte.current.doc, tema = livroAberto.current?.tema
    const inicial = tema ? doc0.type.create({ ...doc0.attrs, tomeEstilos: comTemaDoLivro(doc0.attrs.tomeEstilos, tema) }, doc0.content) : doc0
    const vista = new EditorPaginado(palco.current, area.current, papelaria.current, inicial, largura, {
      ...livroAberto.current?.texto ? { textoDoLivro: livroAberto.current.texto } : {},
      resolverImagem: src => guardadas.current.get(src) ?? recursos.current?.(src),
      ...inclusoes.current ? { resolverInclusao: (alvo: string) => inclusoes.current?.(alvo) } : {},
      receberImagens: arquivos => {
        if (!guardar.current) return false
        void inserirArquivos(arquivos)
        return true
      },
      aoMudarRecorte: setEmRecorte,
      abrirBusca,
      aoMudarSelecao: atualizarFormato,
      aoEditar: () => {
        setSujo(true)
        if (busca.current) { setResultado(null); setSubstituidas(null) }
        agendarContagem()
      },
      aoMudarPagina: (atual, total) => {
        if (totalAvisado.current !== total) { totalAvisado.current = total; contar.current?.(total) }
        setPagina(p => p.atual === atual && p.total === total ? p : { atual, total })
      },
      extras: [pluginLinksAutomaticos({
        nomes: () => links.current?.nomes ?? [],
        abrir: nome => links.current?.abrir(nome),
        abrirCofre: () => cofre.current?.abrir,
        aoApontar: () => apontar.current,
        aoMudarAtual: setLinkAtual,
      })],
    })
    editor.current = vista
    vista.definirEscala(escalaAtual.current)
    atualizarFormato(vista.view.state)
    setSujo(false)
    setResultado(null)
    contarAgora()
    return () => { clearTimeout(contagem.current); vista.fechar(); editor.current = null }
  }, [versao])

  // Uma nota incluída mudou no anfitrião (a função é outra): as páginas mostram o texto novo.
  const primeiraInclusao = useRef(true)
  useEffect(() => {
    if (primeiraInclusao.current) { primeiraInclusao.current = false; return }
    editor.current?.atualizarInclusoes()
  }, [resolverInclusao])

  useEffect(() => {
    editor.current?.definirEscala(escala)
    try { globalThis.localStorage?.setItem(CHAVE_ZOOM, String(escala)) } catch { /* fica só nesta sessão */ }
  }, [escala])

  function mudarZoom(passo: -1 | 0 | 1) {
    setEscala(atual => {
      if (passo === 0) return 1
      const i = ZOOM.indexOf(atual as typeof ZOOM[number])
      return ZOOM[Math.max(0, Math.min(ZOOM.length - 1, (i < 0 ? ZOOM.indexOf(1) : i) + passo))]
    })
  }

  useEffect(() => {
    const view = editor.current?.view
    if (view) definirNomes(view, links.current?.nomes ?? [])
  }, [nomes])

  useEffect(() => { mudou.current?.(sujo) }, [sujo])

  // O aviso (documento salvo, um comando que não deu) aparece por uns segundos sobre a página e some.
  useEffect(() => {
    if (!mensagem) return
    const t = setTimeout(() => setMensagem(""), 4000)
    return () => clearTimeout(t)
  }, [mensagem])

  const raiz = useRef<HTMLElement>(null)

  useImperativeHandle(ref, () => ({
    documento: () => {
      const vista = editor.current, original = fonte.current
      return vista && original ? serializar(vista.documentoAtual(), original) : null
    },
    salvar,
    irParaPagina: n => editor.current?.irParaPagina(n) ?? false,
    irParaPonto: (n, x, y, topoNaTela) => editor.current?.irParaPonto(n, x, y, topoNaTela) ?? false,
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

  function executar(comando: Command, focar = false): boolean {
    const view = editor.current?.view
    if (!view || view.composing) return false
    // Com `focar`, o foco volta ao texto depois do comando, como no Word (Ctrl+Z, digitação e setas seguem dali).
    const feito = comando(view.state, view.dispatch, view)
    if (feito && focar) view.focus()
    return feito
  }

  /** Colar pelo menu: a área de transferência do sistema, quando o navegador deixa; senão, o aviso do Ctrl+V. */
  async function colar(soTexto: boolean) {
    const vista = editor.current
    if (!vista) return
    try {
      if (!soTexto && navigator.clipboard.read) {
        const itens = await navigator.clipboard.read()
        const imagens: File[] = []
        for (const item of itens) {
          const tipo = item.types.find(t => t.startsWith("image/"))
          if (tipo) imagens.push(new File([await item.getType(tipo)], "imagem." + tipo.slice(6).replace("+xml", ""), { type: tipo }))
        }
        const html = itens.find(i => i.types.includes("text/html"))
        if (html) { vista.view.pasteHTML(await (await html.getType("text/html")).text()); return }
        if (imagens.length) { void inserirArquivos(imagens); return }
      }
      vista.view.pasteText(await navigator.clipboard.readText())
    } catch {
      setMensagem(soTexto ? "Para colar só o texto, use Ctrl+Shift+V." : "Para colar, use Ctrl+V.")
    }
  }

  function abrirMenuNoCursor() {
    const vista = editor.current
    if (!vista) return
    const ponto = vista.pontoDoCursor() ?? (() => { const r = viewport.current!.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 3 } })()
    setMenu(ponto)
  }

  /** Guarda cada imagem pelo anfitrião e a insere onde está o cursor, uma depois da outra. */
  async function inserirArquivos(arquivos: readonly File[]) {
    const guardarAgora = guardar.current
    if (!guardarAgora) return
    for (const arquivo of arquivos) {
      const tipo = arquivo.type || tipoDaImagem(arquivo.name) || ""
      if (!/^image\//u.test(tipo)) { setMensagem(`“${arquivo.name}” não é uma imagem.`); continue }
      if (arquivo.size > LIMITE_IMAGEM) { setMensagem(`“${arquivo.name}” passa de 25 MB.`); continue }
      try {
        const bytes = new Uint8Array(await arquivo.arrayBuffer())
        const tamanho = dimensoesDaImagem(bytes)
        const src = await guardarAgora({ nome: arquivo.name || "imagem." + (tipo.split("/")[1]?.replace("svg+xml", "svg") ?? "png"), tipo, bytes })
        if (!src || !editor.current) continue
        const anterior = guardadas.current.get(src)
        if (anterior) URL.revokeObjectURL(anterior.url)
        guardadas.current.set(src, { url: URL.createObjectURL(new Blob([bytes], { type: tipo })), largura: tamanho?.largura, altura: tamanho?.altura })
        executar(inserirImagem({ src, alt: "" }), true)
      } catch {
        setMensagem(`Não foi possível inserir “${arquivo.name}”.`)
      }
    }
  }

  const acoes: AcoesDeObjeto = {
    escolherImagem: guardarImagem ? () => escolherArquivo.current?.click() : undefined,
    alternarRecorte: () => { editor.current?.alternarRecorte() },
    emRecorte,
    medidas: () => editor.current?.medidasDoObjeto() ?? null,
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

  function serializar(completo: Node, original: Par): DocumentoSalvo {
    const tema = livroAberto.current?.tema
    const doc = tema ? completo.type.create({ ...completo.attrs, tomeEstilos: semTemaDoLivro(completo.attrs.tomeEstilos, tema) }, completo.content) : completo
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

  const desfazerRefazer = <>
    <button type="button" className="tome-icone-so" aria-label="Desfazer" title="Desfazer (Ctrl+Z)" onMouseDown={segurar}
      onClick={() => editor.current?.historico("desfazer")}><Icone nome="desfazer" /></button>
    <button type="button" className="tome-icone-so" aria-label="Refazer" title="Refazer (Ctrl+Y)" onMouseDown={segurar}
      onClick={() => editor.current?.historico("refazer")}><Icone nome="refazer" /></button>
  </>
  const pendente = sujo || !!alteradoFora
  // O estado de salvo: no Tome, um ponto e a palavra; com algo a gravar, vira o botão Salvar (Ctrl+S).
  const estadoSalvo = aoSalvar && (pendente || salvando
    ? <button type="button" className="tome-salvar" data-estado={salvando ? "salvando" : "pendente"} disabled={salvando} onClick={() => void salvar()}
      title="Salvar (Ctrl+S)"><span className="tome-ponto" aria-hidden="true" />{salvando ? "Salvando…" : "Salvar"}</button>
    : <span className="tome-salvo" role="status"><span className="tome-ponto" aria-hidden="true" />Salvo</span>)
  const direita = [{ id: "inspetor", nome: "Inspetor" }, ...paineis ?? []]
  const abaDaDireita = direita.some(p => p.id === abaDireita) ? abaDireita : "inspetor"
  const totalPaginas = paginas ? Math.max(paginas.livro, paginas.antes + pagina.total) : pagina.total

  return (
    <section ref={raiz} className="runas-tome" data-tome-anfitriao={anfitriao} aria-label={"Editor do Tome no " + NOME[anfitriao]} lang="pt-BR" onKeyDownCapture={e => {
      if (e.nativeEvent.isComposing) return
      if (e.key === "Escape" && painelBusca) { e.preventDefault(); fecharBusca(); return }
      if (e.key === "F6" && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault()
        pularRegiao(e.shiftKey ? -1 : 1)
        return
      }
      if ((e.key === "F10" && e.shiftKey || e.key === "ContextMenu") && area.current?.contains(document.activeElement)) {
        e.preventDefault()
        abrirMenuNoCursor()
        return
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "/" || e.code === "Slash")) {
        e.preventDefault()
        setProcurando(true)
        return
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && ["=", "+", "-", "0"].includes(e.key)) {
        e.preventDefault()
        mudarZoom(e.key === "0" ? 0 : e.key === "-" ? -1 : 1)
        return
      }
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
      {barraDoLivro && <header className="tome-barra-livro" data-tome-arrastar={barraDoLivro.janela ? "" : undefined}>
        {barraDoLivro.janela?.inicio}
        <span className="tome-marca" aria-hidden="true"><Icone nome="livro" /></span>
        <div className="tome-barra-titulo">{barraDoLivro.titulo}</div>
        {estadoSalvo}
        <div className="tome-barra-grupo tome-barra-historico" role="group" aria-label="Histórico">{desfazerRefazer}</div>
        <span className="tome-ferramentas-vao" />
        {/* Na tela estreita, as ações do anfitrião vão para um menu (regra 5: nada quebra nem passa da janela). */}
        {acoesDoAnfitriao && <div className="tome-barra-grupo tome-acoes-largas">{acoesDoAnfitriao}</div>}
        {acoesDoAnfitriao && <div className="tome-acoes-estreitas">
          <Suspenso rotulo="Ações" nome="Ações do livro" forma="pequeno" papel="dialog" classe="tome-acoes-menu">
            {() => <div className="tome-acoes-lista">
              {/* Com os botões da janela na barra, a tela de celular não tem lugar para o histórico: ele vem para cá. */}
              {barraDoLivro.janela && <div className="tome-acoes-historico" role="group" aria-label="Histórico">
                <button type="button" onMouseDown={segurar} onClick={() => editor.current?.historico("desfazer")}><Icone nome="desfazer" />Desfazer</button>
                <button type="button" onMouseDown={segurar} onClick={() => editor.current?.historico("refazer")}><Icone nome="refazer" />Refazer</button>
              </div>}
              {acoesDoAnfitriao}
            </div>}
          </Suspenso>
        </div>}
        {barraDoLivro.janela?.fim}
      </header>}
      <Faixa formato={formato} estilos={estilos} executar={executar} inserirQuebra={inserirQuebra} abrirBusca={abrirBusca}
        inspetor={{ id: inspetorId, aberto: inspetor, alternar: () => setInspetor(v => !v) }}
        capitulos={capitulos ? { id: inspetorId + "-capitulos", aberto: painelCapitulos, alternar: () => setPainelCapitulos(v => !v) } : undefined}
        extrasAbas={!barraDoLivro && <>{estadoSalvo}{desfazerRefazer}{acoesDoAnfitriao}</>}
        destinos={() => editor.current ? listarDestinos(editor.current.view.state) : []} avisar={setMensagem} abrirSecao={abrirSecao} acoes={acoes}
        procurar={() => setProcurando(true)} />
      {menu && <MenuDeContexto key={erro ? "com-erro" : "sem-erro"} x={menu.x} y={menu.y} fechar={() => { setMenu(null); setErro(null) }} itens={itensDoContexto({
        ortografia: erro && ortografia ? {
          ...erro,
          trocar: nova => { editor.current?.trocarPalavra(erro.palavra, nova) },
          adicionar: () => { ortografia.adicionar(erro.palavra); editor.current?.view.focus() },
        } : null,
        formato, estilos, executar, inserirQuebraLinha: inserirQuebra, temSelecao: !!editor.current && !editor.current.view.state.selection.empty, colar: t => void colar(t),
        recortar: () => { editor.current?.view.focus(); document.execCommand("cut") },
        copiar: () => { editor.current?.view.focus(); document.execCommand("copy") },
      })} />}
      {procurando && <ProcurarComando fechar={() => setProcurando(false)} comandos={comandosDoTome({
        formato, estilos, executar, abrirBusca, abrirSecao, inserirQuebraLinha: inserirQuebra, zoom: mudarZoom,
        irParaPagina: () => setPedirPagina(v => v + 1),
        alternarCapitulos: capitulos ? () => setPainelCapitulos(v => !v) : undefined,
        alternarInspetor: () => setInspetor(v => !v),
        salvar: aoSalvar ? () => void salvar() : undefined,
        historico: d => editor.current?.historico(d),
      })} />}
      <BarraSelecao editor={editor} formato={formato} executar={executar} />
      <input ref={escolherArquivo} type="file" hidden multiple accept="image/png,image/jpeg,image/gif,image/webp,image/avif,image/svg+xml,image/bmp"
        onChange={e => {
          const arquivos = [...e.currentTarget.files ?? []]
          e.currentTarget.value = ""
          if (arquivos.length) void inserirArquivos(arquivos)
        }} />
      <div className="tome-corpo">
        {capitulos && (painelCapitulos
          ? <nav className="tome-painel tome-painel-capitulos" id={inspetorId + "-capitulos"} aria-label="Capítulos" style={{ inlineSize: larguras.capitulos }}>
            {capitulos}
            <Divisa rotulo="Largura do painel de capítulos" lado="esquerda" largura={larguras.capitulos} mudar={n => larguras.mudar("capitulos", n)} />
          </nav>
          : <Trilho rotulo="Painel de capítulos" icone="painelEsquerdo" controla={inspetorId + "-capitulos"} abrir={() => setPainelCapitulos(true)} />)}
        <div className="tome-centro">
          {/* A busca flutua no canto de cima da área das páginas, numa linha só: abrir não move a página. */}
          {painelBusca && <form className="tome-busca" aria-label="Localizar e substituir" onSubmit={e => encontrar(e)}>
            <div className="tome-busca-linha">
              <input ref={busca} type="search" aria-label="Localizar no documento" placeholder="Localizar" value={termo} onChange={e => setTermo(e.target.value)} />
              <span className="tome-busca-contagem" role="status" aria-atomic="true">
                {substituidas !== null && (substituidas === 1 ? "1 trocada · " : substituidas + " trocadas · ")}
                {resultado && (resultado.total ? resultado.atual + " de " + resultado.total : "Nenhum")}
              </span>
              <button type="button" className="tome-icone-so" aria-label="Anterior" title="Anterior (Shift+F3)" disabled={!termo} onClick={() => encontrar(undefined, -1)}><Icone nome="acima" /></button>
              <button type="submit" className="tome-icone-so" aria-label="Próximo" title="Próximo (Enter ou F3)" disabled={!termo}><Icone nome="abaixo" /></button>
              <button type="button" className="tome-icone-so tome-busca-opcao" aria-pressed={maiusculas} aria-label="Diferenciar maiúsculas e minúsculas" title="Diferenciar maiúsculas e minúsculas" onClick={() => setMaiusculas(v => !v)}>Aa</button>
              <button type="button" className="tome-icone-so tome-busca-opcao" aria-pressed={palavraInteira} aria-label="Palavra inteira" title="Palavra inteira" onClick={() => setPalavraInteira(v => !v)}><span className="tome-palavra-inteira">ab</span></button>
              <button type="button" className="tome-icone-so" aria-pressed={painelBusca === "substituir"} aria-label="Substituir" title="Substituir (Ctrl+H)"
                onClick={() => setPainelBusca(p => p === "substituir" ? "localizar" : "substituir")}><Icone nome="substituir" /></button>
              <button type="button" className="tome-icone-so" aria-label="Fechar busca" title="Fechar (Esc)" onClick={fecharBusca}><Icone nome="fechar" /></button>
            </div>
            {painelBusca === "substituir" && <div className="tome-busca-linha">
              <input aria-label="Substituir por" placeholder="Substituir por" value={troca} onChange={e => setTroca(e.target.value)} />
              <button type="button" className="tome-pequeno" disabled={!termo} onClick={() => substituir(false)}>Substituir</button>
              <button type="button" className="tome-pequeno" disabled={!termo} onClick={() => substituir(true)}>Todas</button>
            </div>}
          </form>}
          <div className="tome-viewport" ref={viewport}>
            <EspacoDasPaginas.Provider value={espaco === null ? null : Math.floor(espaco / escala)}>
            {contexto?.antes && <div className="tome-contexto" style={{ zoom: escala === 1 ? undefined : escala }}>{contexto.antes}</div>}
            <div className="tome-palco" ref={palco} onContextMenu={e => {
              // No texto, o menu do Tome; em campos (a legenda de uma imagem, por exemplo), o do sistema.
              if (!editor.current || !area.current?.contains(e.target as globalThis.Node) || (e.target as Element).closest?.("input, textarea")) return
              // Com o corretor do anfitrião, o evento segue até ele, que manda a palavra errada e as sugestões.
              if (!ortografia) e.preventDefault()
              editor.current.cursorNoPonto(e.clientX, e.clientY)
              setErro(null)
              setMenu({ x: e.clientX, y: e.clientY })
              if (ortografia) {
                const parar = ortografia.aoClicar(p => { parar(); if (p.palavra) setErro(p) })
                setTimeout(parar, 1500)
              }
            }}>
              <div className="tome-papelaria" ref={papelaria} aria-hidden="true" />
              <div ref={area} />
            </div>
            {contexto?.depois && <div className="tome-contexto" style={{ zoom: escala === 1 ? undefined : escala }}>{contexto.depois}</div>}
            </EspacoDasPaginas.Provider>
          </div>
          {/* Os avisos flutuam sobre a página, presos acima da barra de status: não empurram o texto. */}
          <div className="tome-avisos">
            {mensagem && <div className="tome-mensagem" role="status">{mensagem}</div>}
            {linkAtual && <div className="tome-mensagem tome-dica-link" role="status">“{linkAtual}”: Alt+Enter ou Ctrl + clique abre.</div>}
          </div>
        </div>
        {inspetor
          ? <aside className="tome-painel tome-painel-direito" id={inspetorId} aria-label={direita.length > 1 ? "Painel da direita" : "Inspetor"} style={{ inlineSize: larguras.direito }}>
            <Divisa rotulo="Largura do painel da direita" lado="direita" largura={larguras.direito} mudar={n => larguras.mudar("direito", n)} />
            {direita.length > 1
              ? <div className="tome-painel-cabecalho tome-painel-abas" role="tablist" aria-label="Painel da direita">
                {direita.map(p => <button key={p.id} type="button" role="tab" id={inspetorId + "-aba-" + p.id} aria-selected={abaDaDireita === p.id}
                  aria-controls={inspetorId + "-conteudo"} tabIndex={abaDaDireita === p.id ? 0 : -1} onClick={() => setAbaDireita(p.id)}
                  onKeyDown={e => {
                    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
                    const i = (direita.findIndex(x => x.id === p.id) + (e.key === "ArrowRight" ? 1 : -1) + direita.length) % direita.length
                    setAbaDireita(direita[i].id)
                    e.currentTarget.parentElement?.querySelectorAll<HTMLElement>("[role=tab]")[i]?.focus()
                  }}>{p.nome}</button>)}
              </div>
              : <div className="tome-painel-cabecalho"><h2>Inspetor</h2><span className="tome-painel-subtitulo">{formato?.objeto ? (formato.objeto.tipo === "quadro" ? "caixa de texto" : "imagem ou forma") : "parágrafo e trecho"}</span></div>}
            <div id={inspetorId + "-conteudo"} className="tome-painel-conteudo" role={direita.length > 1 ? "tabpanel" : undefined}
              aria-labelledby={direita.length > 1 ? inspetorId + "-aba-" + abaDaDireita : undefined}>
              {abaDaDireita === "inspetor"
                ? <Inspetor id={inspetorId + "-campos"} formato={formato} executar={executar} estilos={estilos} pedida={secaoPedida} acoes={acoes} herdado={herdado} />
                : paineis?.find(p => p.id === abaDaDireita)?.conteudo}
            </div>
          </aside>
          : <Trilho rotulo="Inspetor" icone="inspetor" controla={inspetorId} abrir={() => setInspetor(true)} />}
      </div>
      <div className="tome-anuncio" role="status" aria-live="polite" aria-atomic="true">{anuncio}</div>
      <footer className="tome-status" aria-label="Barra de status">
        <IrParaPagina pedido={pedirPagina} atual={(paginas?.antes ?? 0) + pagina.atual} total={totalPaginas}
          ir={n => { const local = n - (paginas?.antes ?? 0); return local >= 1 && local <= pagina.total && !!editor.current?.irParaPagina(local) }} />
        {capitulo && <span className="tome-status-capitulo">Capítulo {capitulo.atual} de {capitulo.total}</span>}
        <span className="tome-status-palavras">{palavras.toLocaleString("pt-BR")} {palavras === 1 ? "palavra" : "palavras"}</span>
        <span className="tome-status-discreto">Português (Brasil)</span>
        <span className="tome-status-extra">{status}</span>
        <span className="tome-status-discreto tome-versao" title={NOME[anfitriao]}>Tome {VERSAO}</span>
        <div className="tome-zoom" role="group" aria-label="Zoom">
          <button type="button" className="tome-icone-so" aria-label="Diminuir zoom" title="Diminuir zoom (Ctrl+-)" disabled={escala <= ZOOM[0]} onClick={() => mudarZoom(-1)}><Icone nome="menos" /></button>
          <input type="range" min={0} max={ZOOM.length - 1} step={1} value={Math.max(0, (ZOOM as readonly number[]).indexOf(escala))} aria-label="Zoom"
            aria-valuetext={Math.round(escala * 100) + "%"} onChange={e => setEscala(ZOOM[Number(e.currentTarget.value)])} />
          <button type="button" className="tome-icone-so" aria-label="Aumentar zoom" title="Aumentar zoom (Ctrl++)" disabled={escala >= ZOOM[ZOOM.length - 1]} onClick={() => mudarZoom(1)}><Icone nome="mais" /></button>
          <button type="button" className="tome-zoom-valor" aria-label={"Zoom de " + Math.round(escala * 100) + "%: voltar a 100%"} title="Voltar a 100% (Ctrl+0)" onClick={() => mudarZoom(0)}>{Math.round(escala * 100)}%</button>
        </div>
      </footer>
    </section>
  )
}

/** "Página 13 de 64": clicar abre um campo para ir a outra página (Enter vai; Esc fecha). */
function IrParaPagina({ atual, total, ir, pedido }: { atual: number; total: number; ir: (n: number) => boolean; pedido: number }) {
  const [aberto, setAberto] = useState(false)
  const [texto, setTexto] = useState("")
  const [erro, setErro] = useState(false)
  const campo = useRef<HTMLInputElement>(null)
  useEffect(() => { if (pedido) { setTexto(String(atual)); setErro(false); setAberto(true) } }, [pedido]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (aberto) { campo.current?.focus(); campo.current?.select() } }, [aberto])
  if (!aberto) return <button type="button" className="tome-ir-pagina" title="Ir para a página" onClick={() => { setTexto(String(atual)); setErro(false); setAberto(true) }}>
    Página {atual} de {total}</button>
  return <form className="tome-ir-pagina-campo" onSubmit={e => {
    e.preventDefault()
    const n = Number(texto)
    if (Number.isInteger(n) && ir(n)) setAberto(false)
    else setErro(true)
  }}>
    <label>Ir para a página <input ref={campo} type="text" inputMode="numeric" value={texto} aria-invalid={erro} onChange={e => { setTexto(e.currentTarget.value); setErro(false) }}
      onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); setAberto(false) } }} onBlur={() => setAberto(false)} /></label>
    <span aria-live="polite">{erro ? "Página fora do capítulo" : "de " + total}</span>
  </form>
}
