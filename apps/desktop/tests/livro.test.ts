import { describe, expect, it } from "vitest"
import { escreverTom, idDoAuxiliar, lerTom, type CapituloTom } from "@runas/tome"
import { destinosDoLivro, livroNovo, mover, novoCapitulo, problemaNoNome, resolverImagens, titulosDoCapitulo } from "../src/renderer/livro"

const cap = (id: string, nome: string, md: string): CapituloTom => ({ id, nome, md, aux: null })

describe("livro do app", () => {
  it("um livro novo tem um capítulo ligado ao seu id e vira um .tom válido", () => {
    const tom = livroNovo()
    expect(tom.capitulos).toHaveLength(1)
    const c = tom.capitulos[0]
    expect(idDoAuxiliar(c.md)).toBe(c.id)
    const volta = lerTom(escreverTom(tom))
    expect(volta.capitulos[0]).toEqual(c)
  })

  it("capítulo novo ganha nome e id que ninguém tem", () => {
    const tom = livroNovo()
    tom.capitulos.push(cap("x", "Capítulo 2", "# Capítulo 2\n"))
    const novo = novoCapitulo(tom)
    expect(novo.nome).toBe("Capítulo 3")
    expect(tom.capitulos.map(c => c.id)).not.toContain(novo.id)
  })

  it("o nome do capítulo tem de servir de nome de arquivo e ser único", () => {
    const tom = { ...livroNovo(), capitulos: [cap("a", "Runas", ""), cap("b", "Magia", "")] }
    expect(problemaNoNome(tom, "  ", "a")).toMatch(/Dê um nome/)
    expect(problemaNoNome(tom, "../fora", "a")).toMatch(/não pode/)
    expect(problemaNoNome(tom, "a:b", "a")).toMatch(/não pode/)
    expect(problemaNoNome(tom, "magia", "a")).toMatch(/Já existe/)
    expect(problemaNoNome(tom, "Parte I/Runas", "a")).toBeNull()
    expect(problemaNoNome(tom, "Runas", "a")).toBeNull()
  })

  it("move capítulos dentro dos limites", () => {
    expect(mover([1, 2, 3], 0, 2)).toEqual([2, 3, 1])
    expect(mover([1, 2, 3], 2, -5)).toEqual([3, 1, 2])
  })

  it("lista os títulos e escolhe o destino no capítulo aberto antes dos outros", () => {
    const capitulos = [
      cap("a", "1", "# Os Nove Mundos\n\n## Runas\n\nTexto.\n"),
      cap("b", "2", "# A Forja\n\n## Runas\n\n### Preço da encomenda\n"),
    ]
    expect(titulosDoCapitulo(capitulos[1])).toEqual([{ texto: "A Forja", nivel: 1 }, { texto: "Runas", nivel: 2 }, { texto: "Preço da encomenda", nivel: 3 }])
    expect(destinosDoLivro(capitulos, 0).get("runas")).toMatchObject({ indice: 0, titulo: "Runas" })
    expect(destinosDoLivro(capitulos, 1).get("runas")).toMatchObject({ indice: 1, titulo: "Runas" })
    expect(destinosDoLivro(capitulos, 0).get("a forja")).toEqual({ indice: 1, titulo: "A Forja", nome: "A Forja" })
    // sem o artigo: "na Forja", "dos Nove Mundos"
    expect(destinosDoLivro(capitulos, 1).get("forja")).toEqual({ indice: 1, titulo: "A Forja", nome: "Forja" })
    expect(destinosDoLivro(capitulos, 1).get("nove mundos")).toEqual({ indice: 0, titulo: "Os Nove Mundos", nome: "Nove Mundos" })
  })

  it("acha a imagem do .tom com ou sem imagens/ e só pelo nome", () => {
    const urls: string[] = []
    const criar = URL.createObjectURL
    URL.createObjectURL = () => { urls.push("blob:x" + urls.length); return urls[urls.length - 1] }
    try {
      const { resolver } = resolverImagens(new Map([["Anexos/forja.webp", new Uint8Array([1])], ["capa.txt", new Uint8Array([2])]]))
      expect(resolver("imagens/Anexos/forja.webp")?.url).toBe("blob:x0")
      expect(resolver("Anexos/forja.webp")?.url).toBe("blob:x0")
      expect(resolver("FORJA.webp")?.url).toBe("blob:x0")
      expect(resolver("capa.txt")).toBeUndefined()
      expect(resolver("outra.png")).toBeUndefined()
      expect(urls).toHaveLength(1)
    } finally { URL.createObjectURL = criar }
  })
})
