import { mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { Recentes } from "../src/main/recentes"

describe("livros recentes", () => {
  it("guarda o último primeiro, sem repetir, até 12, e diz se o arquivo ainda existe", async () => {
    const pasta = await mkdtemp(join(tmpdir(), "tome-recentes-"))
    let t = 0
    const r = new Recentes(pasta, () => ++t)
    await writeFile(join(pasta, "a.tom"), "")
    for (let i = 0; i < 14; i++) await r.lembrar(join(pasta, `l${i}.tom`))
    await r.lembrar(join(pasta, "a.tom"))
    await r.lembrar(join(pasta, "l13.tom"))
    const lista = await r.listar()
    expect(lista).toHaveLength(12)
    expect(lista.slice(0, 2).map(x => x.nome)).toEqual(["l13", "a"])
    expect(lista[1].existe).toBe(true)
    expect(lista[0].existe).toBe(false)
    // outra instância lê o que foi gravado
    const outra = new Recentes(pasta)
    expect(await outra.contem(join(pasta, "a.tom"))).toBe(true)
    await outra.esquecer(join(pasta, "a.tom"))
    expect(await new Recentes(pasta).contem(join(pasta, "a.tom"))).toBe(false)
  })

  it("um recentes.json estragado vira uma lista vazia", async () => {
    const pasta = await mkdtemp(join(tmpdir(), "tome-recentes-"))
    await writeFile(join(pasta, "recentes.json"), "{ não é json")
    expect(await new Recentes(pasta).listar()).toEqual([])
  })
})
