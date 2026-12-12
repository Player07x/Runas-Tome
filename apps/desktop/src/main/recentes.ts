import { readFile, stat } from "node:fs/promises"
import { join } from "node:path"
import type { Recente } from "../compartilhado/ipc"
import { gravarComSeguranca, nomeDoLivro } from "./arquivos"

const LIMITE = 12
type Guardado = { caminho: string; quando: number }

/**
 * Os livros abertos por último, numa lista do próprio app (`recentes.json` no perfil). Só os caminhos desta lista,
 * os do diálogo e os da linha de comando podem ser lidos pela janela.
 */
export class Recentes {
  private lista: Guardado[] = []
  private carregada: Promise<void> | null = null
  private gravando: Promise<void> = Promise.resolve()

  constructor(private pasta: string, private agora: () => number = Date.now) {}

  private arquivo() { return join(this.pasta, "recentes.json") }

  private carregar(): Promise<void> {
    this.carregada ??= readFile(this.arquivo(), "utf8").then(texto => {
      const dados = JSON.parse(texto) as unknown
      if (!Array.isArray(dados)) return
      this.lista = dados.filter((d): d is Guardado => typeof d?.caminho === "string" && typeof d?.quando === "number").slice(0, LIMITE)
    }).catch(() => { this.lista = [] })
    return this.carregada
  }

  private salvar(): Promise<void> {
    const texto = JSON.stringify(this.lista, null, 2) + "\n"
    this.gravando = this.gravando.then(() => gravarComSeguranca(this.arquivo(), new TextEncoder().encode(texto))).catch(() => undefined)
    return this.gravando
  }

  async listar(): Promise<Recente[]> {
    await this.carregar()
    return Promise.all(this.lista.map(async r => ({
      caminho: r.caminho, nome: nomeDoLivro(r.caminho), quando: r.quando,
      existe: await stat(r.caminho).then(s => s.isFile(), () => false),
    })))
  }

  async contem(caminho: string): Promise<boolean> {
    await this.carregar()
    return this.lista.some(r => r.caminho === caminho)
  }

  async lembrar(caminho: string): Promise<void> {
    await this.carregar()
    this.lista = [{ caminho, quando: this.agora() }, ...this.lista.filter(r => r.caminho !== caminho)].slice(0, LIMITE)
    await this.salvar()
  }

  async esquecer(caminho: string): Promise<void> {
    await this.carregar()
    this.lista = this.lista.filter(r => r.caminho !== caminho)
    await this.salvar()
  }
}
