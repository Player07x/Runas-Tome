import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { createWriteStream } from "node:fs"
import { chmod, copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import type { ReadableStream as WebReadableStream } from "node:stream/web"
import { consultaVencida, escolherVersao, lerReleases, REPOSITORIO, somaDoArquivo, type Alvo, type Encontrada, type EstadoAtualizacao } from "../compartilhado/atualizacoes"
import { installDeb } from "./instalar-deb"

/** A única ida do app à internet: a API das Releases do Runas-Tome e os arquivos anexados a elas. */
export const API = `https://api.github.com/repos/${REPOSITORIO}/releases?per_page=20`
/** Só se baixa o que está nas Releases deste repositório (o GitHub redireciona para o servidor de arquivos dele). */
export const PREFIXO_DOWNLOAD = `https://github.com/${REPOSITORIO}/releases/download/`
const PRAZO = 20_000
/** A consulta sozinha espera a janela abrir antes de ir à rede. */
const ESPERA_INICIAL = 5000

export function alvoDeste(empacotado: boolean, plataforma = process.platform, env = process.env): Alvo | null {
  if (!empacotado) return null
  if (plataforma === "win32") return "windows"
  if (plataforma === "linux") return env.APPIMAGE ? "appimage" : "deb"
  return null
}

export async function procurar(atual: string, alvo: Alvo, buscar: typeof fetch = fetch): Promise<Encontrada> {
  const resposta = await buscar(API, { headers: { accept: "application/vnd.github+json", "user-agent": `Runas-Tome/${atual}` }, signal: AbortSignal.timeout(PRAZO) })
  if (resposta.status === 403 || resposta.status === 429) throw new Error("O GitHub limitou as consultas por agora. Tente de novo em alguns minutos.")
  if (!resposta.ok) throw new Error(`O GitHub respondeu ${resposta.status}.`)
  return escolherVersao(atual, lerReleases(await resposta.json()), alvo)
}

/** Baixa o instalador para `pasta` e confere pela soma publicada na Release. Se não bate, apaga e recusa. */
export async function baixar(e: Encontrada, pasta: string, andamento: (recebido: number, total: number) => void, buscar: typeof fetch = fetch): Promise<string> {
  const { instalador, soma } = e
  if (!e.nova || !instalador) throw new Error("Não há instalador novo para este sistema.")
  if (!soma) throw new Error("A Release não tem a soma SHA-256 do instalador; o app não instala sem conferir o arquivo.")
  for (const url of [instalador.url, soma.url]) if (!url.startsWith(PREFIXO_DOWNLOAD)) throw new Error("Endereço de download inesperado.")
  const somas = await buscar(soma.url, { signal: AbortSignal.timeout(PRAZO) })
  if (!somas.ok) throw new Error(`Não foi possível baixar a soma (${somas.status}).`)
  const esperada = somaDoArquivo(await somas.text(), instalador.nome)
  if (!esperada) throw new Error(`A soma publicada não é de ${instalador.nome}.`)
  const resposta = await buscar(instalador.url)
  if (!resposta.ok || !resposta.body) throw new Error(`Não foi possível baixar o instalador (${resposta.status}).`)
  const total = Number(resposta.headers.get("content-length")) || instalador.tamanho
  await mkdir(pasta, { recursive: true })
  const arquivo = join(pasta, instalador.nome), parcial = arquivo + ".part"
  const hash = createHash("sha256")
  let recebido = 0
  const contador = new TransformStream<Uint8Array, Uint8Array>({
    transform(pedaco, controle) {
      recebido += pedaco.byteLength
      hash.update(pedaco)
      andamento(recebido, total)
      controle.enqueue(pedaco)
    },
  })
  try {
    await pipeline(Readable.fromWeb(resposta.body.pipeThrough(contador) as WebReadableStream<Uint8Array>), createWriteStream(parcial))
    if (hash.digest("hex") !== esperada) throw new Error("O arquivo baixado não confere com a soma SHA-256 da Release. Nada foi instalado.")
    await rename(parcial, arquivo)
  } catch (erro) {
    await rm(parcial, { force: true })
    throw erro
  }
  return arquivo
}

/**
 * Instala o arquivo baixado: no Windows abre o instalador e o app fecha; no AppImage troca o próprio arquivo e
 * reinicia; no `.deb` instala pelo APT (com a autorização do polkit) e reinicia se der certo.
 */
export async function instalar(arquivo: string, alvo: Alvo, acoes: { sair(): void; reiniciar(executavel: string): void }, env = process.env, instalarDeb = installDeb): Promise<void> {
  if (alvo === "windows") {
    spawn(arquivo, [], { detached: true, stdio: "ignore" }).unref()
    setTimeout(() => acoes.sair(), 800)
    return
  }
  if (alvo === "appimage") {
    const atual = env.APPIMAGE
    if (!atual) throw new Error("Este app não está rodando como AppImage.")
    const proximo = atual + ".novo"
    await copyFile(arquivo, proximo)
    await chmod(proximo, 0o755)
    await rename(proximo, atual)
    acoes.reiniciar(atual)
    return
  }
  const r = await instalarDeb(arquivo)
  if (r?.warning) console.warn(r.warning)
  acoes.reiniciar(process.execPath)
}

type Opcoes = {
  versao: string
  alvo: Alvo | null
  /** Onde ficam as preferências (`atualizacao.json`) e de onde sai a pasta dos downloads. */
  perfil: string
  downloads: string
  avisar(estado: EstadoAtualizacao): void
  /** Se algum livro aberto tem mudanças: aí o app não reinicia para atualizar. */
  livrosSujos(): boolean
  sair(): void
  reiniciar(executavel: string): void
  buscar?: typeof fetch
  agora?: () => number
}

/** O estado único das atualizações, o mesmo em todas as janelas. */
export class Atualizador {
  private estado: EstadoAtualizacao
  private ultima: Encontrada | null = null
  private arquivo: string

  constructor(private o: Opcoes) {
    this.arquivo = join(o.perfil, "atualizacao.json")
    this.estado = { versao: o.versao, alvo: o.alvo, automatica: true, fase: "parado", disponivel: null, progresso: null, erro: "", consultado: null }
  }

  atual(): EstadoAtualizacao { return this.estado }

  private mudar(parte: Partial<EstadoAtualizacao>) {
    this.estado = { ...this.estado, ...parte }
    this.o.avisar(this.estado)
  }

  /** Lê as preferências e, se for o dia, consulta sozinho um pouco depois. */
  async iniciar(agendar: (fn: () => void, ms: number) => void = (fn, ms) => void setTimeout(fn, ms)) {
    try {
      const lido = JSON.parse(await readFile(this.arquivo, "utf8")) as { automatica?: unknown; consultado?: unknown }
      this.estado = { ...this.estado, automatica: lido.automatica !== false, consultado: typeof lido.consultado === "number" ? lido.consultado : null }
    } catch { /* primeira vez: ligada */ }
    const agora = this.o.agora?.() ?? Date.now()
    if (this.o.alvo && this.estado.automatica && consultaVencida(this.estado.consultado, agora)) agendar(() => void this.procurar(true), ESPERA_INICIAL)
  }

  private async guardar() {
    await writeFile(this.arquivo, JSON.stringify({ automatica: this.estado.automatica, consultado: this.estado.consultado }), "utf8").catch(() => {})
  }

  async definirAutomatica(ligada: boolean) {
    this.mudar({ automatica: ligada })
    await this.guardar()
  }

  /** A sozinha não mostra erro: sem internet, tenta de novo no próximo dia em que o app abrir. */
  async procurar(sozinha = false): Promise<EstadoAtualizacao> {
    if (!this.o.alvo) throw new Error("A atualização pelo app existe só no app instalado (Windows, .deb ou AppImage).")
    if (this.estado.fase !== "parado") return this.estado
    this.mudar({ fase: "procurando", erro: sozinha ? this.estado.erro : "" })
    try {
      const e = await procurar(this.o.versao, this.o.alvo, this.o.buscar)
      this.ultima = e
      const consultado = this.o.agora?.() ?? Date.now()
      this.mudar({ fase: "parado", consultado, disponivel: e.nova && e.instalador ? { versao: e.nova.versao, url: e.nova.url } : null })
      await this.guardar()
    } catch (erro) {
      this.mudar({ fase: "parado", erro: sozinha ? this.estado.erro : mensagem(erro) })
    }
    return this.estado
  }

  async instalar(): Promise<void> {
    const alvo = this.o.alvo
    if (!alvo || !this.ultima?.nova) throw new Error("Procure as atualizações primeiro.")
    if (this.estado.fase !== "parado") throw new Error("Uma atualização já está em andamento.")
    if (this.o.livrosSujos()) throw new Error("Salve os livros abertos antes de atualizar: o app reinicia no fim.")
    this.mudar({ fase: "baixando", erro: "", progresso: { recebido: 0, total: this.ultima.instalador?.tamanho ?? 0 } })
    try {
      const arquivo = await baixar(this.ultima, join(this.o.downloads, "Runas-Tome"), (recebido, total) => this.mudar({ progresso: { recebido, total } }), this.o.buscar)
      this.mudar({ fase: "instalando", progresso: null })
      await instalar(arquivo, alvo, { sair: this.o.sair, reiniciar: this.o.reiniciar })
    } catch (erro) {
      this.mudar({ fase: "parado", progresso: null, erro: mensagem(erro) })
      throw erro
    }
  }
}

const mensagem = (erro: unknown) => erro instanceof Error ? erro.message : String(erro)
