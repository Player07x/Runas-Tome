import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { nativeImage, nativeTheme, type BrowserWindow } from "electron"

/**
 * Regras 13 e 14 do AGENTS.md, conferidas no app empacotado (o CI roda com `--visual`):
 * - alinhamento em 1024×768, 1366×768 e 1920×1080: nenhum controle com mais de uma linha, os controles de cada barra
 *   com o mesmo centro vertical (±1 px) e nada passando da janela nem do painel onde está;
 * - capturas em 1366×768, 390×844 e 320×640, nos temas claro e escuro, comparadas com as referências guardadas em
 *   `apps/desktop/capturas/` (só no Linux: o Windows desenha as letras de outro jeito).
 */
export const ALINHAMENTO = [[1024, 768], [1366, 768], [1920, 1080]] as const
export const CAPTURAS = [[1366, 768], [390, 844], [320, 640]] as const

/** Roda na janela: devolve a lista do que está fora das regras (vazia quando está tudo certo). */
export const conferirLeiaute = (alinhamento: boolean) => `(() => {
  const problemas = []
  const raiz = document.querySelector(".runas-tome")
  if (!raiz) return ["o editor não abriu"]
  const nome = el => (el.getAttribute("aria-label") || el.textContent || el.className || el.tagName).trim().replace(/\\s+/g, " ").slice(0, 40)
  const visivel = el => {
    if (!el.getClientRects().length || el.closest("[hidden], [aria-hidden=true], .tome-suspenso, .tome-anuncio")) return false
    const s = getComputedStyle(el)
    return s.visibility !== "hidden" && s.display !== "none" && el.getBoundingClientRect().width > 0
  }
  // Nada passa da janela; dentro de cada região, nada passa da região (o texto das páginas rola, então fica de fora).
  if (document.documentElement.scrollWidth > innerWidth + 1) problemas.push("a página rola de lado: " + document.documentElement.scrollWidth + " > " + innerWidth)
  for (const regiao of raiz.querySelectorAll(":scope > .tome-barra-livro, :scope > .tome-faixa, .tome-corpo > .tome-painel, .tome-corpo > .tome-trilho, :scope > .tome-status")) {
    if (!visivel(regiao)) continue
    const r = regiao.getBoundingClientRect()
    if (r.left < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) problemas.push("região fora da janela: " + regiao.className)
    // Uma região que rola de lado esconde controles (o rodapé largo demais num painel de 248 px, por exemplo).
    for (const caixa of [regiao, ...regiao.querySelectorAll(":scope > *")]) if (visivel(caixa) && caixa.scrollWidth > caixa.clientWidth + 1) problemas.push("rola de lado: " + caixa.className + " (" + caixa.scrollWidth + " > " + caixa.clientWidth + ")")
    for (const el of regiao.querySelectorAll("button, select, input, [role=tab], label, .tome-salvo")) {
      if (!visivel(el)) continue
      // Dentro de um rolador (o inspetor), o que sai embaixo é rolagem; de lado, não pode.
      const q = el.getBoundingClientRect()
      if (q.left < r.left - 0.5 || q.right > r.right + 0.5) problemas.push("passa da região " + regiao.className.split(" ").pop() + ": " + nome(el))
    }
  }
  if (!${alinhamento}) return problemas
  // Nenhum controle com mais de uma linha: as linhas do texto dele cabem na altura de uma só.
  for (const el of raiz.querySelectorAll(":scope > .tome-barra-livro, :scope > .tome-faixa, .tome-painel, :scope > .tome-status")) {
    for (const c of el.querySelectorAll("button, [role=tab], select, label")) {
      if (!visivel(c)) continue
      const caixas = []
      const andar = document.createTreeWalker(c, NodeFilter.SHOW_TEXT)
      for (let t; (t = andar.nextNode());) {
        if (!t.data.trim()) continue
        const intervalo = document.createRange(); intervalo.selectNodeContents(t)
        caixas.push(...[...intervalo.getClientRects()].filter(q => q.height > 0))
      }
      if (!caixas.length) continue
      const alto = Math.max(...caixas.map(q => q.height))
      const topo = Math.min(...caixas.map(q => q.top)), base = Math.max(...caixas.map(q => q.bottom))
      if (base - topo > alto * 1.6) problemas.push("controle em mais de uma linha: " + nome(c))
    }
  }
  // Os controles de cada barra dividem o mesmo centro vertical (±1 px).
  for (const barra of raiz.querySelectorAll(":scope > .tome-barra-livro, .tome-abas-linha, .tome-ferramentas, :scope > .tome-status")) {
    if (!visivel(barra)) continue
    const controles = [...barra.querySelectorAll("button, select, input:not([type=range]), [role=tab], .tome-salvo")]
      .filter(c => visivel(c) && !c.closest(".tome-ir-pagina-campo") && c.closest(".tome-barra-livro, .tome-abas-linha, .tome-ferramentas, .tome-status") === barra)
    const centros = controles.map(c => { const q = c.getBoundingClientRect(); return q.top + q.height / 2 })
    if (!centros.length) continue
    const meio = [...centros].sort((a, b) => a - b)[Math.floor(centros.length / 2)]
    controles.forEach((c, i) => { if (Math.abs(centros[i] - meio) > 1) problemas.push("fora do centro da barra " + barra.className.split(" ")[0] + " (" + (centros[i] - meio).toFixed(1) + " px): " + nome(c)) })
  }
  return problemas
})()`

