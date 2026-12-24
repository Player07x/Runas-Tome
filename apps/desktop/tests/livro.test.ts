import { describe, expect, it } from "vitest"
import { escreverTom, idDoAuxiliar, lerTom, type CapituloTom } from "@runas/tome"
import { destinosDoLivro, guardarImagem, imagensParaExportar, livroNovo, mover, novoCapitulo, problemaNoNome, resolverImagens, titulosDoCapitulo } from "../src/renderer/livro"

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

  it("resolve com o tamanho do arquivo e reaproveita a URL de um estado do livro para o seguinte", () => {
    const criar = URL.createObjectURL, revogar = URL.revokeObjectURL
    const urls: string[] = [], revogadas: string[] = []
    URL.createObjectURL = () => { urls.push("blob:y" + urls.length); return urls[urls.length - 1] }
    URL.revokeObjectURL = (u: string) => { revogadas.push(u) }
    try {
      // Um PNG de 3 × 2: só o cabeçalho importa.
      const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 3, 0, 0, 0, 2, 8, 6, 0, 0, 0])
      const cache = new Map()
      const a = resolverImagens(new Map([["mapa.png", png]]), cache)
      expect(a.resolver("mapa.png")).toEqual({ url: "blob:y0", largura: 3, altura: 2 })
      const outro = new Uint8Array([1, 2, 3])
      const b = resolverImagens(new Map([["mapa.png", png], ["x.png", outro]]), cache)
      expect(b.resolver("mapa.png")?.url).toBe("blob:y0")
      expect(urls).toHaveLength(1)
      // A imagem que saiu do livro tem a URL liberada.
      resolverImagens(new Map([["x.png", outro]]), cache)
      expect(revogadas).toEqual(["blob:y0"])
      expect(b.resolver("%%%")).toBeUndefined()
    } finally { URL.createObjectURL = criar; URL.revokeObjectURL = revogar }
  })

  it("guarda a imagem com um nome limpo e sem repetir, e a mesma imagem não entra duas vezes", () => {
    const um = new Uint8Array([1, 2]), dois = new Uint8Array([3, 4])
    let r = guardarImagem(new Map(), "Mapa: o reino|velho.JPEG", "image/jpeg", um)
    expect(r.caminho).toBe("Mapa o reino velho.jpg")
    r = guardarImagem(r.imagens, "mapa  o reino velho.jpg", "image/jpeg", dois)
    expect(r.caminho).toBe("mapa o reino velho 2.jpg")
    expect(r.imagens.size).toBe(2)
    expect(guardarImagem(r.imagens, "outro nome.png", "image/png", new Uint8Array([1, 2])).caminho).toBe("Mapa o reino velho.jpg")
    expect(guardarImagem(new Map(), ".png", "image/png", um).caminho).toBe("imagem.png")
  })
})

describe("imagens para o DOCX", () => {
  // Um PNG de 2 × 1 px (só o cabeçalho que dá o tamanho).
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1, 8, 2, 0, 0, 0])
  const imagens = new Map([["mapas/forja.png", png], ["icone.webp", new Uint8Array([1, 2, 3])]])

  it("acha a imagem pelo caminho ou só pelo nome, com o tamanho lido do arquivo", () => {
    const achar = imagensParaExportar(imagens)
    expect(achar("imagens/mapas/forja.png")).toEqual({ dados: png, tipo: "png", largura: 2, altura: 1 })
    expect(achar("Forja.png")?.largura).toBe(2)
  })

  it("deixa de fora o que o Word não abre e o que não existe", () => {
    const achar = imagensParaExportar(imagens)
    expect(achar("icone.webp")).toBeNull()
    expect(achar("sumida.png")).toBeNull()
  })
})
