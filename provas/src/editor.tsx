import { createRoot } from "react-dom/client"
import { EditorState, TextSelection } from "prosemirror-state"
import { TomeApp } from "../../packages/tome/src/index"
import { EditorView } from "prosemirror-view"
import { EditorPaginado, modeloEditavel } from "../../packages/tome/src/editor/vista"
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
  const editor = new EditorPaginado(palco, area, folhas, doc, viewport.clientWidth - 16)
  void area.offsetHeight
  const abrir = performance.now() - t
  const paginas = editor.paginas()
  const view = editor.view
  const pontos: number[] = []
  view.state.doc.descendants((no, pos) => { if (no.isTextblock && no.content.size > 10) pontos.push(pos + 4) })
  const posicoes = [pontos[3], pontos[Math.floor(pontos.length / 2)], pontos.at(-5)!]
  const etapas = ["comeco", "meio", "fim"]
  const digitacao: Record<string, ReturnType<typeof resumo> & { estado: ReturnType<typeof resumo>; vista: ReturnType<typeof resumo> }> = {}
  let delta = 0
  for (let i = 0; i < posicoes.length; i++) {
    let pos = posicoes[i] + delta
    view.focus()
    const selecao = TextSelection.create(view.state.doc, pos)
    view.dispatch(view.state.tr.setSelection(selecao).scrollIntoView())
    await quadro()
    const medicoes: number[] = [], estado: number[] = [], vista: number[] = []
    const aplicar = EditorState.prototype.apply, atualizar = EditorView.prototype.updateState
    let msEstado = 0, msVista = 0
    EditorState.prototype.apply = function(tr) {
      const inicio = performance.now(), r = aplicar.call(this, tr)
      msEstado = performance.now() - inicio
      return r
    }
    EditorView.prototype.updateState = function(estado) {
      const inicio = performance.now()
      atualizar.call(this, estado)
      msVista = performance.now() - inicio
    }
    for (let k = 0; k < 60; k++) {
      const t0 = performance.now()
      view.dispatch(view.state.tr.insertText(k % 7 === 6 ? " " : "a", pos++))
      void area.offsetHeight
      medicoes.push(performance.now() - t0)
      estado.push(msEstado)
      vista.push(msVista)
    }
    EditorState.prototype.apply = aplicar
    EditorView.prototype.updateState = atualizar
    digitacao[etapas[i]] = { ...resumo(medicoes), estado: resumo(estado), vista: resumo(vista) }
    delta += 60
    await quadro()
  }
  const alvo = "safiraquartzo300"
  view.dispatch(view.state.tr.insertText(` ${alvo} `, posicoes[2] + delta))
  const inicio = TextSelection.create(view.state.doc, pontos[0])
  view.dispatch(view.state.tr.setSelection(inicio).scrollIntoView())
  await quadro()
  // A busca começa antes de o navegador poder executar o lote de posições fora da tela.
  view.dispatch(view.state.tr.insertText("edição que desloca o texto ".repeat(32), inicio.from))
  const achou = (window as Window & { find?(termo: string): boolean }).find?.(alvo) ?? false
  function estadoDaBusca() {
    const selecao = window.getSelection()
    const faixa = selecao?.rangeCount ? selecao.getRangeAt(0).getBoundingClientRect() : undefined
    return {
      selecionado: selecao?.toString(), rolagem: window.scrollY, topo: faixa?.top, base: faixa?.bottom,
      visivel: !!faixa && faixa.width > 0 && faixa.bottom > 0 && faixa.top < window.innerHeight,
    }
  }
  const imediato = estadoDaBusca()
  await quadro()
  const salto = { achou, imediato, ...estadoDaBusca() }
  Object.assign(window, { provaEditor: { editor, abrir, paginas, digitacao, salto } })
}

await carregar()
if (new URLSearchParams(location.search).has("medicao")) await medir()
else createRoot(app).render(<TomeApp anfitriao="sozinho" documento={{ md: amostra }}
  aoSalvar={par => { Object.assign(window, { provaEditorSalvo: par }) }} />)
