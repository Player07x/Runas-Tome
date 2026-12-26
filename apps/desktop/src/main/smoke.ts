import { mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { escreverTom, lerTom } from "@tome-fonte/nucleo/tom"
import { vincularAuxiliar } from "@tome-fonte/nucleo/par"

/** Um livro de teste com dois capítulos que se citam pelos títulos (texto escrito para o teste). */
export const CAPITULOS = [
  { id: "smokeum01", nome: "1. Os Nove Mundos", md: vincularAuxiliar("# Os Nove Mundos\n\nA viagem termina na Forja de Brokk, no fundo da montanha.\n", "smokeum01"), aux: null },
  { id: "smokedois2", nome: "2. A Forja de Brokk", md: vincularAuxiliar("# A Forja de Brokk\n\nQuem volta conta histórias dos Nove Mundos.\n", "smokedois2"), aux: null },
]

export async function livroDeTeste(): Promise<string> {
  const pasta = await mkdtemp(join(tmpdir(), "runas-tome-smoke-"))
  const caminho = join(pasta, "Livro de teste.tom")
  await writeFile(caminho, escreverTom({ livro: {}, capitulos: CAPITULOS, imagens: new Map(), fontes: new Map(), outros: new Map() }))
  return caminho
}

/** Roda na janela: confere a tela, os links automáticos e, com `escrever`, digita e salva com Ctrl+S. */
export const roteiro = (escrever: boolean) => `(async () => {
  const esperar = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = f(); if (v) return v; await new Promise(r => setTimeout(r, 50)) } return null }
  const r = { escrever: ${escrever} }
  const superficie = await esperar(() => document.querySelector(".runas-tome .tome-superficie"))
  r.editor = !!superficie
  if (!superficie) return r
  r.titulo = document.title
  // Numa tela pequena (o Windows do CI tem 1024×768), os painéis começam recolhidos: o smoke abre pelos trilhos.
  for (const rotulo of ["Abrir painel de capítulos", "Abrir inspetor"]) document.querySelector('.tome-trilho button[aria-label="' + rotulo + '"]')?.click()
  await esperar(() => document.querySelector("[data-capitulo]") && document.querySelector(".tome-inspetor:not([hidden])"), 3000)
  r.capitulos = [...document.querySelectorAll("[data-capitulo]")].map(b => b.querySelector(".tome-lista-nome").textContent.trim())
  r.logo = !!document.querySelector(".tome-barra-livro .tome-marca")
  r.inspetor = !!document.querySelector(".tome-inspetor:not([hidden])")
  r.status = (await esperar(() => /Página \\d+ de \\d+/.test(document.querySelector(".tome-status")?.textContent ?? "") && document.querySelector(".tome-status").textContent)) ?? null
  // A página em que cada capítulo começa, contada sem abrir o capítulo.
  r.paginas = (await esperar(() => document.querySelectorAll("[data-capitulo] .tome-lista-pagina").length === 2 && [...document.querySelectorAll("[data-capitulo] .tome-lista-pagina")].map(p => p.textContent))) ?? null
  // As colunas ficam na aba Layout (o visual da 0.12); depois, volta para a aba Início.
  {
    const aba = nome => [...document.querySelectorAll("[role=tab]")].find(b => b.textContent.trim() === nome)
    aba("Layout")?.click()
    r.colunas = !!(await esperar(() => [...document.querySelectorAll(".runas-tome [role=tabpanel] button")].some(b => b.textContent.includes("Colunas")), 3000))
    aba("Início")?.click()
    await new Promise(r => setTimeout(r, 100))
  }
  // Selecionar texto mostra a barra de formatação sobre a seleção.
  {
    const t = await esperar(() => { const w = document.createTreeWalker(superficie, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.data.includes("viagem")) return n; return null })
    // Na janela pequena do smoke, a linha pode estar atrás da faixa: rola até ela antes de selecionar.
    t.parentElement.scrollIntoView({ block: "center" })
    await new Promise(r => setTimeout(r, 300))
    superficie.focus()
    document.getSelection().setBaseAndExtent(t, t.data.indexOf("viagem"), t, t.data.indexOf("viagem") + 6)
    r.barraSelecao = !!(await esperar(() => { const b = document.querySelector(".tome-barra-selecao"); return b && b.style.visibility !== "hidden" && b.querySelectorAll("button").length >= 6 }, 5000))
    // Quando falha, o que a barra viu: a seleção, onde ela está e os limites (faixa em cima, status embaixo).
    if (!r.barraSelecao) { const sel = document.getSelection(); const raiz = document.querySelector(".runas-tome"); r.barraSelecaoVista = { colapsada: sel.isCollapsed, foco: document.activeElement?.className, ret: sel.rangeCount ? [...sel.getRangeAt(0).getClientRects()].map(q => [Math.round(q.top), Math.round(q.bottom), Math.round(q.width)]) : [], teto: raiz?.querySelector(":scope > .tome-faixa")?.getBoundingClientRect().bottom, chao: raiz?.querySelector(":scope > .tome-status")?.getBoundingClientRect().top, janela: [innerWidth, innerHeight] } }
    document.getSelection().collapse(t, 0)
  }
  r.realceSuportado = !!(globalThis.CSS && CSS.highlights)
  r.realces = await esperar(() => CSS.highlights?.get("tome-link-auto")?.size) ?? 0
  // Alt+Enter no meio de "Forja de Brokk" abre o outro capítulo.
  const texto = await esperar(() => { const w = document.createTreeWalker(superficie, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.data.includes("Brokk")) return n; return null })
  superficie.focus()
  document.getSelection().collapse(texto, texto.data.indexOf("Brokk") + 2)
  await new Promise(r => setTimeout(r, 200))
  r.dica = document.querySelector(".tome-dica-link")?.textContent ?? null
  superficie.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", altKey: true, bubbles: true, cancelable: true }))
  r.abriu = (await esperar(() => document.querySelector("[data-capitulo][aria-current=true]")?.textContent.includes("Forja") && document.querySelector("[data-capitulo][aria-current=true]").textContent.trim())) ?? null
  // Com zoom de 125% (Ctrl+= duas vezes), o Ctrl + clique em "Nove Mundos" volta ao primeiro capítulo.
  for (let i = 0; i < 2; i++) document.querySelector(".runas-tome .tome-superficie").dispatchEvent(new KeyboardEvent("keydown", { key: "=", code: "Equal", ctrlKey: true, bubbles: true, cancelable: true }))
  r.zoom = (await esperar(() => document.querySelector(".tome-zoom")?.textContent.includes("125%") && document.querySelector(".runas-tome .tome-palco").style.zoom)) ?? null
  await new Promise(r => setTimeout(r, 300))
  const acharMundos = () => esperar(() => { const w = document.createTreeWalker(document.querySelector(".runas-tome .tome-superficie"), NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.data.includes("Mundos")) return n; return null })
  // Com o zoom, o texto pode sair da janela (pequena no CI): rola até ele antes de medir.
  ;(await acharMundos())?.parentElement.scrollIntoView({ block: "center" })
  await new Promise(r => setTimeout(r, 400))
  const volta = await acharMundos()
  if (volta) {
    const faixa = document.createRange()
    faixa.setStart(volta, volta.data.indexOf("Mundos") + 1)
    faixa.setEnd(volta, volta.data.indexOf("Mundos") + 2)
    const q = faixa.getBoundingClientRect()
    const x = q.left + q.width / 2, y = q.top + q.height / 2
    document.elementFromPoint(x, y)?.dispatchEvent(new MouseEvent("click", { clientX: x, clientY: y, ctrlKey: true, detail: 1, bubbles: true, cancelable: true }))
    r.cliqueAbriu = (await esperar(() => document.querySelector("[data-capitulo][aria-current=true]")?.textContent.includes("Nove") && document.querySelector("[data-capitulo][aria-current=true]").textContent.trim())) ?? null
    // e o Alt+Enter leva de novo ao segundo, onde o smoke escreve
    const sup = document.querySelector(".runas-tome .tome-superficie")
    const t = await esperar(() => { const w = document.createTreeWalker(sup, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.data.includes("Brokk")) return n; return null })
    sup.focus()
    document.getSelection().collapse(t, t.data.indexOf("Brokk") + 2)
    await new Promise(r => setTimeout(r, 200))
    sup.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", altKey: true, bubbles: true, cancelable: true }))
    await esperar(() => document.querySelector("[data-capitulo][aria-current=true]")?.textContent.includes("Forja"))
  }
  document.querySelector(".runas-tome .tome-superficie")?.dispatchEvent(new KeyboardEvent("keydown", { key: "0", code: "Digit0", ctrlKey: true, bubbles: true, cancelable: true }))
  r.zoomVoltou = !!(await esperar(() => document.querySelector(".tome-zoom")?.textContent.includes("100%")))
  // O Enter duas vezes no fim do título divide o grupo do editor: o parágrafo de baixo vai para um grupo novo e tem de
  // continuar no lugar dele (posto), não solto no canto do grupo. Depois o Ctrl+Z desfaz.
  {
    const sup = document.querySelector(".runas-tome .tome-superficie")
    const h1 = await esperar(() => [...sup.querySelectorAll("h1.tome-bloco")].find(h => h.textContent.includes("Forja")))
    let fim = null
    if (h1) { const w = document.createTreeWalker(h1, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) fim = n }
    if (fim) {
      const blocos = sup.querySelectorAll(".tome-bloco").length
      const tecla = (key, code, ctrlKey = false) => sup.dispatchEvent(new KeyboardEvent("keydown", { key, code, ctrlKey, bubbles: true, cancelable: true }))
      sup.focus()
      document.getSelection().collapse(fim, fim.data.length)
      await new Promise(r => setTimeout(r, 200))
      for (let i = 0; i < 2; i++) { tecla("Enter", "Enter"); await new Promise(r => setTimeout(r, 300)) }
      const soltos = () => [...sup.querySelectorAll(".tome-bloco")].filter(b => b.querySelector(".tome-peca") && !b.hasAttribute("data-tome-posto")).length
      r.blocosSoltos = sup.querySelectorAll(".tome-grupo").length > 1 ? (await esperar(() => soltos() === 0, 2000)) ? 0 : soltos() : "sem divisão"
      for (let i = 0; i < 3 && sup.querySelectorAll(".tome-bloco").length !== blocos; i++) { tecla("z", "KeyZ", true); await new Promise(r => setTimeout(r, 300)) }
    } else r.blocosSoltos = "sem título"
  }
  // O clique é decidido pelo leiaute do Tome no mousedown (não pelo navegador), o clique duplo pega a palavra, e o
  // texto de cada bloco fica separado do seguinte (senão o corretor lê "BrokkQuem" e marca as duas palavras).
  {
    const sup = document.querySelector(".runas-tome .tome-superficie")
    const t = await esperar(() => { const w = document.createTreeWalker(sup, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.data.includes("histórias")) return n; return null })
    if (t) {
      t.parentElement.scrollIntoView({ block: "center" })
      await new Promise(r => setTimeout(r, 300))
      const faixa = document.createRange()
      faixa.setStart(t, t.data.indexOf("histórias") + 3)
      faixa.setEnd(t, t.data.indexOf("histórias") + 4)
      const q = faixa.getBoundingClientRect()
      const x = q.left + 1, y = q.top + q.height / 2
      const mouse = (tipo, detail) => document.elementFromPoint(x, y)?.dispatchEvent(new MouseEvent(tipo, { clientX: x, clientY: y, button: 0, buttons: tipo === "mousedown" ? 1 : 0, detail, bubbles: true, cancelable: true }))
      const palavra = () => { const s = document.getSelection(); const n = s.focusNode; if (!n || n.nodeType !== 3) return null; let a = s.focusOffset, b = a; while (a > 0 && /\\p{L}/u.test(n.data[a - 1])) a--; while (b < n.data.length && /\\p{L}/u.test(n.data[b])) b++; return n.data.slice(a, b) }
      for (const tipo of ["mousedown", "mouseup", "click"]) mouse(tipo, 1)
      await new Promise(r => setTimeout(r, 200))
      r.clique = document.getSelection().isCollapsed ? palavra() : "seleção: " + document.getSelection().toString()
      for (const tipo of ["mousedown", "mouseup", "click"]) mouse(tipo, 2)
      await new Promise(r => setTimeout(r, 200))
      r.cliqueDuplo = document.getSelection().toString()
    }
    const s = document.getSelection()
    s.selectAllChildren(sup)
    r.blocosSeparados = /Brokk\\n+Quem/.test(s.toString())
    s.collapse(sup, 0)
  }
  // Documento inteiro (B5): o capítulo aberto fica no editor, o outro aparece pintado na mesma rolagem; clicar numa
  // palavra do pintado passa a edição para ele, com o cursor naquela palavra e a página parada na tela.
  {
    const botao = [...document.querySelectorAll(".tome-painel-capitulos button")].find(b => b.textContent.includes("Documento inteiro"))
    botao?.click()
    const i = r.inteiro = {}
    i.pintadas = (await esperar(() => document.querySelectorAll(".tome-contexto .tome-pagina").length)) ?? 0
    i.editando = !!document.querySelector(".tome-inteiro-cabecalho[data-editando] h2")?.textContent.includes("Forja")
    const t = await esperar(() => { const c = document.querySelector(".tome-contexto"); if (!c) return null; const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.data.includes("viagem")) return n; return null })
    if (t) {
      t.parentElement.scrollIntoView({ block: "center" })
      await new Promise(r => setTimeout(r, 300))
      const faixa = document.createRange()
      faixa.setStart(t, t.data.indexOf("viagem") + 2)
      faixa.setEnd(t, t.data.indexOf("viagem") + 3)
      const q = faixa.getBoundingClientRect()
      const x = q.left + 1, y = q.top + q.height / 2
      document.elementFromPoint(x, y)?.dispatchEvent(new MouseEvent("click", { clientX: x, clientY: y, button: 0, detail: 1, bubbles: true, cancelable: true }))
      i.abriu = (await esperar(() => document.querySelector("[data-capitulo][aria-current=true]")?.textContent.includes("Nove") && document.querySelector(".tome-inteiro-cabecalho[data-editando] h2")?.textContent.includes("Nove") && "Nove")) ?? null
      await new Promise(r => setTimeout(r, 300))
      const sel = document.getSelection(), n = sel.focusNode
      if (n && n.nodeType === 3) { let a = sel.focusOffset, b = a; while (a > 0 && /\\p{L}/u.test(n.data[a - 1])) a--; while (b < n.data.length && /\\p{L}/u.test(n.data[b])) b++; i.palavra = n.data.slice(a, b) }
      const agora = await esperar(() => { const sup = document.querySelector(".runas-tome .tome-superficie"); const w = document.createTreeWalker(sup, NodeFilter.SHOW_TEXT); let m; while ((m = w.nextNode())) if (m.data.includes("viagem")) return m; return null })
      if (agora) { const f = document.createRange(); f.setStart(agora, agora.data.indexOf("viagem") + 2); f.setEnd(agora, agora.data.indexOf("viagem") + 3); i.deslocamento = Math.round(Math.abs(f.getBoundingClientRect().top - q.top)) }
      i.foco = n?.nodeType === 3 ? n.data.slice(0, 40) + "|" + sel.focusOffset : String(n?.nodeName)
      i.cabecalhos = [...document.querySelectorAll(".tome-inteiro-cabecalho")].map(h => h.offsetHeight)
      i.larguras = [document.querySelector(".tome-contexto .tome-pagina")?.style.width, document.querySelector(".tome-palco")?.style.width, document.querySelector(".tome-palco")?.offsetWidth]
      // De volta ao segundo capítulo, agora pintado depois do editor, e fora do documento inteiro.
      const segundo = await esperar(() => document.querySelector(".tome-contexto:last-child .tome-pagina"))
      if (segundo) { const r2 = segundo.getBoundingClientRect(); segundo.dispatchEvent(new MouseEvent("click", { clientX: r2.left + 60, clientY: r2.top + 120, button: 0, detail: 1, bubbles: true, cancelable: true })) }
      i.voltou = !!(await esperar(() => document.querySelector("[data-capitulo][aria-current=true]")?.textContent.includes("Forja")))
    }
    // O editor remonta a cada capítulo (e o painel junto): o botão é procurado de novo.
    ;[...document.querySelectorAll(".tome-painel-capitulos button")].find(b => b.textContent.includes("Documento inteiro"))?.click()
    i.saiu = !!(await esperar(() => !document.querySelector(".tome-contexto")))
  }
  if (!${escrever}) return r
  const nova = await esperar(() => document.querySelector(".runas-tome .tome-superficie"))
  const primeiro = await esperar(() => { const w = document.createTreeWalker(nova, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.data.includes("Quem")) return n; return null })
  nova.focus()
  document.getSelection().collapse(primeiro, 0)
  await new Promise(r => setTimeout(r, 200))
  document.execCommand("insertText", false, "Teste do smoke. ")
  await new Promise(r => setTimeout(r, 300))
  r.sujo = document.title.includes("•")
  // Tabelas do Word (0.8): inserir uma tabela 2×2 pela faixa e escolher “Cabeçalho em destaque”; a primeira linha ganha
  // fundo na página, e o estilo vai para o auxiliar ao salvar (conferido em conferirArquivo).
  {
    const tb = r.tabela = {}
    const aba = nome => [...document.querySelectorAll("[role=tab]")].find(b => b.textContent.trim() === nome)
    const naFaixa = nome => [...document.querySelectorAll(".tome-faixa button")].find(b => (b.getAttribute("aria-label") || b.textContent).trim() === nome)
    aba("Inserir")?.click()
    await new Promise(r => setTimeout(r, 200))
    naFaixa("Tabela")?.click()
    const grade = await esperar(() => document.getElementById("tome-grade-2-2"))
    grade?.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }))
    grade?.click()
    tb.celulas = (await esperar(() => document.querySelectorAll(".tome-celula").length >= 4 && document.querySelectorAll(".tome-celula").length)) ?? 0
    aba("Tabela")?.click()
    await new Promise(r => setTimeout(r, 200))
    // Numa janela menor, o grupo Aparência vai inteiro para o menu Mais: o Estilo é procurado lá dentro também.
    if (!naFaixa("Estilo")) naFaixa("Mais")?.click()
    ;(await esperar(() => naFaixa("Estilo"), 3000))?.click()
    const item = await esperar(() => [...document.querySelectorAll("[role=menu] [role^=menuitem]")].find(b => b.textContent.trim().startsWith("Cabeçalho em destaque")))
    item?.click()
    const fundo = () => { const c = document.querySelector(".tome-celula"); const cor = c && getComputedStyle(c).backgroundColor; return cor && cor !== "rgba(0, 0, 0, 0)" && cor !== "transparent" ? cor : null }
    tb.fundoCabecalho = (await esperar(fundo)) ?? null
  }
  // Imagens e formas (0.9): colar um PNG no começo do capítulo (o app guarda no livro) e inserir uma estrela pela faixa;
  // os dois aparecem na página e vão para o .md ao salvar (conferido em conferirArquivo).
  {
    const ob = r.objetos = {}
    nova.focus()
    document.getSelection().collapse(primeiro, 0)
    await new Promise(r => setTimeout(r, 200))
    const tela = document.createElement("canvas"); tela.width = 40; tela.height = 20
    const pincel = tela.getContext("2d"); pincel.fillStyle = "#7a3b2e"; pincel.fillRect(0, 0, 40, 20)
    const png = await new Promise(r => tela.toBlob(r, "image/png"))
    const dados = new DataTransfer(); dados.items.add(new File([png], "smoke.png", { type: "image/png" }))
    nova.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dados, bubbles: true, cancelable: true }))
    ob.imagem = !!(await esperar(() => [...document.querySelectorAll("[data-tome-objeto] img")].find(i => i.complete && i.naturalWidth === 40)))
    const aba = nome => [...document.querySelectorAll("[role=tab]")].find(b => b.textContent.trim() === nome)
    ob.abaImagem = !!(await esperar(() => aba("Imagem")?.getAttribute("aria-selected") === "true"))
    aba("Inserir")?.click()
    await new Promise(r => setTimeout(r, 200))
    ;[...document.querySelectorAll(".tome-faixa button")].find(b => b.textContent.trim().startsWith("Formas"))?.click()
    const estrela = await esperar(() => document.querySelector("[role=menu] [aria-label=Estrela]"))
    estrela?.click()
    ob.forma = !!(await esperar(() => document.querySelectorAll("[data-tome-objeto] img[src^='data:image/svg+xml']").length > 0))
    // Arrastar a forma pelo texto (0.12.2): o bloco sai e volta no outro lugar, e a forma tem de ser pintada onde as
    // alças ficam (antes, ela perdia a caixa e era pintada na largura toda do texto, longe das alças).
    const svg = () => document.querySelector("[data-tome-objeto] img[src^='data:image/svg+xml']")
    const caixa = el => { const q = el?.getBoundingClientRect(); return q ? [q.left, q.top, q.width, q.height].map(Math.round) : null }
    const forma = svg()
    if (forma) {
      const a = forma.getBoundingClientRect(), x = a.left + a.width / 2, y = a.top + a.height / 2, antes = caixa(forma)
      // Solta no meio da última palavra do capítulo (fora do texto, a forma fica onde estava).
      const palavra = [...document.querySelectorAll(".tome-superficie .tome-peca")].filter(p => p.textContent.trim().length > 3 && !p.closest("[data-tome-objeto]")).at(-1)
      const b = palavra?.getBoundingClientRect(), x1 = b ? b.left + b.width / 2 : x, y1 = b ? b.top + b.height / 2 : y + 144
      const evento = (tipo, el, t) => el.dispatchEvent(new MouseEvent(tipo, { bubbles: true, cancelable: true, clientX: x + (x1 - x) * t, clientY: y + (y1 - y) * t, button: 0, buttons: tipo === "mouseup" ? 0 : 1, detail: 1 }))
      evento("mousedown", forma, 0)
      for (let k = 1; k <= 8; k++) { evento("mousemove", document, k / 8); await new Promise(r => setTimeout(r, 20)) }
      evento("mouseup", document, 1)
      await new Promise(r => setTimeout(r, 600))
      const depois = caixa(svg()), alcas = caixa(document.querySelector(".tome-alca-caixa"))
      ob.arrastou = { antes, depois, alcas, moveu: JSON.stringify(depois) !== JSON.stringify(antes), junto: !!depois && !!alcas && depois.every((v, i) => Math.abs(v - alcas[i]) <= 2) }
    }
  }
  nova.dispatchEvent(new KeyboardEvent("keydown", { key: "s", code: "KeyS", ctrlKey: true, bubbles: true, cancelable: true }))
  r.salvo = !!(await esperar(() => [...document.querySelectorAll(".tome-mensagem")].some(m => m.textContent.includes("Documento salvo")) && !document.title.includes("•")))
  // Exportar (0.14 a 0.16): cada formato de “Exportar…” e o PDF da gráfica (no smoke, sem o diálogo de salvar).
  const botao = texto => [...document.querySelectorAll("button")].find(b => b.textContent.trim() === texto)
  const aviso = texto => esperar(() => [...document.querySelectorAll(".app-aviso")].find(a => a.textContent.includes(texto))?.textContent, 30000)
  r.formatos = {}
  for (const [rotulo, nome] of [["Word", "Word (.docx)"], ["EPUB", "EPUB"], ["Página da web", "Página da web (.html)"], ["Markdown", "Markdown (.md)"], ["Texto", "Texto (.txt)"]]) {
    botao("Exportar…")?.click()
    const janela = await esperar(() => document.querySelector("dialog[open][aria-labelledby=exportar-titulo]"))
    ;[...(janela?.querySelectorAll("label") ?? [])].find(l => l.textContent.startsWith(rotulo))?.querySelector("input")?.click()
    await new Promise(res => setTimeout(res, 50))
    janela?.querySelector("button[type=submit]")?.click()
    r.formatos[rotulo] = !!(await aviso("Livro exportado (" + nome + ")"))
    ;[...document.querySelectorAll(".app-aviso button")].forEach(b => b.click())
  }
  r.word = r.formatos.Word
  botao("Exportar PDF…")?.click()
  const dialogo = await esperar(() => document.querySelector("dialog[open][aria-labelledby=pdf-titulo]"))
  const grafica = [...(dialogo?.querySelectorAll("label") ?? [])].find(l => l.textContent.startsWith("Gráfica"))?.querySelector("input")
  grafica?.click()
  await new Promise(res => setTimeout(res, 100))
  r.pdfOpcoes = !!dialogo?.querySelector("input[type=number]")
  dialogo?.querySelector("button[type=submit]")?.click()
  r.pdf = !!(await aviso("PDF salvo"))
  // Depois do PDF, a superfície de impressão sai e a janela volta ao normal.
  r.pdfLimpo = !document.querySelector(".app-impressao") && !document.body.classList.contains("tome-imprimindo")
  return r
})()`

export type ResultadoSmoke = Record<string, unknown>

/** Depois do Ctrl+S: o capítulo editado tem o texto novo, e o outro continua igual, byte a byte. */
export async function conferirArquivo(caminho: string): Promise<{ editado: boolean; intacto: boolean; estiloTabela: boolean; imagem: boolean; forma: boolean }> {
  const tom = lerTom(new Uint8Array(await readFile(caminho)))
  const editado = tom.capitulos.find(c => c.id === "smokedois2")?.md.includes("Teste do smoke.") ?? false
  const intacto = tom.capitulos.find(c => c.id === "smokeum01")?.md === CAPITULOS[0].md
  // O estilo da tabela inserida pelo smoke fica no auxiliar do capítulo editado.
  const estiloTabela = /"estilo":\s*"destaque"/.test(tom.capitulos.find(c => c.id === "smokedois2")?.aux ?? "")
  // A imagem colada foi guardada no livro e o .md aponta para ela; a estrela vai embutida no .md.
  const md = tom.capitulos.find(c => c.id === "smokedois2")?.md ?? ""
  const imagem = tom.imagens.has("smoke.png") && (md.includes("![[smoke.png]]") || md.includes("![[smoke.png|"))
  const forma = /!\[Estrela\|[^\]]*\]\(data:image\/svg\+xml,/u.test(md)
  return { editado, intacto, estiloTabela, imagem, forma }
}

/**
 * Os arquivos exportados pelo smoke: o .docx é um zip com o document.xml; o .epub, um zip que começa pelo `mimetype`;
 * o HTML, uma página com o texto do livro; o Markdown e o texto, o livro sem o frontmatter. O PDF da gráfica tem as
 * páginas do livro de teste maiores que o A4 (a sangria e as marcas ficam em volta).
 */
export async function conferirExportacoes(arquivo: (extensao: string) => string, pdf: string): Promise<{ docx: boolean; epub: boolean; html: boolean; md: boolean; txt: boolean; pdf: boolean; paginas: number; folha: number[] | null }> {
  const ler = (caminho: string) => readFile(caminho).catch(() => null)
  const d = await ler(arquivo("docx")), p = await ler(pdf), e = await ler(arquivo("epub"))
  const [html, md, txt] = (await Promise.all(["html", "md", "txt"].map(x => ler(arquivo(x))))).map(b => b?.toString("utf8") ?? "")
  const titulo = CAPITULOS[0].md.match(/^# (.+)$/m)?.[1] ?? "\u0000"
  const texto = p ? p.toString("latin1") : ""
  const paginas = (texto.match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length
  const caixa = texto.match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/)
  return {
    docx: !!d && d[0] === 0x50 && d[1] === 0x4b && d.includes("word/document.xml"),
    epub: !!e && e[0] === 0x50 && e[1] === 0x4b && e.subarray(30, 58).toString("latin1") === "mimetypeapplication/epub+zip",
    html: html.startsWith("<!DOCTYPE html>") && html.includes(titulo),
    md: md.startsWith("# " + titulo) && !/^tome:/m.test(md),
    txt: txt.startsWith(titulo) && !txt.includes("# "),
    pdf: texto.startsWith("%PDF-") && paginas > 0,
    paginas,
    folha: caixa ? [Number(caixa[1]), Number(caixa[2])] : null,
  }
}

export function passou(r: ResultadoSmoke): boolean {
  const base = r.editor === true && Array.isArray(r.capitulos) && r.capitulos.length === 2 && typeof r.abriu === "string" && typeof r.cliqueAbriu === "string" &&
    r.logo === true && r.colunas === true && r.barraSelecao === true && typeof r.status === "string" && Array.isArray(r.paginas) && r.paginas[0] === "1" && r.zoom === "1.25" && r.zoomVoltou === true && r.blocosSoltos === 0 &&
    r.clique === "histórias" && r.cliqueDuplo === "histórias" && r.blocosSeparados === true &&
    (r.realceSuportado !== true || Number(r.realces) > 0) && (r.rede as { bloqueados: unknown[] }).bloqueados.length === 0 &&
    r.ortografia === true && inteiroPassou(r.inteiro)
  if (!r.escrever) return base
  const arquivo = r.arquivo as { editado: boolean; intacto: boolean; estiloTabela: boolean; imagem: boolean; forma: boolean } | undefined
  const tabela = r.tabela as { celulas?: number; fundoCabecalho?: unknown } | undefined
  const objetos = r.objetos as { imagem?: boolean; abaImagem?: boolean; forma?: boolean; arrastou?: { moveu?: boolean; junto?: boolean } } | undefined
  return base && r.sujo === true && r.salvo === true && arquivo?.editado === true && arquivo.intacto === true &&
    (tabela?.celulas ?? 0) >= 4 && typeof tabela?.fundoCabecalho === "string" && arquivo.estiloTabela === true &&
    objetos?.imagem === true && objetos.abaImagem === true && objetos.forma === true && arquivo.imagem === true && arquivo.forma === true &&
    objetos.arrastou?.moveu === true && objetos.arrastou.junto === true && exportacoesPassaram(r)
}

/** Os cinco formatos e o PDF exportados; a folha do PDF da gráfica é maior que o A4 (595 × 842 pt) pela sangria e pelas marcas. */
function exportacoesPassaram(r: ResultadoSmoke): boolean {
  const e = r.exportacoes as { docx?: boolean; epub?: boolean; html?: boolean; md?: boolean; txt?: boolean; pdf?: boolean; folha?: number[] | null } | undefined
  const formatos = r.formatos as Record<string, boolean> | undefined
  return !!formatos && Object.keys(formatos).length === 5 && Object.values(formatos).every(Boolean) &&
    e?.epub === true && e.html === true && e.md === true && e.txt === true &&
    r.word === true && r.pdf === true && r.pdfOpcoes === true && r.pdfLimpo === true && e?.docx === true && e.pdf === true &&
    !!e.folha && e.folha[0] > 600 && e.folha[1] > 850
}

/** O documento inteiro editável: pintado em volta, clique numa palavra pintada abre o capítulo ali, sem pular. */
function inteiroPassou(valor: unknown): boolean {
  const i = valor as { pintadas?: number; editando?: boolean; abriu?: unknown; palavra?: unknown; deslocamento?: number; cabecalhos?: number[]; voltou?: boolean; saiu?: boolean } | undefined
  return !!i && (i.pintadas ?? 0) > 0 && i.editando === true && i.abriu === "Nove" && i.palavra === "viagem" &&
    typeof i.deslocamento === "number" && i.deslocamento <= 4 &&
    // Cabeçalhos de alturas diferentes fazem a folha pular quando a rolagem não tem como compensar (no topo).
    !!i.cabecalhos?.length && i.cabecalhos.every(a => a === i.cabecalhos![0]) && i.voltou === true && i.saiu === true
}
