import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react"
import { pintar } from "../paginas/pintar"
import type { Composicao } from "../paginas/paginar"
import { comporCapitulo } from "./contar"
import type { RecursoImagem } from "./vista"

export type CapituloInteiro = { id: string; nome: string; md: string; aux?: string | null }
const VAO = 16
const composicoes = new WeakMap<object, Composicao>()

/**
 * O documento inteiro numa rolagem só (B5): as páginas de todos os capítulos, compostas pelo mesmo motor do editor e
 * pintadas só perto da tela. Clicar numa página abre aquele capítulo nela, para editar.
 */
export function DocumentoInteiro({ capitulos, inicios, aoAbrir, resolverImagem }: {
  capitulos: readonly CapituloInteiro[]
  /** A página do livro em que cada capítulo começa (para o "Página 14" de cada um). */
  inicios?: readonly (number | undefined)[]
  aoAbrir: (indice: number, pagina: number) => void
  resolverImagem?: (src: string) => RecursoImagem | undefined
}) {
  return <section className="runas-tome tome-inteiro" aria-label="Documento inteiro">
    {capitulos.map((c, i) => <CapituloPintado key={c.id} capitulo={c} indice={i} inicio={inicios?.[i]} aoAbrir={aoAbrir} resolverImagem={resolverImagem} />)}
  </section>
}

function CapituloPintado({ capitulo, indice, inicio, aoAbrir, resolverImagem }: {
  capitulo: CapituloInteiro; indice: number; inicio?: number
  aoAbrir: (indice: number, pagina: number) => void; resolverImagem?: (src: string) => RecursoImagem | undefined
}) {
  const area = useRef<HTMLDivElement>(null)
  const [perto, setPerto] = useState(false)
  const composicao = useMemo(() => {
    let c = composicoes.get(capitulo)
    if (!c) {
      c = comporCapitulo(capitulo.md, capitulo.aux, src => {
        const r = resolverImagem?.(src)
        return r?.largura && r.altura ? { largura: r.largura, altura: r.altura } : undefined
      })
      composicoes.set(capitulo, c)
    }
    return c
  }, [capitulo, resolverImagem])
  const altura = composicao.paginas.reduce((h, p) => h + p.modelo.altura + VAO, 0)
  const largura = composicao.paginas[0]?.modelo.largura ?? 794

  // Só os capítulos perto da tela ficam pintados: um livro longo não enche a memória.
  useEffect(() => {
    const el = area.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setPerto(e.isIntersecting), { rootMargin: "1500px 0px" })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  useEffect(() => {
    const el = area.current
    if (!el || !perto) return
    pintar(el, composicao, { imagem: src => resolverImagem?.(src)?.url })
    return () => { el.replaceChildren() }
  }, [perto, composicao, resolverImagem])

  function clicar(e: MouseEvent) {
    const folha = (e.target as Element).closest(".tome-pagina")
    if (!folha?.parentElement) return
    aoAbrir(indice, [...folha.parentElement.children].indexOf(folha) + 1)
  }
  return <article className="tome-inteiro-capitulo" aria-label={capitulo.nome}>
    <header><h2>{capitulo.nome}</h2>{inicio !== undefined && <span>página {inicio}</span>}
      <button type="button" onClick={() => aoAbrir(indice, 1)}>Editar</button></header>
    <div ref={area} className="tome-inteiro-paginas" title="Clique numa página para editar ali" style={{ minHeight: altura, width: largura }} onClick={clicar} />
  </article>
}
