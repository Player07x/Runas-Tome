// Gera build/icon.png (512 px) a partir de build/icon.svg, desenhado pelo próprio Electron, sem dependência nova.
// Uso, em apps/desktop, depois de mudar src/compartilhado/logo.ts:
//   node --experimental-strip-types -e 'import("./src/compartilhado/logo.ts").then(m => require("fs").writeFileSync("build/icon.svg", m.iconeSvg()))'
//   npx electron --ozone-platform=headless scripts/gerar-icone.cjs
// (um teste confere que o build/icon.svg é o desenho de logo.ts)
const { app, BrowserWindow } = require("electron")
const { readFileSync, writeFileSync } = require("node:fs")
const { join } = require("node:path")
const { tmpdir } = require("node:os")
const pasta = join(__dirname, "..", "build")
app.whenReady().then(async () => {
  const janela = new BrowserWindow({ width: 512, height: 512, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } })
  janela.webContents.setFrameRate(60)
  const svg = readFileSync(join(pasta, "icon.svg"), "utf8")
  const pagina = join(tmpdir(), "runas-tome-icone.html")
  writeFileSync(pagina, `<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block;width:512px;height:512px}</style>${svg}`)
  await janela.loadFile(pagina)
  // Fora da tela, o Chromium só pinta de novo quando algo muda: o novo tamanho força o quadro.
  janela.setContentSize(512, 513)
  janela.setContentSize(512, 512)
  janela.webContents.invalidate()
  await new Promise(r => setTimeout(r, 600))
  const imagem = await janela.webContents.capturePage({ x: 0, y: 0, width: 512, height: 512 })
  writeFileSync(join(pasta, "icon.png"), imagem.resize({ width: 512, height: 512 }).toPNG())
  app.quit()
})
