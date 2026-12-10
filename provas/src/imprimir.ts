/**
 * Prova 4: as páginas para o PDF. Mesmo compositor e mesma paginação do editor (livro.ts); cada página é uma <div>
 * do tamanho da folha e cada linha vai no lugar que o paginador mandou. `window.esperado` lista as linhas (página,
 * posição e texto) para o script do PDF comparar com o que o PDF tem.
 */
import { carregar, fonteCss } from "./fontes"
import { PAG, COLUNA, runsDe, paginar, livroDeTeste } from "./livro"

export type LinhaEsperada = { pagina: number; x: number; y: number; lh: number; tamanho: number; texto: string; justificada: boolean; direita: number }

const SHY = /\u00AD/g

async function main() {
  await carregar()
  const alvo = Number(new URLSearchParams(location.search).get("paginas") ?? 300)
  const { doc } = await livroDeTeste(alvo)
  const { postos, paginas } = paginar(doc)
  const folhas: HTMLElement[] = []
  const corpo = document.getElementById("folhas")!
  for (let p = 0; p < paginas; p++) {
    const f = document.createElement("div")
    f.className = "folha"
    const n = document.createElement("div")
    n.className = "numero"
    n.textContent = String(p + 1)
    f.append(n)
    corpo.append(f)
    folhas.push(f)
  }
  const esperado: LinhaEsperada[] = []
  for (const b of postos) {
    const runs = runsDe(b.node, b.e)
    // o bloco vira um elemento do seu tipo (h1 a h3, p) em cada página onde ele aparece: é dele que o PDF tira os
    // marcadores e as etiquetas para leitores de tela; as linhas dentro dele continuam no lugar exato
    const tag = b.node.type.name === "heading" ? `h${b.node.attrs.level}` : "p"
    const caixas = new Map<number, HTMLElement>()
    const caixaDa = (pagina: number) => {
      let c = caixas.get(pagina)
      if (!c) { c = document.createElement(tag); c.className = "bloco"; folhas[pagina].append(c); caixas.set(pagina, c) }
      return c
    }
    b.linhas.forEach((l, k) => {
      const linha = document.createElement("div")
      linha.className = "linha"
      linha.style.cssText = `top:${PAG.cima + b.ys[k]}px;left:${PAG.esq}px;height:${b.e.lh}px;line-height:${b.e.lh}px`
      let visivel = ""
      for (const p of l.pecas) {
        const s = document.createElement("span")
        s.className = p.hifen ? "pc h" : "pc"
        const texto = b.node.textBetween(p.de, p.ate)
        s.textContent = texto
        s.style.cssText = `left:${p.x.toFixed(2)}px;font:${fonteCss(b.e.fonte, runs[p.run])};${l.extra ? `word-spacing:${l.extra.toFixed(3)}px` : ""}`
        linha.append(s)
        visivel += texto
      }
      caixaDa(b.pags[k]).append(linha)
      const ultima = l.pecas[l.pecas.length - 1]
      esperado.push({
        pagina: b.pags[k], x: PAG.esq + (l.pecas[0]?.x ?? 0), y: PAG.cima + b.ys[k], lh: b.e.lh, tamanho: b.e.fonte.tamanho,
        texto: visivel.replace(SHY, "").trim() + (ultima?.hifen ? "-" : ""), justificada: l.extra !== 0, direita: PAG.esq + COLUNA,
      })
    })
  }
  await document.fonts.ready
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
  Object.assign(window, { esperado, pronto: true, paginas })
  document.title = `Prova 4: ${paginas} páginas`
}

main().catch(e => { document.body.textContent = `Erro: ${e?.stack ?? e}`; console.error(e) })
