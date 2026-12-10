/**
 * Prova 1: o Pretext quebra as linhas igual ao navegador? Para cada parágrafo dos livros, cada fonte e cada largura,
 * compara onde cada linha começa segundo o Pretext (canvas, sem DOM) e segundo o navegador (Range.getClientRects).
 */
import { prepareRichInline, layoutNextRichInlineLineRange, materializeRichInlineLineRange, type RichInlineCursor, type RichInlineLine } from "@chenglou/pretext/rich-inline"
import { hyphenateSync } from "hyphen/pt"
import { blocos, type Run } from "./texto"
import { TEXTO_TESTE } from "./texto-teste"
import { FONTES, fonteCss, carregar, type Fonte } from "./fontes"

type Modo = "simples" | "hifen" | "rico" | "justificado"
type Caso = { fonte: Fonte; largura: number; modo: Modo }
type Linha = [number, number]
type Resumo = { fonte: string; largura: number; modo: Modo; paragrafos: number; iguais: number; linhas: number; linhasIguais: number; sobra: number; acima1px: number; ms: number; exemplos: string[] }

const LARGURAS = [200, 310, 450]
const SHY = "\u00AD"
const $ = (id: string) => document.getElementById(id)!

async function textos(): Promise<{ origem: string; runs: Run[][] }> {
  let fontes: { md: string }[] = [{ md: TEXTO_TESTE }], origem = "texto de teste"
  try {
    const r = await fetch("/dados/livros.json")
    if (r.ok) { fontes = await r.json(); origem = `${fontes.length} arquivos dos livros do cofre` }
  } catch { /* sem dados: usa o texto de teste */ }
  const runs = fontes.flatMap(f => blocos(f.md))
    .filter(b => b.tipo === "paragrafo" || b.tipo === "lista" || b.tipo === "citacao" || b.tipo === "ficha")
    .map(b => b.runs).filter(r => r.length && r.some(x => x.texto.trim()))
  return { origem, runs }
}

const hifenizar = (runs: Run[]): Run[] => runs.map(r => ({ ...r, texto: hyphenateSync(r.texto, { hyphenChar: SHY, minWordLength: 6 }) }))
const simples = (runs: Run[]): Run[] => [{ texto: runs.map(r => r.texto).join("") }]

/** Onde cada linha começa (posição no texto todo), pelo Pretext, e as linhas prontas para pintar. */
function pretext(runs: Run[], f: Fonte, largura: number): { inicios: number[]; prontas: RichInlineLine[] } {
  const inicio: number[] = []
  let acc = 0
  for (const r of runs) { inicio.push(acc); acc += r.texto.length }
  const prep = prepareRichInline(runs.map(r => ({ text: r.texto, font: fonteCss(f, r) })))
  const out: number[] = [], prontas: RichInlineLine[] = []
  let cursor: RichInlineCursor | undefined
  for (;;) {
    const faixa = layoutNextRichInlineLineRange(prep, largura, cursor)
    if (!faixa) break
    const linha = materializeRichInlineLineRange(prep, faixa)
    const fr = linha.fragments[0]
    if (fr) out.push(inicio[fr.itemIndex] + fr.sourceStart)
    prontas.push(linha)
    cursor = faixa.end
  }
  return { inicios: out, prontas }
}

const tinta = document.createElement("span")
tinta.style.cssText = "position:absolute;left:-30000px;top:0;visibility:hidden;white-space:pre"
document.body.append(tinta)

/**
 * Largura da linha pintada como o Tome vai pintar: a linha inteira, sem o navegador quebrar de novo, com o hífen
 * desenhado quando ela termina num hífen discreto. Quanto passa da coluna é o erro que o leitor veria.
 */
function pintada(runs: Run[], f: Fonte, linha: RichInlineLine): number {
  tinta.textContent = ""
  linha.fragments.forEach((fr, i) => {
    const s = document.createElement("span")
    s.style.font = fonteCss(f, runs[fr.itemIndex])
    let t = (i > 0 && fr.gapBefore > 0 ? " " : "") + fr.text
    if (i === linha.fragments.length - 1) {
      t = t.replace(/ +$/, "")
      if (t.endsWith(SHY)) t = t.slice(0, -1) + "-"
    }
    s.textContent = t.replaceAll(SHY, "")
    tinta.append(s)
  })
  return tinta.getBoundingClientRect().width
}

const caixa = document.createElement("div")
caixa.style.cssText = "position:absolute;left:-20000px;top:0;visibility:hidden;white-space:normal;overflow-wrap:break-word;line-height:1.3;hyphens:manual"
document.body.append(caixa)
const faixa = document.createRange()

/** Onde cada linha começa, pelo navegador. */
function navegador(runs: Run[], f: Fonte, largura: number, justificado: boolean): number[] {
  caixa.style.width = `${largura}px`
  caixa.style.font = fonteCss(f)
  caixa.style.textAlign = justificado ? "justify" : "left"
  caixa.textContent = ""
  const nos: { no: Text; ini: number }[] = []
  let acc = 0, todo = ""
  for (const r of runs) {
    const s = document.createElement("span")
    s.style.font = fonteCss(f, r)
    const t = document.createTextNode(r.texto)
    s.append(t)
    caixa.append(s)
    nos.push({ no: t, ini: acc })
    acc += r.texto.length
    todo += r.texto
  }
  const out: number[] = []
  let topo = -Infinity, k = 0
  for (let p = 0; p < todo.length; p++) {
    const ant = todo[p - 1], c = todo[p]
    if (p > 0 && !(ant === " " || ant === SHY || ant === "-" || ant === "–" || ant === "—" || ant === "/")) continue
    if (c === " " || c === SHY) continue
    while (k + 1 < nos.length && nos[k + 1].ini <= p) k++
    const { no, ini } = nos[k]
    faixa.setStart(no, p - ini)
    faixa.setEnd(no, p - ini + 1)
    // Quando a linha quebra num hífen discreto, a letra seguinte devolve dois retângulos: primeiro o hífen que o
    // navegador desenha no fim da linha de cima, depois a letra na linha de baixo. Vale o último.
    const rs = faixa.getClientRects()
    const r = rs[rs.length - 1]
    if (!r) continue
    if (r.top > topo + 1) { out.push(p); topo = r.top }
  }
  return out
}

