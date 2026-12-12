import { randomBytes } from "node:crypto"
import { open, readFile, rename, stat, unlink } from "node:fs/promises"
import { basename, dirname, extname, join } from "node:path"
import { fileURLToPath } from "node:url"

/** O mesmo teto do `lerTom`: um `.tom` maior que isso nem é lido. */
export const TAMANHO_MAXIMO = 512 * 1024 * 1024

/** Erros do Windows quando outro programa (antivírus, indexador) está com o arquivo aberto. */
const OCUPADO = new Set(["EPERM", "EACCES", "EBUSY"])

type Opcoes = {
  plataforma?: NodeJS.Platform
  trocar?: (de: string, para: string) => Promise<void>
  esperar?: (ms: number) => Promise<void>
}

/** Troca `para` por `de` de uma vez. No Windows, tenta de novo por até ~2 s enquanto alguém lê o arquivo. */
export async function trocarArquivo(de: string, para: string, opcoes: Opcoes = {}): Promise<void> {
  const { plataforma = process.platform, trocar = rename, esperar = (ms: number) => new Promise<void>(r => setTimeout(r, ms)) } = opcoes
  for (let tentativa = 1; ; tentativa++) {
    try {
      return await trocar(de, para)
    } catch (erro) {
      const codigo = (erro as NodeJS.ErrnoException).code
      if (plataforma !== "win32" || !codigo || !OCUPADO.has(codigo) || tentativa >= 10) throw erro
      await esperar(50 * tentativa)
    }
  }
}

/**
 * Grava sem nunca deixar meio arquivo: escreve um temporário na mesma pasta, força para o disco e troca. Se algo falhar,
 * o arquivo antigo fica como estava.
 */
export async function gravarComSeguranca(caminho: string, bytes: Uint8Array, opcoes: Opcoes = {}): Promise<void> {
  const temporario = join(dirname(caminho), `.${basename(caminho)}.${randomBytes(6).toString("hex")}.tmp`)
  try {
    const arquivo = await open(temporario, "wx")
    try {
      await arquivo.writeFile(bytes)
      await arquivo.sync()
    } finally {
      await arquivo.close()
    }
    await trocarArquivo(temporario, caminho, opcoes)
  } catch (erro) {
    await unlink(temporario).catch(() => undefined)
    throw erro
  }
}

export async function lerLivro(caminho: string): Promise<Uint8Array> {
  const info = await stat(caminho)
  if (!info.isFile()) throw new Error("Não é um arquivo.")
  if (info.size > TAMANHO_MAXIMO) throw new Error("O arquivo passa de 512 MB.")
  return new Uint8Array(await readFile(caminho))
}

/** O nome que aparece na janela: o do arquivo, sem o `.tom`. */
export function nomeDoLivro(caminho: string): string {
  const nome = basename(caminho)
  return extname(nome).toLowerCase() === ".tom" ? nome.slice(0, -4) : nome
}

/** O diálogo de salvar pode devolver o nome sem extensão. */
export function comExtensao(caminho: string): string {
  return extname(caminho).toLowerCase() === ".tom" ? caminho : caminho + ".tom"
}

/**
 * O `.tom` que o sistema passou na linha de comando (abrir pelo gerenciador de arquivos). No Linux, o atalho do app
 * pede endereços (`%U`), e o gerenciador pode mandar `file:///…`.
 */
export function livroDaLinhaDeComando(argv: readonly string[], pastaAtual = process.cwd()): string | null {
  for (const bruto of argv.slice(1)) {
    let arg = bruto
    if (/^file:\/\//i.test(arg)) {
      try { arg = fileURLToPath(arg) } catch { continue }
    }
    if (arg.startsWith("-") || extname(arg).toLowerCase() !== ".tom") continue
    return /^([A-Za-z]:[\\/]|[\\/])/.test(arg) ? arg : join(pastaAtual, arg)
  }
  return null
}
