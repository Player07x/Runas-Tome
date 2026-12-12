import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import pacote from "../package.json"
import { TomeApp, VERSAO } from "./index"

describe("pacote do Tome", () => {
  it("diz a mesma versão que o package.json", () => {
    expect(VERSAO).toBe(pacote.version)
  })

  it("mostra a versão e quem abriu o Tome", () => {
    const html = renderToStaticMarkup(<TomeApp anfitriao="codex" />)
    expect(html).toContain(VERSAO)
    expect(html).toContain("Editor do Tome no Runas-Codex")
    expect(renderToStaticMarkup(<TomeApp anfitriao="sozinho" />)).toContain("Editor do Tome no app Runas-Tome")
  })

  it("não traz título de tela próprio: o título é de quem abre o Tome", () => {
    expect(renderToStaticMarkup(<TomeApp anfitriao="codex" />)).not.toContain("<h1")
  })
})
