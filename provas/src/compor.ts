/**
 * Compositor de linhas das provas 2 e 4: recebe os trechos de um bloco (texto + negrito/itálico) e devolve as
 * linhas, cada uma partida em peças. Peça é um pedaço da linha com uma fonte só; as peças cobrem todo o texto do
 * bloco, sem buraco, para que cada caractere do editor tenha um lugar desenhado.
 *
 * Onde quebrar vem do Pretext; a hifenização, do mesmo pacote do Codex (hyphen/pt). As posições dentro da linha vêm
 * da medida do canvas da peça inteira, que é o que o navegador desenha (com o espaçamento entre letras de uma
 * palavra para a outra); a justificação é feita aqui, com espaço extra entre palavras.
 */
import { prepareRichInline, layoutNextRichInlineLineRange, materializeRichInlineLineRange, type RichInlineCursor } from "@chenglou/pretext/rich-inline"
import { hyphenateSync } from "hyphen/pt"
import { fonteCss, type Fonte } from "./fontes"
import type { Run } from "./texto"

const SHY = "\u00AD"

/** `de`/`ate`: posições no texto do bloco (o texto de verdade, sem os hífens discretos da hifenização). */
export type Peca = { de: number; ate: number; x: number; run: number; hifen: boolean }
/** `natural`: largura desenhada sem justificar; `extra`: espaço somado a cada espaço da linha para justificar. */
export type Linha = { de: number; ate: number; natural: number; extra: number; pecas: Peca[] }
export type Opcoes = { fonte: Fonte; largura: number; recuo: number; hifenizar: boolean; justificar: boolean }

/** Para cada posição do texto hifenizado, a posição no texto original (a hifenização só acrescenta U+00AD). */
function mapa(orig: string, hif: string): Int32Array {
  const m = new Int32Array(hif.length + 1)
  let i = 0
  for (let k = 0; k < hif.length; k++) {
    m[k] = i
    if (i < orig.length && hif[k] === orig[i]) i++
  }
  m[hif.length] = i
  return m
}

const regua = document.createElement("canvas").getContext("2d")!
let fonteDaRegua = ""
export function medir(texto: string, fonte: string): number {
  if (fonte !== fonteDaRegua) { regua.font = fonte; fonteDaRegua = fonte }
  return regua.measureText(texto).width
}

const contar = (s: string, de: number, ate: number) => { let n = 0; for (let i = de; i < ate; i++) if (s.charCodeAt(i) === 32) n++; return n }

export function comporBloco(runs: Run[], o: Opcoes): Linha[] {
  const inicio: number[] = []
  let total = 0
  for (const r of runs) { inicio.push(total); total += r.texto.length }
  const texto = runs.map(r => r.texto).join("")
  const fontes = runs.map(r => fonteCss(o.fonte, r))
  const itens: number[] = [] // item do Pretext → índice do run
  const textos: string[] = [], mapas: Int32Array[] = []
  runs.forEach((r, i) => {
    if (!r.texto) return
    const h = o.hifenizar ? hyphenateSync(r.texto, { hyphenChar: SHY, minWordLength: 6 }) : r.texto
    itens.push(i); textos.push(h); mapas.push(mapa(r.texto, h))
  })
  if (!itens.length) return []
  const prep = prepareRichInline(itens.map((ri, k) => ({ text: textos[k], font: fontes[ri] })))
  // 1. onde cada linha começa e se termina num hífen da hifenização
  const brutas: { de: number; visivel: number; hifen: boolean; max: number }[] = []
  let cursor: RichInlineCursor | undefined
  for (;;) {
    const max = brutas.length ? o.largura : o.largura - o.recuo
    const faixa = layoutNextRichInlineLineRange(prep, max, cursor)
    if (!faixa) break
    const frs = materializeRichInlineLineRange(prep, faixa).fragments
    if (!frs.length) { cursor = faixa.end; continue }
    const pos = (k: number, s: number) => inicio[itens[frs[k].itemIndex]] + mapas[frs[k].itemIndex][s]
    const u = frs[frs.length - 1], src = textos[u.itemIndex]
    brutas.push({
      de: brutas.length ? pos(0, frs[0].sourceStart) : 0,
      visivel: pos(frs.length - 1, u.sourceEnd),
      hifen: u.text.endsWith("-") && (src[u.sourceEnd - 1] === SHY || src[u.sourceEnd] === SHY),
      max,
    })
    cursor = faixa.end
  }
  // 2. peças, larguras e justificação
  return brutas.map((b, n): Linha => {
    const ate = n + 1 < brutas.length ? brutas[n + 1].de : total
    // o que se vê da linha: sem os espaços do fim (o Pretext os inclui no último fragmento)
    let visivel = Math.min(ate, b.hifen ? ate : b.visivel)
    while (visivel > b.de && texto.charCodeAt(visivel - 1) === 32) visivel--
    const recuo = n === 0 ? o.recuo : 0
    const brutasPecas: { de: number; ate: number; run: number; w: number; esp: number }[] = []
    for (let ri = 0; ri < runs.length; ri++) {
      const pde = Math.max(b.de, inicio[ri]), pate = Math.min(ate, inicio[ri] + runs[ri].texto.length)
      if (pate <= pde) continue
      const vate = Math.min(pate, visivel)
      const vis = vate > pde ? texto.slice(pde, vate) : ""
      brutasPecas.push({ de: pde, ate: pate, run: ri, w: vis ? medir(vis, fontes[ri]) : 0, esp: vis ? contar(texto, pde, vate) : 0 })
    }
    const ultima = brutasPecas[brutasPecas.length - 1]
    const hifen = b.hifen && ultima ? medir("-", fontes[ultima.run]) : 0
    const natural = brutasPecas.reduce((a, p) => a + p.w, 0) + hifen
    const espacos = brutasPecas.reduce((a, p) => a + p.esp, 0)
    // justifica todas menos a última; aceita apertar um pouco (até 0,5 px por espaço) se a linha passou da coluna
    const extra = o.justificar && n + 1 < brutas.length && espacos ? Math.max(-0.5, (b.max - natural) / espacos) : 0
    let x = recuo
    const pecas = brutasPecas.map((p, k): Peca => {
      const peca = { de: p.de, ate: p.ate, x, run: p.run, hifen: b.hifen && k === brutasPecas.length - 1 }
      x += p.w + p.esp * extra
      return peca
    })
    return { de: b.de, ate, natural: natural + recuo, extra, pecas }
  })
}
