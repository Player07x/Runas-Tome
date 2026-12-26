import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { createPortal } from "react-dom"
import { CabecalhoDoCapitulo, CapitulosPintados, contarPaginas, escreverTom, exportarDocx, exportarEpub, exportarHtml, exportarMarkdown, exportarTexto, Icone, lerTom, LivroImpresso, TomeApp, type OpcoesImpressao, type CapituloTom, type CliqueNaPagina, type ControleTome, type DocumentoSalvo, type ImagemParaGuardar, type Tom } from "@runas/tome"
import type { EstadoAtualizacao } from "../compartilhado/atualizacoes"
import type { Aberto, FormatoExportado, PedidoDeMenu, PonteTome, Recente } from "../compartilhado/ipc"
import { Atualizacoes, AvisoAtualizacao } from "./Atualizacoes"
import { BarraDeTitulo } from "./BarraDeTitulo"
import { BotoesDaJanela, FaixaDaJanela, useBarra } from "./BotoesDaJanela"
import { Logo } from "./Logo"
import { chaveDoDestino, destinosDoLivro, guardarImagem, imagensParaExportar, livroNovo, mover, novoCapitulo, problemaNoNome, resolverImagens, titulosDoCapitulo, type CacheDeImagens } from "./livro"

declare global { interface Window { tome: PonteTome } }

/** “Exportar…”: o nome de cada formato na janela e o que ele leva (o PDF tem a janela própria). */
const FORMATOS_DO_LIVRO: Record<FormatoExportado, { rotulo: string; descricao: string }> = {
  docx: { rotulo: "Word (.docx)", descricao: "Para editar no Word ou no LibreOffice, com as páginas, os estilos e as notas." },
  epub: { rotulo: "EPUB", descricao: "Para ler num leitor de livros digitais. O texto se ajusta à tela." },
  html: { rotulo: "Página da web (.html)", descricao: "Um arquivo só, que abre em qualquer navegador, com as imagens dentro." },
  md: { rotulo: "Markdown (.md)", descricao: "O texto com títulos, listas e tabelas, para outro editor de notas." },
  txt: { rotulo: "Texto (.txt)", descricao: "Só as palavras, sem formatação." },
}
const ponte = window.tome

// O botão direito: o processo principal manda a palavra errada e as sugestões; no texto, o Tome pediu e põe no menu
// dele. Sem ninguém pedindo (um campo de diálogo, a tela Início), sai o menu do sistema.
const pedindoMenu = new Set<(pedido: PedidoDeMenu) => void>()
ponte.aoPedirMenu(pedido => {
  if (!pedindoMenu.size) return false
  for (const f of [...pedindoMenu]) f(pedido)
  return true
})
const ortografia = {
  aoClicar(fn: (pedido: PedidoDeMenu) => void) {
    pedindoMenu.add(fn)
    return () => { pedindoMenu.delete(fn) }
  },
  adicionar: (palavra: string) => ponte.adicionarPalavra(palavra),
}

type Livro = {
  tom: Tom
  nome: string
  /** Já tem arquivo (senão, o primeiro Salvar pergunta onde). */
  noDisco: boolean
  /** Capítulos novos, renomeados, movidos, apagados ou trocados com texto ainda não gravado. */
  alterado: boolean
}

