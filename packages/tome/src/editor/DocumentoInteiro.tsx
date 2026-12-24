import { useContext, useEffect, useMemo, useRef, useState, type MouseEvent } from "react"
import { pintar } from "../paginas/pintar"
import type { Composicao } from "../paginas/paginar"
import { comporCapitulo } from "./contar"
import { EspacoDasPaginas } from "./espaco"
import type { RecursoImagem } from "./vista"
import { mm } from "../paginas/medir"
import { LIMITES_PAPEL, type EstiloDoLivro } from "../nucleo/estilos"

export type CapituloInteiro = { id: string; nome: string; md: string; aux?: string | null }
const VAO = 16
/** Composições por capítulo e pela largura da página (a do editor ao lado, ou a do livro). */
const composicoes = new WeakMap<object, Map<string, { inclusao: Comum["resolverInclusao"]; composicao: Composicao }>>()

/**
 * Onde caiu um clique numa página pintada: a página do capítulo (contada de 1), o ponto nela em px da folha (sem zoom;
 * sem ponto, o começo da página) e onde o topo da folha estava na janela. O editor que abre no lugar usa isso para pôr
 * o cursor ali sem a tela pular.
 */
export type CliqueNaPagina = { pagina: number; x?: number; y?: number; topoNaTela?: number }

type Comum = {
  /** A página do livro em que cada capítulo começa (para o "página 14" de cada um), pelo índice no livro. */
  inicios?: readonly (number | undefined)[]
  resolverImagem?: (src: string) => RecursoImagem | undefined
  /**
   * O Markdown de uma nota incluída (`![[Nota]]` sozinho na linha), como no editor. Trocar a função (porque uma nota
   * mudou) compõe de novo os capítulos.
   */
  resolverInclusao?: (alvo: string) => string | null | undefined
  /** O estilo do livro, por baixo do tema de cada capítulo (como no editor). */
  estiloDoLivro?: EstiloDoLivro
}

/**
 * O documento inteiro numa rolagem só (B5), só leitura: as páginas de todos os capítulos, compostas pelo mesmo motor
 * do editor e pintadas só perto da tela. Clicar numa página abre aquele capítulo nela.
 */
export function DocumentoInteiro({ capitulos, inicios, aoAbrir, resolverImagem, resolverInclusao, estiloDoLivro }: Comum & {
  capitulos: readonly CapituloInteiro[]
  aoAbrir: (indice: number, pagina: number) => void
}) {
  return <section className="runas-tome tome-inteiro" aria-label="Documento inteiro">
    <CapitulosPintados capitulos={capitulos} inicios={inicios} resolverImagem={resolverImagem} resolverInclusao={resolverInclusao} estiloDoLivro={estiloDoLivro} aoClicar={(i, c) => aoAbrir(i, c.pagina)} />
  </section>
}

/**
 * Capítulos pintados (só leitura) de um trecho do livro, a partir do capítulo `primeiro`. No documento inteiro
 * editável, eles vêm antes e depois do capítulo que está no editor, na mesma rolagem.
 */
export function CapitulosPintados({ capitulos, primeiro = 0, inicios, aoClicar, resolverImagem, resolverInclusao, estiloDoLivro }: Comum & {
  capitulos: readonly CapituloInteiro[]
  /** O índice no livro do primeiro capítulo da lista. */
  primeiro?: number
  aoClicar: (indice: number, clique: CliqueNaPagina) => void
}) {
  return <>{capitulos.map((c, i) => <CapituloPintado key={c.id} capitulo={c} indice={primeiro + i} inicio={inicios?.[primeiro + i]} aoClicar={aoClicar} resolverImagem={resolverImagem} resolverInclusao={resolverInclusao} estiloDoLivro={estiloDoLivro} />)}</>
}

/** O cabeçalho de um capítulo no documento inteiro: o nome, a página do livro em que começa e se está no editor. */
export function CabecalhoDoCapitulo({ nome, inicio, editando, aoEditar }: { nome: string; inicio?: number; editando?: boolean; aoEditar?: () => void }) {
  return <header className="tome-inteiro-cabecalho" data-editando={editando || undefined}>
    <h2>{nome}</h2>{inicio !== undefined && <span>página {inicio}</span>}
    {editando ? <span className="tome-inteiro-editando">Editando</span> : aoEditar && <button type="button" onClick={aoEditar}>Editar</button>}
  </header>
}

