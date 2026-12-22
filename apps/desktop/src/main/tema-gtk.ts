import { execFile } from "node:child_process"
import { readFile, stat } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, extname, join, resolve, sep } from "node:path"
import { BOTOES, lerOrdem, type BotaoDaJanela, type EstadoDoBotao, type ImagensDosBotoes } from "../compartilhado/janela"

/**
 * Os botões da janela como o tema GTK os desenha. Muitos temas (Dracula, WhiteSur, Orchis…) põem uma imagem em cada
 * botão: `.titlebar .titlebutton.close { background-image: url("../assets/close.svg") }`, com outra para `:hover`,
 * `:active` e `:backdrop` (janela sem foco). O app lê essas regras do `gtk.css` do tema e usa as mesmas imagens. Os
 * temas que desenham o botão com ícone simbólico (Adwaita, Yaru) não têm imagem: o app desenha os dele.
 */

const NOMES: Record<string, BotaoDaJanela> = { close: "fechar", minimize: "minimizar", maximize: "maximizar" }
/** Uma imagem de botão é pequena; um arquivo grande não é imagem de botão (e não vai para a janela). */
const MAIOR_IMAGEM = 256 * 1024
const MAIOR_CSS = 4 * 1024 * 1024
const TIPOS: Record<string, string> = { ".svg": "image/svg+xml", ".png": "image/png" }

export type LerArquivo = (caminho: string) => Promise<string | null>

/** Tira os comentários e devolve as regras `seletor { corpo }`, na ordem do arquivo, e os `@import`. */
function regrasDoCss(css: string): { importa: string[]; regras: { seletor: string; corpo: string }[] } {
  const semComentarios = css.replace(/\/\*[\s\S]*?\*\//g, "")
  const importa: string[] = []
  for (const m of semComentarios.matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?\s*;/g)) importa.push(m[1])
  const regras: { seletor: string; corpo: string }[] = []
  let i = 0
  while (i < semComentarios.length) {
    const abre = semComentarios.indexOf("{", i)
    if (abre < 0) break
    const fecha = semComentarios.indexOf("}", abre)
    if (fecha < 0) break
    // O seletor começa depois da última regra ou do último `@import`/`@define-color` (que acabam em `;`).
    const antes = semComentarios.slice(i, abre)
    const seletor = antes.slice(antes.lastIndexOf(";") + 1).trim()
    regras.push({ seletor, corpo: semComentarios.slice(abre + 1, fecha) })
    i = fecha + 1
  }
  return { importa, regras }
}

/** Divide "a, b:not(c, d)" em ["a", "b:not(c, d)"]. */
function seletores(lista: string): string[] {
  const partes: string[] = []
  let fundo = 0, comeco = 0
  for (let i = 0; i < lista.length; i++) {
    const c = lista[i]
    if (c === "(") fundo++
    else if (c === ")") fundo--
    else if (c === "," && fundo === 0) { partes.push(lista.slice(comeco, i)); comeco = i + 1 }
  }
  partes.push(lista.slice(comeco))
  return partes.map(p => p.trim()).filter(Boolean)
}

/** Qual botão e qual estado um seletor pinta; null se não for o botão da barra de título num estado que o app usa. */
export function alvoDoSeletor(seletor: string): { botao: BotaoDaJanela; estado: EstadoDoBotao } | null {
  if (!/titlebutton/.test(seletor)) return null
  // Só a barra de título comum: nada de modo de seleção, janela maximizada ou botão desabilitado.
  if (!/(\.titlebar|headerbar|\.header-bar)/.test(seletor) || /\.selection-mode|\.maximized|:disabled|\.default-decoration/.test(seletor)) return null
  const tipo = /\.(close|minimize|maximize)(?![\w-])/.exec(seletor)
  if (!tipo) return null
  const sem = seletor.replace(/:not\([^)]*\)/g, "")
  const desfocado = /:backdrop/.test(sem), passando = /:hover/.test(sem), pressionado = /:(active|checked)/.test(sem)
  // Outros estados (foco, seleção) não são de botão de janela parado.
  if (/:(focus|selected|drop)/.test(sem)) return null
  // Sem foco e com o mouse por cima é um estado que o app não distingue: fica o do mouse por cima.
  if (desfocado && (passando || pressionado)) return null
  const estado: EstadoDoBotao = desfocado ? "desfocado" : pressionado ? "pressionado" : passando ? "passando" : "normal"
  return { botao: NOMES[tipo[1]], estado }
}

