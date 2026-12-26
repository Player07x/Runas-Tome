import { writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { app, BrowserWindow, dialog, ipcMain, Menu, session, shell, type IpcMainInvokeEvent } from "electron"
import { ARGUMENTO_DA_BARRA, FORMATOS, IPC, type Aberto, type FormatoExportado, type Gravado } from "../compartilhado/ipc"
import { BOTOES, type BotaoDaJanela } from "../compartilhado/janela"
import { Barras } from "./barra"
import { alvoDeste, Atualizador } from "./atualizacoes"
import { comExtensao, gravarComSeguranca, lerLivro, livroDaLinhaDeComando, nomeDoLivro } from "./arquivos"
import { attachContextMenu, configureSpellchecker, installDictionary, spellcheckPassed, spellcheckReport } from "./ortografia"
import { Recentes } from "./recentes"
import { BloqueioDeRede } from "./rede"
import { conferirArquivo, conferirExportacoes, livroDeTeste, passou, roteiro } from "./smoke"
import { rodarVisual } from "./visual"

// Instalado ou em desenvolvimento, o perfil fica na mesma pasta: %APPDATA%\runas-tome ou ~/.config/runas-tome.
if (!app.commandLine.hasSwitch("user-data-dir")) app.setPath("userData", join(app.getPath("appData"), "runas-tome"))

const smoke = process.argv.includes("--smoke")
// No smoke, as exportações vão para cá, sem o diálogo de salvar.
/** No smoke, cada exportação vai para a pasta temporária, com a extensão do formato. */
const arquivoDoSmoke = (extensao: string) => join(tmpdir(), `runas-tome-smoke-${process.pid}.${extensao}`)
const SMOKE_PDF = join(tmpdir(), `runas-tome-smoke-${process.pid}.pdf`)
// O teste visual precisa da janela à mostra: escondida, ela não pinta, e a captura não chega.
const visual = smoke && process.argv.includes("--visual")
if (!smoke && !app.requestSingleInstanceLock()) app.exit(0)

installDictionary()

/** Cada janela tem um livro. `inicial` é o arquivo com que ela abre; `caminho`, onde ela grava. */
type Janela = { janela: BrowserWindow; inicial: string | null; caminho: string | null; sujo: boolean; podeFechar: boolean }
const janelas = new Map<number, Janela>()
const recentes = new Recentes(app.getPath("userData"))
const rede = new BloqueioDeRede()
const FILTRO = [{ name: "Livro do Runas-Tome", extensions: ["tom"] }]
// No smoke o app não procura atualização: o teste não vai à internet.
const atualizador = new Atualizador({
  versao: app.getVersion(),
  alvo: smoke ? null : alvoDeste(app.isPackaged),
  perfil: app.getPath("userData"),
  downloads: app.getPath("downloads"),
  avisar: estado => { for (const j of janelas.values()) if (!j.janela.isDestroyed()) j.janela.webContents.send(IPC.mudouAtualizacao, estado) },
  livrosSujos: () => [...janelas.values()].some(j => j.sujo),
  sair: () => app.quit(),
  reiniciar: executavel => { app.relaunch({ execPath: executavel }); app.exit(0) },
})

// No smoke, o tema do sistema fica de fora: as capturas do CI e as de qualquer PC saem iguais.
const barras = new Barras(app.getPath("userData"), {
  plataforma: process.platform,
  lerTema: !smoke,
  avisar: (janela, barra) => janela.webContents.send(IPC.mudouBarra, barra),
})

function janelaDe(evento: IpcMainInvokeEvent | Electron.IpcMainEvent): Janela {
  const j = janelas.get(evento.sender.id)
  if (!j || evento.senderFrame !== j.janela.webContents.mainFrame) throw new Error("Origem não autorizada.")
  return j
}

function handle(canal: string, fn: (j: Janela, ...args: unknown[]) => unknown) {
  ipcMain.handle(canal, (evento, ...args) => fn(janelaDe(evento), ...args))
}

const texto = (v: unknown, nome: string): string => {
  if (typeof v !== "string") throw new Error(`Parâmetro inválido: ${nome}.`)
  return v
}

/** A janela que já tem este arquivo aberto (o mesmo livro em duas janelas gravaria por cima um do outro). */
function janelaComArquivo(caminho: string): Janela | undefined {
  for (const j of janelas.values()) if (j.caminho === caminho || (!j.caminho && j.inicial === caminho)) return j
}

function mostrar(j: Janela) {
  if (j.janela.isMinimized()) j.janela.restore()
  j.janela.show()
  j.janela.focus()
}

async function lembrar(caminho: string) {
  await recentes.lembrar(caminho)
  app.addRecentDocument(caminho)
}

/** Lê o arquivo para esta janela, ou abre outra janela com ele. */
async function abrirCaminho(caminho: string, origem: Janela | null, aqui: boolean): Promise<Aberto | null> {
  const outra = janelaComArquivo(caminho)
  if (outra && outra !== origem) { mostrar(outra); return null }
  if (!origem || !aqui) { criarJanela(caminho); return null }
  const bytes = await lerLivro(caminho)
  origem.caminho = caminho
  origem.inicial = null
  await lembrar(caminho)
  return { caminho, nome: nomeDoLivro(caminho), bytes }
}

function registrarIpc() {
  handle(IPC.versao, () => app.getVersion())
  handle(IPC.inicial, async j => {
    if (!j.inicial) return null
    const caminho = j.inicial
    const bytes = await lerLivro(caminho)
    j.caminho = caminho
    j.inicial = null
    if (!smoke) await lembrar(caminho)
    return { caminho, nome: nomeDoLivro(caminho), bytes } satisfies Aberto
  })
  handle(IPC.abrir, async (j, aqui) => {
    const escolha = await dialog.showOpenDialog(j.janela, { properties: ["openFile"], filters: FILTRO, defaultPath: app.getPath("documents") })
    if (escolha.canceled || !escolha.filePaths[0]) return null
    return abrirCaminho(escolha.filePaths[0], j, aqui === true)
  })
  handle(IPC.abrirRecente, async (j, caminho, aqui) => {
    const c = texto(caminho, "caminho")
    if (!await recentes.contem(c)) throw new Error("Esse livro não está na lista de recentes.")
    return abrirCaminho(c, j, aqui === true)
  })
  handle(IPC.recentes, () => recentes.listar())
  handle(IPC.esquecerRecente, (_j, caminho) => recentes.esquecer(texto(caminho, "caminho")))
  handle(IPC.gravar, async (j, bytes, como, nome): Promise<Gravado | null> => {
    if (!(bytes instanceof Uint8Array)) throw new Error("Parâmetro inválido: conteúdo.")
    let caminho = como === true ? null : j.caminho
    if (!caminho) {
      const sugerido = texto(nome, "nome").replace(/[\\/:*?"<>|]/g, "-").slice(0, 120) || "Livro"
      const escolha = await dialog.showSaveDialog(j.janela, { defaultPath: join(j.caminho ? join(j.caminho, "..") : app.getPath("documents"), sugerido + ".tom"), filters: FILTRO })
      if (escolha.canceled || !escolha.filePath) return null
      caminho = comExtensao(escolha.filePath)
      const outra = janelaComArquivo(caminho)
      if (outra && outra !== j) throw new Error("Esse arquivo está aberto em outra janela.")
    }
    await gravarComSeguranca(caminho, bytes)
    j.caminho = caminho
    if (!smoke) await lembrar(caminho)
    return { caminho, nome: nomeDoLivro(caminho) }
  })
  handle(IPC.exportar, async (j, bytes, nome, formato): Promise<string | null> => {
    if (!(bytes instanceof Uint8Array)) throw new Error("Parâmetro inválido: conteúdo.")
    if (typeof formato !== "string" || !Object.hasOwn(FORMATOS, formato)) throw new Error("Formato de exportação desconhecido.")
    const { nome: tipo, extensao } = FORMATOS[formato as FormatoExportado]
    const sugerido = texto(nome, "nome").replace(/[\\/:*?"<>|]/g, "-").slice(0, 120) || "Livro"
    // No smoke não há quem responda ao diálogo: o arquivo vai para a pasta temporária, e o smoke o confere.
    if (smoke) { const destino = arquivoDoSmoke(extensao); await gravarComSeguranca(destino, bytes); return destino }
    const escolha = await dialog.showSaveDialog(j.janela, {
      defaultPath: join(j.caminho ? join(j.caminho, "..") : app.getPath("documents"), `${sugerido}.${extensao}`),
      filters: [{ name: tipo, extensions: [extensao] }],
    })
    if (escolha.canceled || !escolha.filePath) return null
    const caminho = escolha.filePath.toLowerCase().endsWith("." + extensao) ? escolha.filePath : `${escolha.filePath}.${extensao}`
    await gravarComSeguranca(caminho, bytes)
    return caminho
  })
  handle(IPC.pdf, async (j, nome, perfil): Promise<string | null> => {
    if (perfil !== "tela" && perfil !== "grafica") throw new Error("Parâmetro inválido: perfil.")
    const sugerido = texto(nome, "nome").replace(/[\\/:*?"<>|]/g, "-").slice(0, 120) || "Livro"
    let caminho = SMOKE_PDF
    if (!smoke) {
      const escolha = await dialog.showSaveDialog(j.janela, {
        defaultPath: join(j.caminho ? join(j.caminho, "..") : app.getPath("documents"), sugerido + ".pdf"),
        filters: [{ name: "PDF", extensions: ["pdf"] }],
      })
      if (escolha.canceled || !escolha.filePath) return null
      caminho = /\.pdf$/i.test(escolha.filePath) ? escolha.filePath : escolha.filePath + ".pdf"
    }
    // O tamanho de cada página vem do @page das folhas (preferCSSPageSize), sem margem nem cabeçalho do Chromium.
    const bytes = await j.janela.webContents.printToPDF({
      printBackground: true, preferCSSPageSize: true, margins: { top: 0, bottom: 0, left: 0, right: 0 },
      generateTaggedPDF: perfil === "tela", generateDocumentOutline: perfil === "tela",
    })
    await gravarComSeguranca(caminho, bytes)
    return caminho
  })
  handle(IPC.novaJanela, () => { criarJanela(null) })
  handle(IPC.atualizacao, () => atualizador.atual())
  handle(IPC.procurarAtualizacao, () => atualizador.procurar())
  handle(IPC.instalarAtualizacao, () => atualizador.instalar())
  handle(IPC.atualizacaoAutomatica, (_j, ligada) => atualizador.definirAutomatica(ligada === true))
  ipcMain.on(IPC.estado, (evento, sujo) => { janelaDe(evento).sujo = sujo === true })
  ipcMain.on(IPC.fecharLivro, evento => { const j = janelaDe(evento); j.caminho = null; j.sujo = false })
  handle(IPC.barra, j => barras.estado(j.janela))
  ipcMain.on(IPC.botaoDaJanela, (evento, botao) => {
    const { janela } = janelaDe(evento)
    if (!BOTOES.includes(botao as BotaoDaJanela)) return
    if (botao === "minimizar") janela.minimize()
    else if (botao === "fechar") janela.close()
    else if (janela.isFullScreen()) janela.setFullScreen(false)
    else if (janela.isMaximized()) janela.unmaximize()
    else janela.maximize()
  })
  handle(IPC.escolherBarra, async (_j, barra) => {
    if (barra !== "app" && barra !== "sistema") throw new Error("Parâmetro inválido: barra.")
    await barras.escolher(barra)
  })
  handle(IPC.reabrir, () => {
    if ([...janelas.values()].some(j => j.sujo)) return false
    // No AppImage, o executável de agora some quando o app fecha: reabre pelo arquivo .AppImage. O livro da linha de
    // comando fica de fora (a janela pode já estar em outro livro, ou no Início).
    const args = process.argv.slice(1).filter(a => !/\.tom$/i.test(a))
    app.relaunch(process.env.APPIMAGE ? { execPath: process.env.APPIMAGE, args } : { args })
    app.exit(0)
    return true
  })
  ipcMain.on(IPC.fechar, evento => {
    const j = janelaDe(evento)
    j.podeFechar = true
    j.janela.close()
  })
}

function criarJanela(inicial: string | null): BrowserWindow {
  const janela = new BrowserWindow({
    width: 1360, height: 900, minWidth: 360, minHeight: 560,
    backgroundColor: "#11131a", title: "Runas-Tome", show: !smoke || visual,
    ...barras.opcoes(),
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true,
      additionalArguments: [ARGUMENTO_DA_BARRA + barras.modoAtual],
    },
  })
  barras.ligar(janela)
  const j: Janela = { janela, inicial, caminho: null, sujo: false, podeFechar: false }
  const id = janela.webContents.id
  janelas.set(id, j)
  janela.on("closed", () => janelas.delete(id))

  // O app nunca abre outras páginas: links http(s) vão para o navegador do sistema, e só com o clique do usuário.
  janela.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: "deny" }
  })
  janela.webContents.on("will-navigate", (e, url) => {
    if (url.split("#")[0] !== janela.webContents.getURL().split("#")[0]) e.preventDefault()
  })
  attachContextMenu(janela, IPC.menuPedido, IPC.menuNativo)
  janela.webContents.ipc.on(IPC.adicionarPalavra, (_e, palavra) => { if (typeof palavra === "string" && palavra.length < 100) janela.webContents.session.addWordToSpellCheckerDictionary(palavra) })

  janela.on("close", e => {
    if (!j.sujo || j.podeFechar || smoke) return
    e.preventDefault()
    const resposta = dialog.showMessageBoxSync(janela, {
      type: "question", buttons: ["Salvar", "Não salvar", "Cancelar"], defaultId: 0, cancelId: 2, noLink: true,
      title: "Runas-Tome", message: "Salvar as mudanças antes de fechar?",
      detail: "As mudanças que não forem salvas se perdem.",
    })
    if (resposta === 0) janela.webContents.send(IPC.salvarEFechar)
    else if (resposta === 1) { j.podeFechar = true; janela.close() }
  })

  if (process.env.ELECTRON_RENDERER_URL) void janela.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void janela.loadFile(join(__dirname, "../renderer/index.html"))
  return janela
}

async function rodarSmoke() {
  let ok = false
  try {
    const escrever = process.argv.includes("--write")
    const caminho = await livroDeTeste()
    const janela = criarJanela(caminho)
    await new Promise<void>(r => janela.webContents.once("did-finish-load", () => r()))
    // `--visual`: as regras 13 e 14 (alinhamento e capturas), no lugar do roteiro.
    if (process.argv.includes("--visual")) {
      const opcao = (nome: string) => process.argv.find(a => a.startsWith(`--${nome}=`))?.slice(nome.length + 3)
      const referencias = opcao("referencias")
      const v = await rodarVisual(janela, {
        saida: opcao("capturas") ?? join(tmpdir(), "runas-tome-capturas"),
        referencias: referencias ?? "",
        // As letras saem diferentes em cada sistema: as referências são as do Linux do CI.
        comparar: !!referencias && process.platform === "linux",
        atualizar: !!referencias && process.argv.includes("--atualizar-capturas"),
      })
      console.log(JSON.stringify(v, null, 2))
      ok = v.problemas.length === 0
      app.exit(ok ? 0 : 1)
      return
    }
    const r = await janela.webContents.executeJavaScript(roteiro(escrever)) as Record<string, unknown>
    if (escrever) {
      r.arquivo = await conferirArquivo(caminho)
      r.exportacoes = await conferirExportacoes(arquivoDoSmoke, SMOKE_PDF)
    }
    // `--shot=<arquivo.png>`: guarda como a janela ficou, para conferir o visual.
    const shot = process.argv.find(a => a.startsWith("--shot="))?.slice(7)
    if (shot) await writeFile(shot, (await janela.webContents.capturePage()).toPNG())
    r.rede = { bloqueados: rede.bloqueados }
    r.ortografia = spellcheckPassed(spellcheckReport())
    console.log(JSON.stringify(r, null, 2))
    ok = passou(r)
  } catch (erro) {
    console.error(erro)
  }
  app.exit(ok ? 0 : 1)
}

// Janela única, como no Office: o livro aberto pelo gerenciador de arquivos vai para a janela que já existe, que troca
// de livro (perguntando antes se há algo a salvar).
app.on("second-instance", (_e, argv, pasta) => {
  const caminho = livroDaLinhaDeComando(argv, pasta)
  const qualquer: Janela | undefined = janelas.values().next().value
  if (!qualquer) { criarJanela(caminho); return }
  mostrar(qualquer)
  if (caminho && janelaComArquivo(caminho) !== qualquer) {
    qualquer.inicial = caminho
    qualquer.janela.webContents.send(IPC.abrirPedido)
  }
})

void app.whenReady().then(async () => {
  // Sem menu: os atalhos (Ctrl+S, Ctrl+O…) são da janela, e recarregar a página perderia o que não foi salvo.
  Menu.setApplicationMenu(null)
  configureSpellchecker()
  rede.ligar(session.defaultSession)
  registrarIpc()
  await barras.pronto
  if (smoke) { void rodarSmoke(); return }
  criarJanela(livroDaLinhaDeComando(process.argv))
  void atualizador.iniciar()
  app.on("activate", () => { if (!janelas.size) criarJanela(null) })
})

app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit() })
