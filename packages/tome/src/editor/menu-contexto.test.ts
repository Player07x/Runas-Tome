import { describe, expect, it } from "vitest"
import { lerEstilos } from "../nucleo/estilos"
import type { EstadoFormatacao } from "./formatacao"
import { itensDoContexto, type ContextoMenu, type ItemContexto } from "./MenuContexto"
import { comandosDoTome, filtrarComandos, type ContextoComandos } from "./ProcurarComando"

const nada = () => {}
const rotulos = (itens: readonly ItemContexto[]) => itens.map(i => i === "-" ? "-" : i.rotulo)
const formato = (extra: Partial<EstadoFormatacao> = {}) =>
  ({ paragrafo: { alinhamento: null }, estiloParagrafo: "normal", quebra: null, ...extra }) as unknown as EstadoFormatacao
const contexto = (extra: Partial<ContextoMenu> = {}): ContextoMenu => ({
  formato: formato(), temSelecao: false, estilos: lerEstilos(null), executar: () => true,
  recortar: nada, copiar: nada, colar: nada, inserirQuebraLinha: nada, ...extra,
})

describe("menu de contexto", () => {
  it("sem seleção, recortar e copiar ficam apagados; colar, não", () => {
    const itens = itensDoContexto(contexto())
    const item = (nome: string) => itens.find(i => i !== "-" && i.rotulo === nome) as Exclude<ItemContexto, "-">
    expect(item("Recortar").desativado).toBe(true)
    expect(item("Copiar").desativado).toBe(true)
    expect(item("Colar").desativado).toBeFalsy()
    expect(itensDoContexto(contexto({ temSelecao: true })).find(i => i !== "-" && i.rotulo === "Copiar")).toMatchObject({ desativado: false })
  })

  it("mostra só o que vale no cursor: a tabela, dentro de uma tabela", () => {
    expect(rotulos(itensDoContexto(contexto()))).not.toContain("Tabela")
    expect(rotulos(itensDoContexto(contexto({ formato: formato({ tabela: {} as EstadoFormatacao["tabela"] }) })))).toContain("Tabela")
    // Sem lugar para quebra (dentro de uma célula, por exemplo), o submenu Quebra sai, e o menu não termina numa linha.
    const semQuebra = itensDoContexto(contexto({ formato: formato({ quebra: undefined }) }))
    expect(rotulos(semQuebra)).not.toContain("Quebra")
    expect(semQuebra.at(-1)).not.toBe("-")
  })

  it("põe as sugestões do corretor no topo, com adicionar ao dicionário", () => {
    const trocadas: string[] = []
    const itens = itensDoContexto(contexto({ ortografia: { palavra: "viajem", sugestoes: ["viagem", "viajam"], trocar: s => trocadas.push(s), adicionar: nada } }))
    expect(rotulos(itens).slice(0, 4)).toEqual(["viagem", "viajam", "Adicionar “viajem” ao dicionário", "-"])
    ;(itens[0] as Exclude<ItemContexto, "-">).fazer!()
    expect(trocadas).toEqual(["viagem"])
    const semSugestao = itensDoContexto(contexto({ ortografia: { palavra: "xpto", sugestoes: [], trocar: nada, adicionar: nada } }))
    expect(semSugestao[0]).toMatchObject({ rotulo: "Sem sugestões", desativado: true })
  })
})

describe("procurar comando", () => {
  const c: ContextoComandos = {
    formato: null, estilos: lerEstilos(null), executar: () => true, abrirBusca: nada, abrirSecao: nada, inserirQuebraLinha: nada,
    zoom: nada, irParaPagina: nada, alternarInspetor: nada, historico: nada,
  }

  it("acha sem acento e sem caixa, pelo nome e pelo caminho", () => {
    const lista = comandosDoTome(c)
    expect(filtrarComandos(lista, "colu").map(x => x.nome)).toEqual(expect.arrayContaining(["Duas colunas", "Quebra de coluna"]))
    expect(filtrarComandos(lista, "PAGINA config").map(x => x.nome)[0]).toBe("Configurar página")
    expect(filtrarComandos(lista, "zzzz")).toEqual([])
  })

  it("só lista salvar e os painéis que o anfitrião oferece", () => {
    expect(comandosDoTome(c).some(x => x.id === "salvar" || x.id === "painel-capitulos")).toBe(false)
    expect(comandosDoTome({ ...c, salvar: nada, alternarCapitulos: nada }).filter(x => x.id === "salvar" || x.id === "painel-capitulos")).toHaveLength(2)
  })

  it("os ids não se repetem", () => {
    const ids = comandosDoTome({ ...c, salvar: nada, alternarCapitulos: nada, configuracoes: nada }).map(x => x.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
