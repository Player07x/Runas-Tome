import { useEffect, useRef, useState, type CSSProperties } from "react"
import type { EstiloDoLivro } from "../nucleo/estilos"
import { pintar } from "../paginas/pintar"
import { CSS_IMPRESSAO, cssDasPaginas, vestirFolhas, type OpcoesImpressao } from "../exportar/impressao"
import { comporLivro, type CapituloDoLivro } from "./contar"
import type { RecursoImagem } from "./vista"

/**
 * O papel do Tome, e não o tema do anfitrião: com o app no escuro, o PDF continua com o papel claro. O tema do
 * capítulo (cor do papel e do texto) vale por cima, na própria folha.
 */
const PAPEL = {
  "--text": "#30251e", "--panel": "#fffdf8", "--panel-2": "#f0e5cc", "--line": "#bea56f", "--line-strong": "#99814e", "--highlight": "#f3d37e",
  color: "#30251e",
} as CSSProperties

/** Espera um quadro de pintura (numa janela escondida não há quadros: aí, um instante). */
const quadro = (janela: Window) => new Promise<void>(resolve => { janela.requestAnimationFrame(() => resolve()); janela.setTimeout(resolve, 100) })

export type LivroImpressoProps = {
  /** Os capítulos, na ordem do livro. */
  capitulos: readonly CapituloDoLivro[]
  /** O nome do livro, para o campo `{livro}` dos cabeçalhos e rodapés. */
  titulo?: string
  /** O perfil do PDF: para a tela, ou para a gráfica com sangria e marcas de corte. */
  impressao: OpcoesImpressao
  resolverImagem?: (src: string) => RecursoImagem | undefined
  resolverInclusao?: (alvo: string) => string | null | undefined
  estiloDoLivro?: EstiloDoLivro
  /** As folhas estão pintadas, com as imagens e as fontes: o anfitrião já pode imprimir. */
  aoFicarPronto: (pronto: { folhas: number }) => void
  aoFalhar?: (erro: Error) => void
}

/**
 * O livro inteiro pronto para imprimir (fase 6): todas as folhas de uma vez, a numeração seguindo de um capítulo ao
 * outro, cada folha vestida para o perfil e as regras `@page` que dão a cada uma a página do seu tamanho. Fica no
 * lugar em que o anfitrião o põe; na impressão, o anfitrião esconde o resto da janela e imprime (no PC, `printToPDF`).
 * Trocar as props não pinta de novo: monte outro para outro PDF.
 */
export function LivroImpresso({ capitulos, titulo, impressao, resolverImagem, resolverInclusao, estiloDoLivro, aoFicarPronto, aoFalhar }: LivroImpressoProps) {
  const area = useRef<HTMLDivElement>(null)
  const [css, setCss] = useState("")
  const avisos = useRef({ aoFicarPronto, aoFalhar })
  avisos.current = { aoFicarPronto, aoFalhar }

  useEffect(() => {
    const raiz = area.current
    if (!raiz) return
    const doc = raiz.ownerDocument, janela = doc.defaultView!
    let cancelado = false
    void (async () => {
      try {
        // O compositor mede com as fontes carregadas.
        await doc.fonts?.ready
        if (cancelado) return
        const composicoes = comporLivro(capitulos, {
          titulo, inclusao: resolverInclusao, estiloDoLivro,
          dimensoesImagem: src => {
            const r = resolverImagem?.(src)
            return r?.largura && r.altura ? { largura: r.largura, altura: r.altura } : undefined
          },
        })
        const partes = composicoes.map(composicao => {
          const parte = doc.createElement("div")
          pintar(parte, composicao, { imagem: src => resolverImagem?.(src)?.url })
          return parte
        })
        raiz.replaceChildren(...partes)
        const tamanhos = vestirFolhas(raiz, impressao)
        if (!tamanhos.length) throw new Error("O livro não tem páginas para imprimir.")
        setCss(CSS_IMPRESSAO + cssDasPaginas(tamanhos))
        await Promise.all([...raiz.querySelectorAll("img")].map(img => img.decode().catch(() => undefined)))
        await doc.fonts?.ready
        await quadro(janela)
        await quadro(janela)
        if (!cancelado) avisos.current.aoFicarPronto({ folhas: tamanhos.length })
      } catch (erro) {
        if (!cancelado) avisos.current.aoFalhar?.(erro instanceof Error ? erro : new Error(String(erro)))
      }
    })()
    return () => { cancelado = true; raiz.replaceChildren() }
    // Pinta uma vez: o PDF é feito do que o livro tinha ao abrir (ver o comentário da função).
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return <>
    {css && <style data-tome-impressao="">{css}</style>}
    {/* Na tela, o PDF leva as tags e os marcadores, que o Chromium tira da árvore de acessibilidade: a superfície fica
        nela (o anfitrião esconde o resto da janela enquanto imprime). Na gráfica, fica de fora. */}
    <div ref={area} className="runas-tome tome-paginas-impressas" style={PAPEL} aria-hidden={impressao.perfil === "grafica" || undefined} />
  </>
}