type Comparacao = { arquivo: string; diferenca?: number; referencia: boolean }

/** Pixels diferentes (algum canal com mais de 24 de diferença), em fração do total; `null` se os tamanhos mudaram. */
function diferenca(a: Buffer, b: Buffer): number | null {
  if (a.length !== b.length) return null
  let diferentes = 0
  for (let i = 0; i < a.length; i += 4) {
    if (Math.abs(a[i] - b[i]) > 24 || Math.abs(a[i + 1] - b[i + 1]) > 24 || Math.abs(a[i + 2] - b[i + 2]) > 24) diferentes++
  }
  return diferentes / (a.length / 4)
}

const esperar = (ms: number) => new Promise(r => setTimeout(r, ms))

/** Muda o tamanho da área da janela e espera o editor repaginar. */
async function medir(janela: BrowserWindow, largura: number, altura: number) {
  janela.setContentSize(largura, altura)
  // Com a janela escondida não há quadros de animação: espera o tempo de o editor medir e repaginar.
  await esperar(700)
}

export async function rodarVisual(janela: BrowserWindow, opcoes: { saida: string; referencias: string; comparar: boolean; atualizar: boolean }) {
  janela.setMinimumSize(200, 200)
  await mkdir(opcoes.saida, { recursive: true })
  if (opcoes.atualizar) await mkdir(opcoes.referencias, { recursive: true })
  // Sem cursor piscando e sem a barra da seleção: a captura sai igual a cada vez.
  await janela.webContents.executeJavaScript(`(async () => {
    const t = Date.now(); while (!document.querySelector(".runas-tome .tome-superficie") && Date.now() - t < 15000) await new Promise(r => setTimeout(r, 50))
    document.activeElement?.blur?.()
    document.head.insertAdjacentHTML("beforeend", "<style>*{caret-color:transparent!important;animation:none!important;transition:none!important}</style>")
  })()`)
  const problemas: string[] = []
  const capturas: Comparacao[] = []
  for (const tema of ["light", "dark"] as const) {
    nativeTheme.themeSource = tema
    // As telas largas mostram os dois painéis abertos (a tela estreita fecha os dois).
    await medir(janela, 1366, 768)
    await janela.webContents.executeJavaScript(`for (const b of document.querySelectorAll(".runas-tome .tome-trilho button")) b.click()`)
    for (const [l, a] of ALINHAMENTO) {
      await medir(janela, l, a)
      for (const p of await janela.webContents.executeJavaScript(conferirLeiaute(true)) as string[]) problemas.push(`${tema} ${l}×${a}: ${p}`)
    }
    for (const [l, a] of CAPTURAS) {
      await medir(janela, l, a)
      for (const p of await janela.webContents.executeJavaScript(conferirLeiaute(false)) as string[]) problemas.push(`${tema} ${l}×${a}: ${p}`)
      const imagem = await janela.webContents.capturePage()
      // A captura sai no tamanho da área (sem a escala da tela), para comparar com a referência pixel a pixel.
      const certa = imagem.getSize().width === l ? imagem : imagem.resize({ width: l, height: a, quality: "best" })
      const arquivo = `${tema === "light" ? "claro" : "escuro"}-${l}x${a}.png`
      await writeFile(join(opcoes.saida, arquivo), certa.toPNG())
      if (opcoes.atualizar) await writeFile(join(opcoes.referencias, arquivo), certa.toPNG())
      if (!opcoes.comparar) { capturas.push({ arquivo, referencia: false }); continue }
      const guardada = await readFile(join(opcoes.referencias, arquivo)).catch(() => null)
      if (!guardada) { capturas.push({ arquivo, referencia: false }); continue }
      const d = diferenca(certa.toBitmap(), nativeImage.createFromBuffer(guardada).toBitmap())
      capturas.push({ arquivo, referencia: true, diferenca: d ?? 1 })
      if (d === null || d > 0.005) problemas.push(`${arquivo}: ${d === null ? "tamanho diferente da referência" : (d * 100).toFixed(2) + "% dos pixels mudaram"}`)
    }
  }
  nativeTheme.themeSource = "system"
  return { problemas, capturas }
}
