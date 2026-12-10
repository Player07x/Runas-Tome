// Prova 4: gera o PDF das páginas com o printToPDF do Electron, com as mesmas opções do Codex
// (desktop/src/main/books-pdf.ts), e guarda as linhas esperadas para a comparação.
// Roda com o Electron já instalado no Runas-Codex (só leitura; CODEX é a pasta do repositório do Codex), com o
// servidor das provas aberto (npm run dev):
//   $CODEX/node_modules/electron/dist/electron scripts/pdf-electron.mjs
import { app, BrowserWindow } from "electron"
import { mkdir, writeFile } from "node:fs/promises"

const ENDERECO = process.env.ENDERECO ?? "http://127.0.0.1:5310/imprimir.html"
const SAIDA = new URL("../saida/", import.meta.url)
const NOME = process.env.NOME ? `-${process.env.NOME}` : ""

app.whenReady().then(async () => {
  try {
    const w = new BrowserWindow({ show: false, width: 800, height: 1000 })
    await w.loadURL(ENDERECO)
    let pronto = false
    for (let k = 0; k < 600 && !pronto; k++) {
      pronto = await w.webContents.executeJavaScript("Boolean(window.pronto)")
      if (!pronto) await new Promise(r => setTimeout(r, 100))
    }
    if (!pronto) throw new Error("a página não ficou pronta")
    const esperado = await w.webContents.executeJavaScript("JSON.stringify(window.esperado)")
    const t0 = Date.now()
    const pdf = await w.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false, margins: { top: 0, bottom: 0, left: 0, right: 0 }, generateDocumentOutline: true, generateTaggedPDF: true })
    const ms = Date.now() - t0
    await mkdir(SAIDA, { recursive: true })
    await writeFile(new URL(`prova4-electron${NOME}.pdf`, SAIDA), pdf)
    await writeFile(new URL(`esperado${NOME}.json`, SAIDA), esperado)
    console.log(JSON.stringify({ electron: process.versions.electron, chrome: process.versions.chrome, ms, bytes: pdf.length }))
  } catch (e) {
    console.error(e)
    process.exitCode = 1
  }
  app.quit()
})
