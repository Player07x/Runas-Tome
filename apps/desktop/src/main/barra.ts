import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { nativeTheme, type BrowserWindow, type BrowserWindowConstructorOptions } from "electron"
import { ORDEM_PADRAO, type BarraDaJanela, type ModoDaBarra } from "../compartilhado/janela"
import { gravarComSeguranca } from "./arquivos"
import { lerTemaDaJanela, type TemaDaJanela } from "./tema-gtk"

/** A altura da barra do livro (regra 3 do AGENTS.md); os botões do Windows ficam nela, menos a linha de baixo. */
const ALTURA_DA_BARRA = 48
/** As cores da barra do livro (`--panel` e `--text` do app.css), para os botões do Windows combinarem com ela. */
const CORES = { claro: { color: "#ffffff", symbolColor: "#222a42" }, escuro: { color: "#191d27", symbolColor: "#f0f2fa" } }

/**
 * A barra de título de cada janela: o modo (fixo enquanto o app roda, porque a moldura só se escolhe ao criar a
 * janela), a escolha guardada em `janela.json` no perfil e o tema do sistema, lido de novo quando a janela volta ao foco.
 */
export class Barras {
  private preferida: "app" | "sistema" = "app"
  /** Pronto quando a escolha guardada foi lida: o app espera por ele antes de abrir a primeira janela. */
  readonly pronto: Promise<void>
  private modo: ModoDaBarra = "sistema"
  private tema: TemaDaJanela | null = null
  private lido = 0
  private lendo: Promise<TemaDaJanela> | null = null

  constructor(private perfil: string, private o: { plataforma: NodeJS.Platform; lerTema: boolean; avisar: (j: BrowserWindow, barra: BarraDaJanela) => void }) {
    this.pronto = readFile(this.arquivo(), "utf8").then(t => {
      const lido = JSON.parse(t) as { barra?: unknown }
      if (lido.barra === "sistema") this.preferida = "sistema"
    }).catch(() => {}).then(() => { this.modo = this.escolherModo() })
  }

  private arquivo() { return join(this.perfil, "janela.json") }

  get modoAtual(): ModoDaBarra { return this.modo }

  private escolherModo(): ModoDaBarra {
    if (this.preferida === "sistema") return "sistema"
    if (this.o.plataforma === "linux") return "propria"
    if (this.o.plataforma === "win32") return "sobreposta"
    return "sistema"
  }

  /** As opções de moldura da janela nova. */
  opcoes(): BrowserWindowConstructorOptions {
    const modo = this.modo
    if (modo === "propria") return { frame: false }
    if (modo === "sobreposta") return { titleBarStyle: "hidden", titleBarOverlay: { ...this.cores(), height: ALTURA_DA_BARRA - 1 } }
    return {}
  }

  private cores() { return nativeTheme.shouldUseDarkColors ? CORES.escuro : CORES.claro }

  /** Lê o tema do sistema (no máximo uma vez a cada 5 s: a janela pede de novo a cada foco). */
  private lerTema(): Promise<TemaDaJanela> {
    if (!this.o.lerTema) return Promise.resolve({ tema: null, ...ORDEM_PADRAO, imagens: null })
    if (this.tema && Date.now() - this.lido < 5000) return Promise.resolve(this.tema)
    this.lendo ??= lerTemaDaJanela().then(t => {
      this.tema = t
      this.lido = Date.now()
      this.lendo = null
      return t
    })
    return this.lendo
  }

  async estado(janela: BrowserWindow): Promise<BarraDaJanela> {
    const modo = this.modo
    // Fora do Linux, a ordem é a do Windows e não há tema para ler.
    const tema = modo === "propria" ? await this.lerTema() : { tema: null, ...ORDEM_PADRAO, imagens: null }
    return { modo, preferida: this.preferida, ...tema, maximizada: janela.isMaximized(), focada: janela.isFocused() }
  }

  /** Liga os avisos da janela: foco, maximizar e o tema claro/escuro (as cores dos botões do Windows). */
  ligar(janela: BrowserWindow) {
    const avisar = () => { if (!janela.isDestroyed()) void this.estado(janela).then(b => this.o.avisar(janela, b)) }
    for (const evento of ["focus", "blur", "maximize", "unmaximize", "enter-full-screen", "leave-full-screen"] as const) janela.on(evento as "focus", avisar)
    const cores = () => {
      if (janela.isDestroyed()) return
      if (this.modo === "sobreposta") janela.setTitleBarOverlay({ ...this.cores(), height: ALTURA_DA_BARRA - 1 })
      avisar()
    }
    nativeTheme.on("updated", cores)
    janela.on("closed", () => nativeTheme.off("updated", cores))
  }

  /** Guarda a escolha; vale quando o app abrir de novo (a moldura não muda numa janela aberta). */
  async escolher(barra: "app" | "sistema") {
    this.preferida = barra
    await gravarComSeguranca(this.arquivo(), new TextEncoder().encode(JSON.stringify({ barra }) + "\n"))
  }
}