function CapituloPintado({ capitulo, indice, inicio, aoClicar, resolverImagem, resolverInclusao, estiloDoLivro }: Comum & {
  capitulo: CapituloInteiro; indice: number; inicio?: number
  aoClicar: (indice: number, clique: CliqueNaPagina) => void
}) {
  const area = useRef<HTMLDivElement>(null)
  const [perto, setPerto] = useState(false)
  const espaco = useContext(EspacoDasPaginas) ?? Number.MAX_SAFE_INTEGER
  // Cada capítulo tem a página do seu tema; a chave é o espaço até a folha mais larga que o tema aceita.
  const chave = String(Math.min(espaco, Math.ceil(mm(LIMITES_PAPEL.max)))) + "|" + JSON.stringify(estiloDoLivro ?? null)
  const composicao = useMemo(() => {
    let porLargura = composicoes.get(capitulo)
    if (!porLargura) composicoes.set(capitulo, porLargura = new Map())
    let c = porLargura.get(chave)
    if (!c || c.inclusao !== resolverInclusao) {
      c = { inclusao: resolverInclusao, composicao: comporCapitulo(capitulo.md, capitulo.aux, src => {
        const r = resolverImagem?.(src)
        return r?.largura && r.altura ? { largura: r.largura, altura: r.altura } : undefined
      }, espaco, resolverInclusao, estiloDoLivro) }
      porLargura.set(chave, c)
    }
    return c.composicao
  }, [capitulo, resolverImagem, resolverInclusao, estiloDoLivro, chave])
  const altura = composicao.paginas.reduce((h, p) => h + p.modelo.altura + VAO, 0)
  // Com seções de folhas diferentes, a área tem a largura da mais larga (as outras ficam no centro).
  const largura = composicao.paginas.reduce((maior, p) => Math.max(maior, p.modelo.largura), 0) || 794

  // Só os capítulos perto da tela ficam pintados: um livro longo não enche a memória. A conta é feita aqui, pela caixa
  // do capítulo, e refeita quando algo rola ou o observador avisa (ele sozinho não avisa com a janela escondida).
  useEffect(() => {
    const el = area.current
    if (!el) return
    const doc = el.ownerDocument
    const conferir = () => {
      const r = el.getBoundingClientRect(), h = doc.defaultView?.innerHeight ?? 0
      setPerto(r.bottom > -1500 && r.top < h + 1500)
    }
    conferir()
    const io = new IntersectionObserver(conferir, { rootMargin: "1500px 0px" })
    io.observe(el)
    doc.addEventListener("scroll", conferir, { capture: true, passive: true })
    return () => { io.disconnect(); doc.removeEventListener("scroll", conferir, { capture: true }) }
  }, [])
  useEffect(() => {
    const el = area.current
    if (!el || !perto) return
    pintar(el, composicao, { imagem: src => resolverImagem?.(src)?.url })
    return () => { el.replaceChildren() }
  }, [perto, composicao, resolverImagem])

  function clicar(e: MouseEvent) {
    const folha = (e.target as Element).closest(".tome-pagina")
    if (!(folha instanceof HTMLElement) || !folha.parentElement) return
    const r = folha.getBoundingClientRect()
    // Com zoom, a folha aparece maior que a largura dela; o ponto volta para px da folha.
    const escala = folha.offsetWidth ? r.width / folha.offsetWidth : 1
    aoClicar(indice, { pagina: [...folha.parentElement.children].indexOf(folha) + 1, x: (e.clientX - r.left) / escala, y: (e.clientY - r.top) / escala, topoNaTela: r.top })
  }
  return <article className="tome-inteiro-capitulo" aria-label={capitulo.nome}>
    <CabecalhoDoCapitulo nome={capitulo.nome} inicio={inicio} aoEditar={() => aoClicar(indice, { pagina: 1, topoNaTela: area.current?.getBoundingClientRect().top })} />
    <div ref={area} className="tome-inteiro-paginas" title="Clique numa página para editar ali" style={{ minHeight: altura, width: largura }} onClick={clicar} />
  </article>
}