/** A imagem que o corpo da regra põe no fundo: a URL, `null` para `none`, `undefined` se a regra não mexe no fundo. */
function imagemDoCorpo(corpo: string): string | null | undefined {
  const m = /(?:^|;|\s)background-image\s*:\s*([^;]+)/.exec(corpo)
  if (!m) return undefined
  const url = /url\(\s*["']?([^"')]+)["']?\s*\)/.exec(m[1])
  return url ? url[1] : null
}

/**
 * Percorre o `gtk.css` do tema (e o que ele importa) e devolve, para cada botão e estado, o caminho da imagem. Vale a
 * última regra que mexe no fundo daquele botão naquele estado, como na cascata (sem contar a especificidade).
 */
export async function imagensDoTema(css: string, ler: LerArquivo, raiz: string): Promise<Record<BotaoDaJanela, Partial<Record<EstadoDoBotao, string>>>> {
  const achadas: Record<BotaoDaJanela, Partial<Record<EstadoDoBotao, string>>> = { minimizar: {}, maximizar: {}, fechar: {} }
  const vistos = new Set<string>()
  const percorrer = async (arquivo: string, profundidade: number) => {
    if (profundidade > 8 || vistos.has(arquivo)) return
    vistos.add(arquivo)
    const texto = await ler(arquivo)
    if (texto === null) return
    const { importa, regras } = regrasDoCss(texto)
    // O GTK aplica os imports antes das regras do próprio arquivo.
    for (const i of importa) {
      const alvo = dentroDe(raiz, resolve(dirname(arquivo), i))
      if (alvo) await percorrer(alvo, profundidade + 1)
    }
    for (const { seletor, corpo } of regras) {
      const imagem = imagemDoCorpo(corpo)
      if (imagem === undefined) continue
      for (const s of seletores(seletor)) {
        const alvo = alvoDoSeletor(s)
        if (!alvo) continue
        const caminho = imagem === null ? null : dentroDe(raiz, resolve(dirname(arquivo), imagem))
        if (caminho && TIPOS[extname(caminho).toLowerCase()]) achadas[alvo.botao][alvo.estado] = caminho
        else delete achadas[alvo.botao][alvo.estado]
      }
    }
  }
  await percorrer(css, 0)
  return achadas
}

/** O caminho, se ele estiver dentro da pasta do tema (um tema não lê nada fora dela). */
function dentroDe(raiz: string, caminho: string): string | null {
  return caminho === raiz || caminho.startsWith(raiz.endsWith(sep) ? raiz : raiz + sep) ? caminho : null
}

const lerTexto: LerArquivo = async caminho => {
  try {
    if ((await stat(caminho)).size > MAIOR_CSS) return null
    return await readFile(caminho, "utf8")
  } catch { return null }
}

async function comoDataUrl(caminho: string): Promise<string | null> {
  try {
    if ((await stat(caminho)).size > MAIOR_IMAGEM) return null
    return `data:${TIPOS[extname(caminho).toLowerCase()]};base64,${(await readFile(caminho)).toString("base64")}`
  } catch { return null }
}

function gsettings(esquema: string, chave: string): Promise<string | null> {
  return new Promise(r => {
    execFile("gsettings", ["get", esquema, chave], { timeout: 1500, encoding: "utf8" }, (erro, saida) => {
      r(erro ? null : saida.trim().replace(/^'(.*)'$/, "$1"))
    })
  })
}

