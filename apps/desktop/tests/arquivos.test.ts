import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { comExtensao, gravarComSeguranca, lerLivro, livroDaLinhaDeComando, nomeDoLivro, trocarArquivo } from "../src/main/arquivos"

describe("arquivos do app", () => {
  it("grava trocando o arquivo de uma vez e não deixa temporário", async () => {
    const pasta = await mkdtemp(join(tmpdir(), "tome-app-"))
    const caminho = join(pasta, "Livro.tom")
    await writeFile(caminho, "antigo")
    await gravarComSeguranca(caminho, new TextEncoder().encode("novo"))
    expect(await readFile(caminho, "utf8")).toBe("novo")
    expect(await readdir(pasta)).toEqual(["Livro.tom"])
  })

  it("se a troca falha, o arquivo antigo fica e o temporário some", async () => {
    const pasta = await mkdtemp(join(tmpdir(), "tome-app-"))
    const caminho = join(pasta, "Livro.tom")
    await writeFile(caminho, "antigo")
    await expect(gravarComSeguranca(caminho, new Uint8Array([1]), { trocar: async () => { throw new Error("disco cheio") } })).rejects.toThrow("disco cheio")
    expect(await readFile(caminho, "utf8")).toBe("antigo")
    expect(await readdir(pasta)).toEqual(["Livro.tom"])
  })

  it("no Windows, tenta de novo enquanto outro programa lê o arquivo", async () => {
    let tentativas = 0
    await trocarArquivo("a", "b", {
      plataforma: "win32", esperar: async () => undefined,
      trocar: async () => { if (++tentativas < 3) throw Object.assign(new Error("ocupado"), { code: "EBUSY" }) },
    })
    expect(tentativas).toBe(3)
    await expect(trocarArquivo("a", "b", { plataforma: "linux", trocar: async () => { throw Object.assign(new Error("x"), { code: "EBUSY" }) } })).rejects.toThrow()
  })

  it("lê o livro e recusa o que não é arquivo", async () => {
    const pasta = await mkdtemp(join(tmpdir(), "tome-app-"))
    await writeFile(join(pasta, "a.tom"), "zip")
    expect(new TextDecoder().decode(await lerLivro(join(pasta, "a.tom")))).toBe("zip")
    await expect(lerLivro(pasta)).rejects.toThrow("Não é um arquivo")
  })

  it("acha o .tom da linha de comando e dá o nome do livro", () => {
    expect(livroDaLinhaDeComando(["runas-tome", "--no-sandbox", "/home/x/Valknut.tom"])).toBe("/home/x/Valknut.tom")
    expect(livroDaLinhaDeComando(["Runas-Tome.exe", "C:\\Livros\\Valknut.TOM"])).toBe("C:\\Livros\\Valknut.TOM")
    expect(livroDaLinhaDeComando(["runas-tome", "Valknut.tom"], "/tmp")).toBe(join("/tmp", "Valknut.tom"))
    expect(livroDaLinhaDeComando(["runas-tome", "nota.md"])).toBeNull()
    expect(livroDaLinhaDeComando(["runas-tome", "file:///home/x/Livro%20de%20teste.tom"])).toBe("/home/x/Livro de teste.tom")
    expect(nomeDoLivro("/x/Valknut (1ª Edição).tom")).toBe("Valknut (1ª Edição)")
    expect(comExtensao("/x/Livro")).toBe("/x/Livro.tom")
    expect(comExtensao("/x/Livro.TOM")).toBe("/x/Livro.TOM")
  })
})
