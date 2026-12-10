// Prova 4: compara as linhas de um PDF (pdftotext -bbox) com as linhas que o compositor mandou desenhar.
// Uso: node scripts/comparar-pdf.mjs saida/prova4-electron.pdf saida/esperado.json
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"

const [arquivoPdf, arquivoEsperado] = process.argv.slice(2)
const esperado = JSON.parse(readFileSync(arquivoEsperado, "utf8"))
const xml = execFileSync("pdftotext", ["-bbox", arquivoPdf, "-"], { maxBuffer: 1 << 30 }).toString()
const PX = 96 / 72
const ent = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&")
const norm = s => s.normalize("NFKC").replace(/[\s\u00AD]+/g, "")

// palavras por página, em px
const paginas = [...xml.matchAll(/<page [^>]*>([\s\S]*?)<\/page>/g)].map(m =>
  [...m[1].matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([\s\S]*?)<\/word>/g)]
    .map(w => ({ x0: +w[1] * PX, y0: +w[2] * PX, x1: +w[3] * PX, y1: +w[4] * PX, t: ent(w[5]) })))

// agrupa em linhas: palavras com o topo a menos de 3 px uma da outra; tira o número da página (fora da área útil)
const linhasDoPdf = paginas.map(ws => {
  const ls = []
  for (const w of ws.filter(w => w.y0 < 722 + 6).sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)) {
    const l = ls.find(l => Math.abs(l.y0 - w.y0) < 3)
    if (l) l.ws.push(w)
    else ls.push({ y0: w.y0, ws: [w] })
  }
  for (const l of ls) l.ws.sort((a, b) => a.x0 - b.x0)
  return ls.sort((a, b) => a.y0 - b.y0)
})

const porPagina = new Map()
for (const e of esperado) { if (!porPagina.has(e.pagina)) porPagina.set(e.pagina, []); porPagina.get(e.pagina).push(e) }
const nEsperadas = Math.max(...esperado.map(e => e.pagina)) + 1

const r = { paginasPdf: paginas.length, paginasEsperadas: nEsperadas, linhasEsperadas: esperado.length, linhasPdf: 0, paginasComOutroNumeroDeLinhas: 0, textoDiferente: 0, exemplos: [] }
const dx = [], dyPorTamanho = new Map(), direita = []
for (let p = 0; p < Math.min(paginas.length, nEsperadas); p++) {
  const es = (porPagina.get(p) ?? []).sort((a, b) => a.y - b.y), ls = linhasDoPdf[p]
  r.linhasPdf += ls.length
  if (es.length !== ls.length) { r.paginasComOutroNumeroDeLinhas++; if (r.exemplos.length < 8) r.exemplos.push(`página ${p + 1}: ${es.length} linhas esperadas, ${ls.length} no PDF`); continue }
  es.forEach((e, k) => {
    const l = ls[k], texto = l.ws.map(w => w.t).join(" ")
    if (norm(texto) !== norm(e.texto)) { r.textoDiferente++; if (r.exemplos.length < 8) r.exemplos.push(`página ${p + 1} linha ${k + 1}: esperado «${e.texto.slice(-40)}», PDF «${texto.slice(-40)}»`); return }
    dx.push(l.ws[0].x0 - e.x)
    if (!dyPorTamanho.has(e.tamanho)) dyPorTamanho.set(e.tamanho, [])
    dyPorTamanho.get(e.tamanho).push(l.ws[0].y0 - e.y)
    if (e.justificada) direita.push(l.ws[l.ws.length - 1].x1 - e.direita)
  })
}
const est = xs => { const s = [...xs].sort((a, b) => a - b); return s.length ? { n: s.length, min: +s[0].toFixed(2), mediana: +s[s.length >> 1].toFixed(2), max: +s[s.length - 1].toFixed(2) } : null }
// a altura da caixa do glifo no PDF depende do tamanho da fonte: o que importa é ela ser constante para cada tamanho
const dy = Object.fromEntries([...dyPorTamanho].map(([t, xs]) => { const m = est(xs).mediana; return [`${t}px`, { ...est(xs), maiorDesvioDaMediana: +Math.max(...xs.map(x => Math.abs(x - m))).toFixed(2) }] }))
console.log(JSON.stringify({ ...r, inicioDaLinha_px: est(dx), topo_px: dy, margemDireitaJustificadas_px: est(direita) }, null, 1))