/** O `settings.ini` do GTK 3 do usuário: o que vale quando não há gsettings (outros ambientes que não o GNOME). */
async function doSettingsIni(chave: string): Promise<string | null> {
  const pasta = process.env.XDG_CONFIG_HOME || join(homedir(), ".config")
  const texto = await lerTexto(join(pasta, "gtk-3.0", "settings.ini"))
  const m = texto && new RegExp(`^\\s*${chave}\\s*=\\s*(.+)$`, "m").exec(texto)
  return m ? m[1].trim().replace(/^"(.*)"$/, "$1") : null
}

/** As pastas onde um tema GTK pode estar, na ordem em que o GTK procura. */
function pastasDeTemas(): string[] {
  const casa = homedir()
  const dados = process.env.XDG_DATA_HOME || join(casa, ".local", "share")
  const sistema = (process.env.XDG_DATA_DIRS || "/usr/local/share:/usr/share").split(":").filter(Boolean)
  return [join(dados, "themes"), join(casa, ".themes"), ...sistema.map(p => join(p, "themes"))]
}

async function existe(caminho: string): Promise<boolean> {
  try { return (await stat(caminho)).isFile() } catch { return false }
}

export type TemaDaJanela = { tema: string | null; inicio: BotaoDaJanela[]; fim: BotaoDaJanela[]; imagens: ImagensDosBotoes | null }

/** Lê do sistema a ordem dos botões e as imagens do tema GTK. Nada aqui falha: sem resposta, fica a ordem padrão. */
export async function lerTemaDaJanela(): Promise<TemaDaJanela> {
  const [ordemGnome, temaGnome, esquema] = await Promise.all([
    gsettings("org.gnome.desktop.wm.preferences", "button-layout"),
    gsettings("org.gnome.desktop.interface", "gtk-theme"),
    gsettings("org.gnome.desktop.interface", "color-scheme"),
  ])
  const ordem = lerOrdem(ordemGnome ?? await doSettingsIni("gtk-decoration-layout"))
  const tema = process.env.GTK_THEME?.split(":")[0] || temaGnome || await doSettingsIni("gtk-theme-name")
  if (!tema || /[\\/]/.test(tema)) return { tema: tema ?? null, ...ordem, imagens: null }
  const escuro = esquema === "prefer-dark" || process.env.GTK_THEME?.endsWith(":dark")
  for (const pasta of pastasDeTemas()) {
    const raiz = join(pasta, tema)
    const css = escuro && await existe(join(raiz, "gtk-3.0", "gtk-dark.css")) ? join(raiz, "gtk-3.0", "gtk-dark.css") : join(raiz, "gtk-3.0", "gtk.css")
    if (!await existe(css)) continue
    const caminhos = await imagensDoTema(css, lerTexto, raiz)
    return { tema, ...ordem, imagens: await carregarImagens(caminhos, [...ordem.inicio, ...ordem.fim]) }
  }
  return { tema, ...ordem, imagens: null }
}

/** As imagens viram `data:`. Se algum botão mostrado não tiver a imagem normal, o app desenha os três (misturar destoa). */
async function carregarImagens(caminhos: Record<BotaoDaJanela, Partial<Record<EstadoDoBotao, string>>>, mostrados: BotaoDaJanela[]): Promise<ImagensDosBotoes | null> {
  if (!mostrados.length || mostrados.some(b => !caminhos[b].normal)) return null
  const imagens: ImagensDosBotoes = { minimizar: {}, maximizar: {}, fechar: {} }
  for (const botao of BOTOES) {
    for (const [estado, caminho] of Object.entries(caminhos[botao]) as [EstadoDoBotao, string][]) {
      const url = await comoDataUrl(caminho)
      if (url) imagens[botao][estado] = url
    }
  }
  return mostrados.every(b => imagens[b].normal) ? imagens : null
}