const linhas = (ini: number[], fim: number): Linha[] => ini.map((a, i) => [a, ini[i + 1] ?? fim])

function rodar(c: Caso, todos: Run[][]): Resumo {
  const t0 = performance.now()
  const res: Resumo = { fonte: c.fonte.nome, largura: c.largura, modo: c.modo, paragrafos: 0, iguais: 0, linhas: 0, linhasIguais: 0, sobra: 0, acima1px: 0, ms: 0, exemplos: [] }
  for (const original of todos) {
    const runs = c.modo === "rico" ? original : c.modo === "hifen" ? simples(hifenizar(original)) : simples(original)
    const fim = runs.reduce((a, r) => a + r.texto.length, 0)
    const { inicios: a, prontas } = pretext(runs, c.fonte, c.largura), b = navegador(runs, c.fonte, c.largura, c.modo === "justificado")
    if (c.modo !== "justificado") for (const l of prontas) {
      const passa = pintada(runs, c.fonte, l) - c.largura
      if (passa > res.sobra) res.sobra = passa
      if (passa > 1) res.acima1px++
    }
    const la = linhas(a, fim), lb = linhas(b, fim)
    const chaves = new Set(la.map(x => x.join(":")))
    const comuns = lb.filter(x => chaves.has(x.join(":"))).length
    res.paragrafos++
    res.linhas += Math.max(la.length, lb.length)
    res.linhasIguais += comuns
    if (comuns === la.length && la.length === lb.length) res.iguais++
    else if (res.exemplos.length < 3) {
      const todo = runs.map(r => r.texto).join("").replaceAll(SHY, "·")
      const i = a.findIndex((x, j) => x !== b[j])
      const p = Math.min(a[i] ?? fim, b[i] ?? fim)
      res.exemplos.push(`linha ${i + 1}: Pretext começa em “${todo.slice(a[i] ?? fim, (a[i] ?? fim) + 18)}”, navegador em “${todo.slice(b[i] ?? fim, (b[i] ?? fim) + 18)}” (…${todo.slice(Math.max(0, p - 30), p)}|)`)
    }
  }
  res.ms = Math.round(performance.now() - t0)
  return res
}

async function principal() {
  const status = $("status")
  status.textContent = "Carregando fontes…"
  await carregar()
  const { origem, runs } = await textos()
  status.textContent = `Medindo ${runs.length} parágrafos (${origem})…`
  const casos: Caso[] = []
  for (const fonte of FONTES) for (const largura of LARGURAS) {
    casos.push({ fonte, largura, modo: "simples" }, { fonte, largura, modo: "hifen" })
    if (fonte.rica) casos.push({ fonte, largura, modo: "rico" })
    if (fonte.nome === "EB Garamond") casos.push({ fonte, largura, modo: "justificado" })
  }
  const resultados: Resumo[] = []
  for (const c of casos) {
    resultados.push(rodar(c, runs))
    await new Promise(r => setTimeout(r))
  }
  const linhasT = resultados.reduce((a, r) => a + r.linhas, 0), iguaisT = resultados.reduce((a, r) => a + r.linhasIguais, 0)
  const parT = resultados.reduce((a, r) => a + r.paragrafos, 0), parIg = resultados.reduce((a, r) => a + r.iguais, 0)
  const sobraT = Math.max(...resultados.map(r => r.sobra)), acimaT = resultados.reduce((a, r) => a + r.acima1px, 0)
  status.textContent = `${origem}: ${runs.length} parágrafos × ${casos.length} casos. Linhas iguais: ${iguaisT} de ${linhasT} (${(100 * iguaisT / linhasT).toFixed(3)}%). Parágrafos iguais: ${parIg} de ${parT}. Linha pintada passa da coluna no máximo ${sobraT.toFixed(2)} px; ${acimaT} linhas passam de 1 px.`
  $("tabela").innerHTML = `<tr><th>Fonte</th><th>Largura</th><th>Modo</th><th>Parágrafos iguais</th><th>Linhas iguais</th><th>Passa da coluna (máx.)</th><th>ms</th><th>Exemplos de diferença</th></tr>` +
    resultados.map(r => `<tr${r.iguais < r.paragrafos ? ' class="dif"' : ""}><td>${r.fonte}</td><td>${r.largura}px</td><td>${r.modo}</td><td>${r.iguais}/${r.paragrafos}</td><td>${r.linhasIguais}/${r.linhas}</td><td>${r.sobra.toFixed(2)} px</td><td>${r.ms}</td><td>${r.exemplos.map(e => e.replace(/[&<>]/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[m]!)).join("<br>")}</td></tr>`).join("")
  Object.assign(window, { resultado: { origem, paragrafos: runs.length, casos: casos.length, linhasT, iguaisT, parT, parIg, sobraT, acimaT, resultados } })
}

principal().catch(e => { $("status").textContent = `Erro: ${e instanceof Error ? e.stack : e}` })
