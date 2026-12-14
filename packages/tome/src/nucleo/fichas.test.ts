import { describe, expect, it } from "vitest"
import { converterEmFicha, escreverCampos, lerCampos, nomeDaFicha, separarCampos, tipoDaFicha } from "./fichas"
import { lerMarkdown } from "./markdown/ler"
import { escreverMarkdown } from "./markdown/escrever"

// Texto escrito para o teste.
const FICHA = "> [!magia] Lança de Gelo\n> **Custo:** 3 PM · **Tipo:** Feitiço · **Alcance:** Projétil\n> **Requisito:** Frio Básico\n>\n> Uma lança de gelo atinge o alvo.\n"

describe("fichas", () => {
  it("reconhece os tipos de callout que são ficha", () => {
    expect(tipoDaFicha("Magia")).toBe("magia")
    expect(tipoDaFicha("raça")).toBe("raca")
    expect(tipoDaFicha("nota")).toBeNull()
  })

  it("lê e escreve a linha de campos", () => {
    expect(lerCampos("**Custo:** 3 PM · **Tipo**: Feitiço\n**Requisito:** Frio")).toEqual([
      { rotulo: "Custo", valor: "3 PM" }, { rotulo: "Tipo", valor: "Feitiço" }, { rotulo: "Requisito", valor: "Frio" }])
    expect(lerCampos("Texto antes **Custo:** 3 PM")).toBeNull()
    expect(lerCampos("Só texto")).toBeNull()
    expect(escreverCampos([{ rotulo: "Requisito", valor: "Frio" }, { rotulo: "Custo", valor: "3 PM" }, { rotulo: "Tipo", valor: "Feitiço" }]))
      .toBe("**Custo:** 3 PM · **Tipo:** Feitiço\n**Requisito:** Frio")
  })

  it("separa etiquetas, atributos da criatura e campos com rótulo; campo vazio não sai", () => {
    const r = separarCampos("criatura", [
      { rotulo: "Categoria", valor: "Fera" }, { rotulo: "PV", valor: "20" }, { rotulo: "Custo", valor: "Custo: 1 PV" },
      { rotulo: "Material", valor: "" }, { rotulo: "Habitat", valor: "Florestas do norte" }])
    expect(r.etiquetas).toEqual(["Fera", "1 PV"])
    expect(r.atributos).toEqual([{ rotulo: "PV", valor: "20" }])
    expect(r.campos).toEqual([{ rotulo: "Habitat", valor: "Florestas do norte" }])
  })

  it("abre a ficha com os campos e volta ao mesmo .md", () => {
    const { doc } = lerMarkdown(FICHA)
    const caixa = doc.firstChild!
    expect(caixa.type.name).toBe("caixa")
    expect(caixa.child(1).type.name).toBe("ficha_campos")
    expect(caixa.child(1).attrs.campos).toHaveLength(4)
    expect(escreverMarkdown(doc)).toBe(FICHA)
  })

  it("um callout comum continua com o parágrafo", () => {
    const md = "> [!nota] Aviso\n> **Atenção:** texto qualquer\n"
    expect(lerMarkdown(md).doc.firstChild!.child(1).type.name).toBe("paragrafo")
  })

  it("campos mudados saem no formato do Codex", () => {
    const { doc } = lerMarkdown(FICHA)
    const campos = doc.firstChild!.child(1)
    const trocado = campos.type.create({ campos: [{ rotulo: "Custo", valor: "4 PM" }, { rotulo: "Duração", valor: "1 cena" }], md: campos.attrs.md })
    const caixa = doc.firstChild!.copy(doc.firstChild!.content.replaceChild(1, trocado))
    const md = escreverMarkdown(doc.copy(doc.content.replaceChild(0, caixa)))
    expect(md).toBe("> [!magia] Lança de Gelo\n> **Custo:** 4 PM\n> **Duração:** 1 cena\n>\n> Uma lança de gelo atinge o alvo.\n")
  })

  it("converte a magia no formato antigo, como o Codex", () => {
    const antigo = "**LANÇA DE GELO**\n3 PM · Feitiço · Projétil\nRequisito: Frio Básico\n\nUma lança de gelo atinge o alvo."
    expect(converterEmFicha(antigo)).toBe(
      "> [!magia] Lança de Gelo\n> **Custo:** 3 PM · **Tipo:** Feitiço · **Alcance:** Projétil\n> **Requisito:** Frio Básico\n>\n> Uma lança de gelo atinge o alvo.")
    expect(converterEmFicha("texto sem nome em negrito")).toBeNull()
    expect(nomeDaFicha("BAFO DE FOGO")).toBe("Bafo de Fogo")
  })
})
