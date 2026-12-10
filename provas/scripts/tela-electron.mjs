// Prova 4: fotografa páginas desenhadas pelo Electron (escala 1, desenho fora da tela para não abrir janela), para comparar com as mesmas páginas do PDF rasterizadas.
//   $CODEX/node_modules/electron/dist/electron scripts/tela-electron.mjs 1 5 150
import { app, BrowserWindow } from "electron"
import { mkdir, writeFile } from "node:fs/promises"

app.commandLine.appendSwitch("force-device-scale-factor", "1")
const ENDERECO = process.env.ENDERECO ?? "http://127.0.0.1:5310/imprimir.html"
const SAIDA = new URL("../saida/", import.meta.url)
const NOME = process.env.NOME ? `-${process.env.NOME}` : ""
const paginas = process.argv.slice(2).filter(a => /^\d+$/.test(a)).map(Number)

app.whenReady().then(async () => {
  try {
    const w = new BrowserWindow({ show: false, useContentSize: true, width: 559, height: 794, webPreferences: { zoomFactor: 1, backgroundThrottling: false, offscreen: true } })
    await w.loadURL(ENDERECO)
    let pronto = false
    for (let k = 0; k < 600 && !pronto; k++) {
      pronto = await w.webContents.executeJavaScript("Boolean(window.pronto)")
      if (!pronto) await new Promise(r => setTimeout(r, 100))
    }
    if (!pronto) throw new Error("a página não ficou pronta")
    await mkdir(SAIDA, { recursive: true })
    for (const p of paginas) {
      await w.webContents.executeJavaScript(`document.body.style.background="#fff";document.querySelectorAll(".folha")[${p - 1}].scrollIntoView();new Promise(r=>setTimeout(r,150))`)
      const img = await w.webContents.capturePage({ x: 0, y: 0, width: 559, height: 794 })
      await writeFile(new URL(`tela${NOME}-${p}.png`, SAIDA), img.toPNG())
      console.log(p, JSON.stringify(img.getSize()))
    }
  } catch (e) {
    console.error(e)
    process.exitCode = 1
  }
  app.quit()
})
