import { useCallback, useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { EditorState, Selection, TextSelection } from "prosemirror-state"
import { LivroImpresso, TomeApp } from "../../packages/tome/src/index"
import { EditorView } from "prosemirror-view"
import { EditorPaginado, modeloEditavel } from "../../packages/tome/src/editor/vista"
import { estadoFormatacao } from "../../packages/tome/src/editor/formatacao"
import { lerMarkdown } from "../../packages/tome/src/nucleo/markdown/ler"
import { carregar } from "./fontes"
import { montarLivroSintetico } from "./livro-do-motor"
import "../../packages/tome/src/editor/tome.css"

const app = document.getElementById("app")!
const amostra = `# Prova de edição paginada

Uma frase curta.

Segunda linha para selecionar com o teclado.

${Array.from({ length: 82 }, (_, i) =>
  `Parágrafo ${i + 1} da prova de edição. O texto passa para a página seguinte conforme o espaço da folha.`).join("\n\n")}

A referência safira giratória aparece longe do começo.
`

// `?amostra=referencias`: tabelas, notas de rodapé, sumário e referências cruzadas, com texto escrito para o teste.
const amostraReferencias = `# Manual de prova

\`\`\`table-of-contents
\`\`\`

## Primeira parte

Um parágrafo com uma nota de rodapé[^1] e outra nota no próprio texto^[Nota curta escrita na linha.].

| Item | Peso | Preço |
| :--- | :---: | ---: |
| Corda | 2 | 10 |
| Lanterna | 1 | 25 |

A segunda parte começa em [[#Segunda parte]], e o parágrafo com âncora está em [[#^alvo-teste]].

${Array.from({ length: 30 }, (_, i) => `Parágrafo de passagem ${i + 1}, para a segunda parte cair noutra página.`).join("\n\n")}

## Segunda parte

### Uma subseção

Um parágrafo com âncora no fim. ^alvo-teste

[^1]: Texto da primeira nota.
`

// `?amostra=imagens`: formas, uma caixa de texto e um balão, com texto escrito para o teste (as imagens de arquivo
// entram coladas, arrastadas ou pelo botão Imagem, e ficam na memória da página).
const amostraImagens = `# Prova de imagens e formas

${Array.from({ length: 6 }, (_, i) => `Parágrafo ${i + 1} antes das formas. O texto corre pela coluna e mostra como as imagens e caixas mudam o lugar das linhas na página.`).join("\n\n")}

> [!quadro]
> Uma caixa de texto ao lado do parágrafo, com o texto de fora correndo em volta dela.

${Array.from({ length: 10 }, (_, i) => `Parágrafo ${i + 7} depois da caixa. Mais texto para encher a página e ver a volta do texto em torno dos objetos.`).join("\n\n")}
`

function resumo(valores: number[]) {
  const s = [...valores].sort((a, b) => a - b)
  return { mediana: s[Math.floor(s.length * 0.5)], p95: s[Math.floor(s.length * 0.95)], max: s.at(-1) }
}

const quadro = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

async function medir() {
  app.className = "runas-tome"
  const viewport = document.createElement("div")
  const palco = document.createElement("div")
  const folhas = document.createElement("div")
  const area = document.createElement("div")
  viewport.className = "tome-viewport"
  palco.className = "tome-palco"
  folhas.className = "tome-papelaria"
  folhas.setAttribute("aria-hidden", "true")
  palco.append(folhas, area)
  viewport.append(palco)
  app.append(viewport)
  const largura = viewport.clientWidth - 16
  const doc = montarLivroSintetico(modeloEditavel(largura))
  const t = performance.now()
  const editor = new EditorPaginado(palco, area, folhas, doc, viewport.clientWidth - 16, {
    aoMudarSelecao: estadoFormatacao,
  })
  void area.offsetHeight
  const abrir = performance.now() - t
  const paginas = editor.paginas()
  const view = editor.view
  const pontos: number[] = []
  view.state.doc.descendants((no, pos) => { if (no.isTextblock && no.content.size > 10) pontos.push(pos + 4) })
  const cadencia = new URLSearchParams(location.search).has("cadencia")
  const divisa = Selection.findFrom(view.state.doc.resolve(view.state.doc.firstChild!.nodeSize), -1, true)!.head
  const posicoes = [pontos[3], ...(cadencia ? [divisa] : []), pontos[Math.floor(pontos.length / 2)], pontos.at(-5)!]
  const etapas = ["comeco", ...(cadencia ? ["divisa"] : []), "meio", "fim"]
  const digitacao: Record<string, ReturnType<typeof resumo> & { estado: ReturnType<typeof resumo>; vista: ReturnType<typeof resumo>; ateProximoQuadro?: ReturnType<typeof resumo>; trabalhoDoEditor?: ReturnType<typeof resumo> }> = {}
  let delta = 0
  for (let i = 0; i < posicoes.length; i++) {
    let pos = posicoes[i] + delta
    view.focus()
    const selecao = TextSelection.create(view.state.doc, pos)
    view.dispatch(view.state.tr.setSelection(selecao).scrollIntoView())
    await quadro()
    const medicoes: number[] = [], estado: number[] = [], vista: number[] = [], ateProximoQuadro: number[] = [], trabalhoDoEditor: number[] = []
    const aplicar = EditorState.prototype.apply, atualizar = EditorView.prototype.updateState
    let msEstado = 0, msVista = 0, trabalho = 0
    EditorState.prototype.apply = function(tr) {
      const inicio = performance.now(), r = aplicar.call(this, tr)
      msEstado = performance.now() - inicio
      trabalho += msEstado
      return r
    }
    EditorView.prototype.updateState = function(estado) {
      const inicio = performance.now()
      atualizar.call(this, estado)
      msVista = performance.now() - inicio
      trabalho += msVista
    }
    for (let k = 0; k < 60; k++) {
      trabalho = 0
      const t0 = performance.now()
      const tr = view.state.tr.insertText(k % 7 === 6 ? " " : "a", pos++)
      view.dispatch(cadencia ? tr.scrollIntoView() : tr)
      void area.offsetHeight
      medicoes.push(performance.now() - t0)
      estado.push(msEstado)
      vista.push(msVista)
      if (cadencia) {
        await new Promise(resolve => requestAnimationFrame(resolve))
        ateProximoQuadro.push(performance.now() - t0)
        trabalhoDoEditor.push(trabalho)
        // Mesmo ritmo da prova de 0.3.0, sem contar a espera no tempo até o quadro.
        await new Promise(resolve => setTimeout(resolve, Math.max(0, 90 - (performance.now() - t0))))
      }
    }
    EditorState.prototype.apply = aplicar
    EditorView.prototype.updateState = atualizar
    digitacao[etapas[i]] = { ...resumo(medicoes), estado: resumo(estado), vista: resumo(vista),
      ...(cadencia ? { ateProximoQuadro: resumo(ateProximoQuadro), trabalhoDoEditor: resumo(trabalhoDoEditor) } : {}) }
    delta += 60
    await quadro()
  }
  const alvo = "safiraquartzo300"
  view.dispatch(view.state.tr.insertText(` ${alvo} `, posicoes.at(-1)! + delta))
  function estadoDaBusca() {
    const selecao = window.getSelection()
    const faixa = selecao?.rangeCount ? selecao.getRangeAt(0).getBoundingClientRect() : undefined
    return {
      selecionado: selecao?.toString(), rolagem: window.scrollY, topo: faixa?.top, base: faixa?.bottom,
      visivel: !!faixa && faixa.width > 0 && faixa.bottom > 0 && faixa.top < window.innerHeight,
    }
  }
  async function testarSalto(edicao: string) {
    const inicio = TextSelection.create(view.state.doc, pontos[0])
    view.dispatch(view.state.tr.setSelection(inicio).scrollIntoView())
    await quadro()
    view.dispatch(view.state.tr.insertText(edicao, inicio.from))
    // Procura antes do próximo quadro, inclusive na digitação cuja paginação está pendente.
    const achou = (window as Window & { find?(termo: string): boolean }).find?.(alvo) ?? false
    const imediato = estadoDaBusca()
    await quadro()
    return { achou, imediato, ...estadoDaBusca() }
  }
  const salto = await testarSalto("edição que desloca o texto ".repeat(32))
  const saltoDigitacao = await testarSalto("a")
  Object.assign(window, { provaEditor: { editor, abrir, paginas, digitacao, salto, saltoDigitacao } })
}

// Como o Codex fará: o par salvo volta ao estado do anfitrião e desce de novo nas props. Com `?codex`, o editor
// grava como capítulo do cofre; com `?demora`, o salvamento leva 1,5 s, para digitar enquanto ele roda.
// A amostra das inclusões (`?amostra=inclusoes`): notas do cofre de mentira, com texto escrito para a prova.
const amostraInclusoes = `# Capítulo com inclusões

Este parágrafo vem antes da nota incluída e serve para medir onde ela começa na página.

![[Tabela da forja]]

Uma inclusão no meio da frase, como ![[Tabela da forja]], continua um rótulo na linha.

![[Nota que não existe]]

O parágrafo do fim fica depois das duas inclusões.
`
const notasDaProva: Record<string, string> = {
  "Tabela da forja": "## Espera na forja\n\nCada encomenda leva uma semana, e o mestre rola na tabela.\n\n| d6 | O que acontece |\n| -- | -------------- |\n| 1 | Um fole se rompe |\n| 2 | Visita inesperada |\n| 3 | Nada de estranho |",
}

function Anfitriao() {
  const busca = new URLSearchParams(location.search)
  const [documento, setDocumento] = useState<{ md: string; aux?: string | null }>({
    md: busca.get("amostra") === "referencias" ? amostraReferencias : busca.get("amostra") === "imagens" ? amostraImagens
      : busca.get("amostra") === "inclusoes" ? amostraInclusoes : amostra,
  })
  // As notas incluídas; `provaInclusao(nome, texto)` muda uma, como o cofre quando a nota é salva noutra tela.
  const [notas, setNotas] = useState(notasDaProva)
  const resolverInclusao = useCallback((alvo: string) => notas[alvo.split("#")[0]] ?? null, [notas])
  useEffect(() => {
    Object.assign(window, { provaInclusao: (nome: string, texto: string) => setNotas(n => ({ ...n, [nome]: texto })) })
  }, [])
  const [imagens] = useState(() => new Map<string, { url: string }>())
  const codex = busca.has("codex")
  // O painel de capítulos de mentira, como o app sozinho e o Codex põem (texto escrito para a prova).
  const capitulos = <>
    <div className="tome-painel-cabecalho"><h2>Capítulos</h2></div>
    <ol className="tome-lista-capitulos">{["Créditos e sumário", "Prova de edição paginada", "Segundo capítulo"].map((nome, i) =>
      <li key={nome}><button type="button" aria-current={i === 1}><span className="tome-lista-numero">{i + 1}</span>
        <span className="tome-lista-nome">{nome}</span><span className="tome-lista-pagina">{[1, 3, 6][i]}</span></button></li>)}</ol>
  </>
  return <TomeApp anfitriao={codex ? "codex" : "sozinho"} documento={documento} idDeOutro={() => false}
    capitulos={busca.has("sem-capitulos") ? undefined : capitulos} capitulo={{ atual: 2, total: 3 }}
    barraDoLivro={codex ? undefined : { titulo: <><b>Livro de prova</b><span aria-hidden="true">›</span><span>Prova de edição paginada</span></> }}
    acoes={<button type="button" className="tome-pequeno">Exportar</button>}
    paineis={codex ? [{ id: "wiki", nome: "Wiki", conteudo: <p style={{ padding: 16 }}>Painel do anfitrião.</p> }] : undefined}
    resolverImagem={src => imagens.get(src)}
    resolverInclusao={resolverInclusao}
    estiloDoLivro={busca.has("livro") ? { tema: { corpo: "Geist", papel: "#f6efdf", colunas: { n: 2 } }, texto: { corpoPt: 12, alinhamento: "esquerda" } } : undefined}
    guardarImagem={async ({ nome, tipo, bytes }) => {
      imagens.set(nome, { url: URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: tipo })) })
      return nome
    }}
    aoSalvar={async par => {
      Object.assign(window, { provaEditorSalvo: par, provaEditorSalvamentos: ((window as { provaEditorSalvamentos?: number }).provaEditorSalvamentos ?? 0) + 1 })
      setDocumento({ md: par.md, aux: par.aux })
      if (busca.has("demora")) await new Promise(r => setTimeout(r, 1500))
    }} />
}