export function App() {
  const [livro, setLivro] = useState<Livro | null>(null)
  const [atual, setAtual] = useState(0)
  // O documento inteiro numa rolagem só (B5): o capítulo aberto fica no editor, entre os outros pintados; clicar numa
  // página de outro capítulo passa a edição para ele, com o cursor no ponto clicado.
  const [inteiro, setInteiro] = useState(false)
  const pontoDestino = useRef<CliqueNaPagina | null>(null)
  const [editorSujo, setEditorSujo] = useState(false)
  const [aviso, setAviso] = useState("")
  const [recentes, setRecentes] = useState<Recente[]>([])
  const [carregando, setCarregando] = useState(true)
  const [renomear, setRenomear] = useState<{ nome: string; erro: string } | null>(null)
  const [atualizacao, setAtualizacao] = useState<EstadoAtualizacao | null>(null)
  const barra = useBarra()
  const [paginasAbertas, setPaginasAbertas] = useState<{ id: string; total: number } | null>(null)
  const contagens = useRef(new WeakMap<CapituloTom, number>()).current
  const [contados, setContados] = useState(0)
  const controle = useRef<ControleTome>(null)
  const destino = useRef<string | null>(null)
  const salvarComo = useRef(false)
  const dialogo = useRef<HTMLDialogElement>(null)
  const livroAtual = useRef(livro)
  livroAtual.current = livro

  const sujo = !!livro && (livro.alterado || editorSujo)
  // A pergunta "Salvar as mudanças?" antes de trocar de livro na mesma janela.
  const dialogoSalvar = useRef<HTMLDialogElement>(null)
  // O PDF: o que a janela Exportar PDF escolheu e, enquanto imprime, o livro pintado fora da tela.
  const dialogoPdf = useRef<HTMLDialogElement>(null)
  const dialogoExportar = useRef<HTMLDialogElement>(null)
  const [formato, setFormato] = useState<FormatoExportado>("docx")
  const [pdf, setPdf] = useState<{ perfil: OpcoesImpressao["perfil"]; sangria: string; marcas: boolean }>({ perfil: "tela", sangria: "3", marcas: true })
  const [imprimindo, setImprimindo] = useState<{ nome: string; tom: Tom; opcoes: OpcoesImpressao } | null>(null)
  const resposta = useRef<((r: "salvar" | "descartar" | "cancelar") => void) | null>(null)
  function perguntar(): Promise<"salvar" | "descartar" | "cancelar"> {
    return new Promise(resolver => {
      resposta.current = resolver
      dialogoSalvar.current?.showModal()
    })
  }
  function responder(r: "salvar" | "descartar" | "cancelar") {
    const f = resposta.current
    resposta.current = null
    if (dialogoSalvar.current?.open) dialogoSalvar.current.close()
    f?.(r)
  }
  /** Antes de trocar de livro: se há algo não salvo, pergunta. `false` se o usuário desistiu (ou o salvar não gravou). */
  async function liberar(): Promise<boolean> {
    if (!sujo) return true
    const r = await perguntar()
    if (r === "cancelar") return false
    return r === "salvar" ? salvar() : true
  }
  const liberarAgora = useRef(liberar)
  liberarAgora.current = liberar

  useEffect(() => { ponte.estado(sujo) }, [sujo])
  useEffect(() => {
    document.title = livro ? `${livro.nome}${sujo ? " •" : ""} — Runas-Tome` : "Runas-Tome"
  }, [livro, sujo])

  const carregar = useCallback((a: Aberto) => {
    try {
      const tom = lerTom(a.bytes)
      if (!tom.capitulos.length) tom.capitulos.push(novoCapitulo(tom))
      setLivro({ tom, nome: a.nome, noDisco: true, alterado: false })
      setAtual(0)
      setEditorSujo(false)
      setAviso("")
    } catch (erro) {
      setAviso(`Não foi possível abrir “${a.nome}”: ${erro instanceof Error ? erro.message : String(erro)}`)
    }
  }, [])

  const atualizarRecentes = useCallback(() => { void ponte.recentes().then(setRecentes) }, [])

  useEffect(() => {
    void ponte.atualizacao.estado().then(setAtualizacao)
    void ponte.inicial().then(a => { if (a) carregar(a) }, e => setAviso(String(e?.message ?? e))).finally(() => setCarregando(false))
    atualizarRecentes()
  }, [carregar, atualizarRecentes])
  useEffect(() => ponte.atualizacao.aoMudar(setAtualizacao), [])

  async function atualizar() {
    if (!atualizacao?.disponivel) return
    if (!window.confirm(`Baixar e instalar o Runas-Tome ${atualizacao.disponivel.versao}? O app reinicia no fim.`)) return
    try { await ponte.atualizacao.instalar() } catch (erro) { setAviso(mensagemDe(erro)) }
  }

  /** Leva o texto do editor para o livro em memória, sem gravar no disco. */
  function guardarCapitulo(): Livro | null {
    const l = livroAtual.current
    if (!l || !editorSujo) return l
    const doc = controle.current?.documento()
    if (!doc) return l
    const capitulos = l.tom.capitulos.map((c, i) => i === atual ? { ...c, md: doc.md, aux: doc.aux } : c)
    const novo = { ...l, tom: { ...l.tom, capitulos }, alterado: true }
    setLivro(novo)
    setEditorSujo(false)
    return novo
  }

  function irParaCapitulo(i: number, titulo?: string) {
    if (!livro) return
    if (i === atual) {
      if (titulo) controle.current?.irPara(titulo)
      // No documento inteiro, o capítulo aberto pode estar longe da tela: rola até ele.
      else if (inteiro) controle.current?.irParaPagina(1)
      return
    }
    guardarCapitulo()
    destino.current = titulo ?? null
    // No documento inteiro, sem título, o capítulo escolhido aparece a partir da primeira página.
    pontoDestino.current = inteiro && !titulo ? { pagina: 1 } : null
    setAtual(i)
  }

  useEffect(() => {
    if (destino.current) controle.current?.irPara(destino.current)
    destino.current = null
    const ponto = pontoDestino.current
    if (ponto) controle.current?.irParaPonto(ponto.pagina, ponto.x, ponto.y, ponto.topoNaTela)
    pontoDestino.current = null
  }, [atual, livro?.tom, inteiro])

  function alternarInteiro() {
    // O editor continua o mesmo ao entrar e ao sair: só os outros capítulos aparecem ou somem em volta dele.
    setInteiro(v => !v)
  }
  /** Um clique numa página pintada: aquele capítulo passa para o editor, com o cursor no ponto clicado. */
  function editarNoPonto(i: number, clique: CliqueNaPagina) {
    if (i === atual) return
    guardarCapitulo()
    pontoDestino.current = clique
    setAtual(i)
  }

  async function aoSalvar(doc: DocumentoSalvo): Promise<boolean> {
    const l = livroAtual.current
    if (!l) return false
    const como = salvarComo.current
    salvarComo.current = false
    const capitulos = l.tom.capitulos.map((c, i) => i === atual ? { ...c, md: doc.md, aux: doc.aux } : c)
    const tom = { ...l.tom, capitulos }
    const gravado = await ponte.gravar(escreverTom(tom), como || !l.noDisco, l.nome)
    if (!gravado) return false
    setLivro({ tom, nome: gravado.nome, noDisco: true, alterado: false })
    atualizarRecentes()
    return true
  }

  async function salvar(como = false): Promise<boolean> {
    salvarComo.current = como
    const ok = await controle.current?.salvar() ?? false
    salvarComo.current = false
    return ok
  }

  useEffect(() => {
    ponte.aoPedirSalvarEFechar(() => { void salvar().then(ok => { if (ok) ponte.fechar() }) })
    // Um .tom aberto pelo gerenciador de arquivos com o app já aberto: troca de livro nesta janela.
    ponte.aoPedirAbrir(() => {
      void liberarAgora.current().then(async ok => {
        if (!ok) return
        try { const a = await ponte.inicial(); if (a) carregar(a) } catch (erro) { setAviso(mensagemDe(erro)) }
      })
    })
  }, [])

  // Janela única, como no Office: abrir, criar e voltar ao Início trocam o livro desta janela.
  async function abrir(recente?: string) {
    if (!await liberar()) return
    try {
      const a = recente ? await ponte.abrirRecente(recente, true) : await ponte.abrir(true)
      if (a) carregar(a)
    } catch (erro) {
      setAviso(mensagemDe(erro))
    }
  }

  async function novo() {
    if (!await liberar()) return
    ponte.fecharLivro()
    setLivro({ tom: livroNovo(), nome: "Livro sem título", noDisco: false, alterado: false })
    setAtual(0)
    setEditorSujo(false)
  }

  async function inicio() {
    if (!await liberar()) return
    ponte.fecharLivro()
    setLivro(null)
    setEditorSujo(false)
    atualizarRecentes()
  }

  function mudarEstrutura(f: (tom: Tom) => { capitulos: CapituloTom[]; atual: number }) {
    const l = guardarCapitulo()
    if (!l) return
    const r = f(l.tom)
    setLivro({ ...l, tom: { ...l.tom, capitulos: r.capitulos }, alterado: true })
    setAtual(r.atual)
  }

  function confirmarNome(e: FormEvent) {
    e.preventDefault()
    if (!livro || !renomear) return
    const cap = livro.tom.capitulos[atual]
    const erro = problemaNoNome(livro.tom, renomear.nome, cap.id)
    if (erro) { setRenomear({ ...renomear, erro }); return }
    const nome = renomear.nome.trim()
    dialogo.current?.close()
    setRenomear(null)
    if (nome !== cap.nome) mudarEstrutura(tom => ({ capitulos: tom.capitulos.map((c, i) => i === atual ? { ...c, nome } : c), atual }))
  }

  useEffect(() => { if (renomear && !dialogo.current?.open) dialogo.current?.showModal() }, [renomear])

  // Atalhos do app; Ctrl+S é do editor (que chama o aoSalvar).
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing) return
      const k = e.key.toLowerCase()
      if (k === "o" && !e.shiftKey) { e.preventDefault(); void abrir() }
      else if (k === "n" && !e.shiftKey) { e.preventDefault(); void novo() }
      else if (k === "s" && e.shiftKey && livro) { e.preventDefault(); void salvar(true) }
    }
    window.addEventListener("keydown", tecla)
    return () => window.removeEventListener("keydown", tecla)
  })

  const capitulos = livro?.tom.capitulos ?? []
  const destinos = useMemo(() => destinosDoLivro(capitulos, atual), [capitulos, atual])
  const links = useMemo(() => ({
    nomes: [...destinos.values()].map(d => d.nome),
    abrir: (nome: string) => {
      const d = destinos.get(chaveDoDestino(nome))
      if (d) irParaCapitulo(d.indice, d.titulo)
    },
  }), [destinos, atual, editorSujo, livro])
  // As URLs das imagens passam de um estado do livro para o seguinte; as que saem do livro são liberadas.
  const cacheImagens = useRef<CacheDeImagens>(new Map())
  const imagens = useMemo(() => livro ? resolverImagens(livro.tom.imagens, cacheImagens.current) : null, [livro?.tom.imagens])
  /** A imagem que o editor inseriu vai para `imagens/` do livro em memória (e para o disco no próximo Salvar). */
  const guardarNoLivro = useCallback(async ({ nome, tipo, bytes }: ImagemParaGuardar): Promise<string | null> => {
    const l = livroAtual.current
    if (!l) return null
    const r = guardarImagem(l.tom.imagens, nome, tipo, bytes)
    if (r.imagens.size !== l.tom.imagens.size) {
      const novo = { ...l, tom: { ...l.tom, imagens: r.imagens }, alterado: true }
      livroAtual.current = novo
      setLivro(novo)
    }
    return r.caminho
  }, [])

  // Páginas de cada capítulo, para a página em que cada um começa: os fechados contam aos poucos, com a tela parada;
  // o aberto conta pelo editor, ao vivo.
  useEffect(() => {
    const faltam = capitulos.filter((c, i) => i !== atual && !contagens.has(c))
    if (!faltam.length) return
    const id = requestIdleCallback(() => {
      const c = faltam[0]
      try { contagens.set(c, contarPaginas(c.md, c.aux)) } catch { contagens.set(c, 1) }
      setContados(n => n + 1)
    }, { timeout: 500 })
    return () => cancelIdleCallback(id)
  }, [capitulos, atual, contados])
  const paginasDe = (c: CapituloTom, i: number) => i === atual && paginasAbertas?.id === c.id ? paginasAbertas.total : contagens.get(c)
  const inicios: (number | undefined)[] = []
  let soma = 1, conhecidas = true
  capitulos.forEach((c, i) => {
    inicios.push(conhecidas ? soma : undefined)
    const n = paginasDe(c, i)
    if (n === undefined) conhecidas = false
    else soma += n
  })
  const totalDoLivro = conhecidas ? soma - 1 : undefined
  // Fechando o livro (e saindo da janela), as URLs de todas as imagens são liberadas.
  const liberarImagens = () => { for (const r of cacheImagens.current.values()) URL.revokeObjectURL(r.url); cacheImagens.current.clear() }
  useEffect(() => { if (!livro) liberarImagens() }, [!livro])
  useEffect(() => liberarImagens, [])

  if (carregando) return <div className="app-tela"><FaixaDaJanela barra={barra} /><main className="app-inicio" aria-busy="true"><p>Abrindo…</p></main></div>

  if (!livro) {
    return (
      <div className="app-tela">
      <FaixaDaJanela barra={barra} />
      <main className="app-inicio">
        <section className="app-inicio-livros">
          <div className="app-marca">
            <Logo className="app-logo-grande" />
            <div>
              <h1>Runas-Tome</h1>
              <p className="app-suave">Livros escritos direto nas páginas, sem internet. Um livro é um arquivo <code>.tom</code>.</p>
            </div>
          </div>
          <div className="app-acoes">
            <button type="button" className="app-principal" onClick={() => void novo()}>Novo livro</button>
            <button type="button" onClick={() => void abrir()}>Abrir livro…</button>
          </div>
          {aviso && <p className="app-aviso" role="alert">{aviso}</p>}
          <section aria-labelledby="recentes-titulo" className="app-recentes">
            <h2 id="recentes-titulo">Abertos por último</h2>
            {recentes.length ? <ul>
              {recentes.map(r => <li key={r.caminho}>
                <button type="button" disabled={!r.existe} onClick={() => void abrir(r.caminho)}>
                  <span>{r.nome}</span><span className="app-suave">{r.existe ? r.caminho : "Arquivo não encontrado"}</span>
                </button>
                <button type="button" className="app-discreto" onClick={() => void ponte.esquecerRecente(r.caminho).then(atualizarRecentes)}
                  aria-label={`Tirar “${r.nome}” da lista`}>Tirar da lista</button>
              </li>)}
            </ul> : <p className="app-suave">Nenhum livro ainda.</p>}
          </section>
        </section>
        <div className="app-quadros">
          {atualizacao && <Atualizacoes estado={atualizacao} atualizar={() => void atualizar()} />}
          {barra && <BarraDeTitulo barra={barra} />}
        </div>
        <footer className="app-rodape app-suave">Runas-Tome {atualizacao?.versao}</footer>
      </main>
      </div>
    )
  }

  const cap = capitulos[atual]
  // O painel de capítulos do Tome: a lista, os títulos do capítulo aberto e, embaixo, os botões da estrutura.
  const painelCapitulos = <>
    <div className="tome-painel-cabecalho">
      <h2>Capítulos</h2>
      <div className="tome-painel-botoes">
        <button type="button" className="tome-pequeno" aria-pressed={inteiro} title="Todos os capítulos numa rolagem só; clique em qualquer página para editar ali"
          onClick={alternarInteiro}>Documento inteiro</button>
      </div>
    </div>
    <ol className="tome-lista-capitulos">
      {capitulos.map((c, i) => <li key={c.id}>
        <button type="button" data-capitulo={c.id} aria-current={i === atual} onClick={() => irParaCapitulo(i)}>
          <span className="tome-lista-numero">{i + 1}</span><span className="tome-lista-nome">{c.nome}</span>
          {inicios[i] !== undefined && <span className="tome-lista-pagina" aria-label={`página ${inicios[i]}`}>{inicios[i]}</span>}
        </button>
        {i === atual && titulosDoCapitulo(c).length > 1 && <ul className="tome-lista-titulos" aria-label={`Títulos de ${c.nome}`}>
          {titulosDoCapitulo(c).slice(1).map((t, k) => <li key={k} style={{ paddingInlineStart: `${(t.nivel - 1) * 12}px` }}>
            <button type="button" onClick={() => irParaCapitulo(i, t.texto)}><span className="tome-lista-nome">{t.texto}</span></button>
          </li>)}
        </ul>}
      </li>)}
    </ol>
    <div className="tome-painel-rodape" role="group" aria-label={`Capítulo aberto: ${cap.nome}`}>
      <button type="button" className="tome-pequeno" aria-label="Novo capítulo" title="Novo capítulo" onClick={() => mudarEstrutura(tom => ({ capitulos: [...tom.capitulos, novoCapitulo(tom)], atual: tom.capitulos.length }))}>
        <Icone nome="mais" />Novo</button>
      <span className="tome-ferramentas-vao" />
      <button type="button" className="tome-icone-so" aria-label="Renomear capítulo" title="Renomear capítulo" onClick={() => setRenomear({ nome: cap.nome, erro: "" })}><Icone nome="lapis" /></button>
      <button type="button" className="tome-icone-so" aria-label="Subir capítulo" title="Subir capítulo" disabled={atual === 0} onClick={() => mudarEstrutura(tom => ({ capitulos: mover(tom.capitulos, atual, atual - 1), atual: atual - 1 }))}><Icone nome="subir" /></button>
      <button type="button" className="tome-icone-so" aria-label="Descer capítulo" title="Descer capítulo" disabled={atual === capitulos.length - 1} onClick={() => mudarEstrutura(tom => ({ capitulos: mover(tom.capitulos, atual, atual + 1), atual: atual + 1 }))}><Icone nome="descer" /></button>
      <button type="button" className="tome-icone-so" aria-label="Excluir capítulo" title="Excluir capítulo" disabled={capitulos.length === 1} onClick={() => {
        if (window.confirm(`Excluir o capítulo “${cap.nome}”? O texto dele sai do livro quando você salvar.`)) {
          mudarEstrutura(tom => ({ capitulos: tom.capitulos.filter((_, i) => i !== atual), atual: Math.max(0, atual - 1) }))
        }
      }}><Icone nome="excluir" /></button>
    </div>
  </>
  function pedirExportacao() {
    if (!guardarCapitulo()) return
    dialogoExportar.current?.showModal()
  }

  /** O livro inteiro no formato escolhido, com o texto do capítulo aberto como está no editor (sem salvar o `.tom`). */
  async function exportarLivro(e: FormEvent) {
    e.preventDefault()
    dialogoExportar.current?.close()
    const l = guardarCapitulo()
    if (!l) return
    try {
      const capitulos = l.tom.capitulos.map(c => ({ md: c.md, aux: c.aux, titulo: c.nome.split("/").pop() }))
      const opcoes = { titulo: l.nome, imagem: imagensParaExportar(l.tom.imagens) }
      const texto = (s: string) => new TextEncoder().encode(s)
      const bytes = formato === "docx" ? exportarDocx(capitulos, opcoes)
        : formato === "epub" ? exportarEpub(capitulos, opcoes)
        : formato === "html" ? texto(exportarHtml(capitulos, opcoes))
        : formato === "md" ? texto(exportarMarkdown(capitulos))
        : texto(exportarTexto(capitulos))
      const caminho = await ponte.exportar(bytes, l.nome, formato)
      if (caminho) setAviso(`Livro exportado (${FORMATOS_DO_LIVRO[formato].rotulo}): ${caminho}`)
    } catch (e) {
      setAviso(`Não foi possível exportar: ${mensagemDe(e)}`)
    }
  }

  function pedirPdf() {
    if (!guardarCapitulo()) return
    dialogoPdf.current?.showModal()
  }

  function exportarPdf(e: FormEvent) {
    e.preventDefault()
    const l = guardarCapitulo()
    dialogoPdf.current?.close()
    if (!l || imprimindo) return
    const sangria = Number(pdf.sangria.replace(",", "."))
    // Na impressão, só o livro pintado sai (app.css): o resto da janela fica de fora.
    document.body.classList.add("tome-imprimindo")
    setImprimindo({ nome: l.nome, tom: l.tom, opcoes: { perfil: pdf.perfil, sangria: Number.isFinite(sangria) ? sangria : 3, marcas: pdf.marcas } })
  }

  function pararImpressao() {
    document.body.classList.remove("tome-imprimindo")
    setImprimindo(null)
  }

  async function imprimirPdf() {
    const pedido = imprimindo
    if (!pedido) return
    try {
      const caminho = await ponte.pdf(pedido.nome, pedido.opcoes.perfil)
      if (caminho) setAviso(`PDF salvo: ${caminho}`)
    } catch (e) {
      setAviso(`Não foi possível exportar o PDF: ${mensagemDe(e)}`)
    } finally {
      pararImpressao()
    }
  }

  const acoesDoLivro = <>
    <button type="button" className="tome-pequeno" onClick={() => void inicio()} title="Voltar à tela Início (recentes e atualizações)">Início</button>
    <button type="button" className="tome-pequeno" onClick={() => void novo()} title="Novo livro (Ctrl+N)">Novo livro</button>
    <button type="button" className="tome-pequeno" onClick={() => void abrir()} title="Abrir livro (Ctrl+O)">Abrir…</button>
    <button type="button" className="tome-pequeno" onClick={() => void salvar(true)} title="Salvar como (Ctrl+Shift+S)">Salvar como…</button>
    <button type="button" className="tome-pequeno" onClick={pedirExportacao} title="O livro inteiro em Word, EPUB, HTML, Markdown ou texto">Exportar…</button>
    <button type="button" className="tome-pequeno" onClick={pedirPdf} disabled={Boolean(imprimindo)} title="O livro inteiro em PDF, para a tela ou para a gráfica">Exportar PDF…</button>
  </>
  return (
    <div className="app-livro">
      {aviso && <p className="app-aviso" role="alert">{aviso} <button type="button" className="app-discreto" onClick={() => setAviso("")}>Fechar aviso</button></p>}
      <div className="app-corpo">
        <main className="app-editor">
          {<TomeApp key={cap.id} ref={controle} anfitriao="sozinho" documento={{ md: cap.md, aux: cap.aux }} aoSalvar={aoSalvar}
            barraDoLivro={{
              titulo: <><b>{livro.nome}</b><span aria-hidden="true">›</span><span>{cap.nome}</span></>,
              janela: (barra?.modo ?? ponte.janela.modo) === "sistema" ? undefined : { inicio: <BotoesDaJanela barra={barra} lado="inicio" />, fim: <BotoesDaJanela barra={barra} lado="fim" /> },
            }}
            acoes={acoesDoLivro} ortografia={ortografia} capitulos={painelCapitulos} capitulo={{ atual: atual + 1, total: capitulos.length }}
            alteradoFora={livro.alterado || !livro.noDisco} aoMudar={setEditorSujo} linksAutomaticos={links} resolverImagem={imagens?.resolver} guardarImagem={guardarNoLivro}
            paginas={inicios[atual] !== undefined && totalDoLivro !== undefined ? { antes: inicios[atual]! - 1, livro: totalDoLivro } : undefined}
            aoContarPaginas={total => setPaginasAbertas({ id: cap.id, total })}
            status={atualizacao && <AvisoAtualizacao estado={atualizacao} atualizar={() => void atualizar()} />}
            contexto={inteiro ? {
              antes: <>
                <CapitulosPintados capitulos={capitulos.slice(0, atual)} inicios={inicios} aoClicar={editarNoPonto} resolverImagem={imagens?.resolver} />
                <div className="tome-inteiro-ativo"><CabecalhoDoCapitulo nome={cap.nome} inicio={inicios[atual]} editando /></div>
              </>,
              depois: atual < capitulos.length - 1 ? <CapitulosPintados capitulos={capitulos.slice(atual + 1)} primeiro={atual + 1} inicios={inicios} aoClicar={editarNoPonto} resolverImagem={imagens?.resolver} /> : undefined,
            } : undefined} />}
        </main>
      </div>
      <dialog ref={dialogoSalvar} className="app-dialogo" aria-labelledby="salvar-titulo" aria-describedby="salvar-detalhe"
        onCancel={e => { e.preventDefault(); responder("cancelar") }}>
        <form onSubmit={e => { e.preventDefault(); responder("salvar") }}>
          <h2 id="salvar-titulo">Salvar as mudanças em “{livro.nome}”?</h2>
          <p id="salvar-detalhe" className="app-suave">As mudanças que não forem salvas se perdem.</p>
          <div className="app-acoes">
            <button type="submit" className="app-principal" autoFocus>Salvar</button>
            <button type="button" onClick={() => responder("descartar")}>Não salvar</button>
            <button type="button" onClick={() => responder("cancelar")}>Cancelar</button>
          </div>
        </form>
      </dialog>
      <dialog ref={dialogoExportar} className="app-dialogo" aria-labelledby="exportar-titulo">
        <form onSubmit={e => void exportarLivro(e)}>
          <h2 id="exportar-titulo">Exportar o livro</h2>
          <fieldset className="app-opcoes">
            <legend>Formato</legend>
            {(Object.keys(FORMATOS_DO_LIVRO) as FormatoExportado[]).map(f => (
              <label key={f} className="app-opcao"><input type="radio" name="exportar-formato" checked={formato === f} onChange={() => setFormato(f)} />
                <span><b>{FORMATOS_DO_LIVRO[f].rotulo}</b><small className="app-suave">{FORMATOS_DO_LIVRO[f].descricao}</small></span></label>
            ))}
          </fieldset>
          <div className="app-acoes">
            <button type="submit" className="app-principal" autoFocus>Exportar</button>
            <button type="button" onClick={() => dialogoExportar.current?.close()}>Cancelar</button>
          </div>
        </form>
      </dialog>
      <dialog ref={dialogoPdf} className="app-dialogo" aria-labelledby="pdf-titulo">
        <form onSubmit={exportarPdf}>
          <h2 id="pdf-titulo">Exportar PDF</h2>
          <fieldset className="app-opcoes">
            <legend>Para onde vai o PDF</legend>
            <label className="app-opcao"><input type="radio" name="pdf-perfil" checked={pdf.perfil === "tela"} onChange={() => setPdf({ ...pdf, perfil: "tela" })} />
              <span><b>Tela</b><small className="app-suave">Para ler no computador ou mandar. Os títulos viram marcadores.</small></span></label>
            <label className="app-opcao"><input type="radio" name="pdf-perfil" checked={pdf.perfil === "grafica"} onChange={() => setPdf({ ...pdf, perfil: "grafica" })} />
              <span><b>Gráfica</b><small className="app-suave">Para imprimir: o papel passa do corte (sangria) e pode levar marcas de corte.</small></span></label>
          </fieldset>
          {pdf.perfil === "grafica" && <>
            <label>Sangria (mm, de 0 a 10)<input type="number" min={0} max={10} step={0.5} inputMode="decimal" value={pdf.sangria} onChange={e => setPdf({ ...pdf, sangria: e.target.value })} /></label>
            <label className="app-opcao"><input type="checkbox" checked={pdf.marcas} onChange={e => setPdf({ ...pdf, marcas: e.target.checked })} /><span>Marcas de corte nos cantos</span></label>
            <p className="app-suave">As cores saem em RGB. Se a gráfica pedir CMYK ou PDF/X, ela converte o arquivo.</p>
          </>}
          <div className="app-acoes">
            <button type="submit" className="app-principal" autoFocus>Exportar</button>
            <button type="button" onClick={() => dialogoPdf.current?.close()}>Cancelar</button>
          </div>
        </form>
      </dialog>
      {imprimindo && createPortal(<div className="app-impressao">
        <LivroImpresso titulo={imprimindo.nome} impressao={imprimindo.opcoes} resolverImagem={imagens?.resolver}
          capitulos={imprimindo.tom.capitulos.map(c => ({ md: c.md, aux: c.aux }))}
          aoFicarPronto={() => void imprimirPdf()} aoFalhar={e => { setAviso(`Não foi possível exportar o PDF: ${e.message}`); pararImpressao() }} />
      </div>, document.body)}
      {imprimindo && <p className="app-aviso" role="status">Preparando o PDF…</p>}
      <dialog ref={dialogo} className="app-dialogo" aria-labelledby="renomear-titulo" onClose={() => setRenomear(null)}>
        {renomear && <form onSubmit={confirmarNome}>
          <h2 id="renomear-titulo">Renomear capítulo</h2>
          <label>Nome do capítulo<input autoFocus value={renomear.nome} aria-invalid={!!renomear.erro} aria-describedby="renomear-erro"
            onChange={e => setRenomear({ nome: e.target.value, erro: "" })} /></label>
          <p id="renomear-erro" className="app-aviso" role="alert">{renomear.erro}</p>
          <div className="app-acoes">
            <button type="submit" className="app-principal">Renomear</button>
            <button type="button" onClick={() => dialogo.current?.close()}>Cancelar</button>
          </div>
        </form>}
      </dialog>
    </div>
  )
}

function mensagemDe(erro: unknown): string {
  return erro instanceof Error ? erro.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(erro)
}