// `?impresso` (`&pdf=grafica&sangria=5&marcas=nao`): o livro inteiro pronto para imprimir, com texto escrito para a
// prova. O script de PDF espera `window.provaImpressa` e imprime a página com o Chromium.
const capitulosImpressos = [
  { md: "# Abertura\n\n" + Array.from({ length: 40 }, (_, i) => `O farol da ilha acendeu pela ${i + 1}ª vez naquela semana, e ninguém soube dizer quem subia a escada.`).join("\n\n") },
  { md: "# Segunda parte\n\n" + Array.from({ length: 30 }, (_, i) => `A maré trouxe ${i + 2} barcos sem remos, todos com a mesma vela cinzenta e um nome apagado no casco.`).join("\n\n") },
]
function Impresso() {
  const busca = new URLSearchParams(location.search)
  const grafica = busca.get("pdf") === "grafica"
  return <LivroImpresso titulo="Livro de prova" capitulos={capitulosImpressos}
    impressao={{ perfil: grafica ? "grafica" : "tela", sangria: busca.has("sangria") ? Number(busca.get("sangria")) : undefined, marcas: busca.get("marcas") !== "nao" }}
    estiloDoLivro={{ tema: { papel: "#f6efdf", pagina: { tamanho: "A5", espelhada: true, rodape: { esquerda: "{pagina} de {paginas}", direita: "{livro}" } } } }}
    aoFicarPronto={({ folhas }) => Object.assign(window, { provaImpressa: folhas })}
    aoFalhar={e => Object.assign(window, { provaImpressa: e.message })} />
}

await carregar()
if (new URLSearchParams(location.search).has("medicao")) await medir()
else createRoot(app).render(new URLSearchParams(location.search).has("impresso") ? <Impresso /> : <Anfitriao />)
