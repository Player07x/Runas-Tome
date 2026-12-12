import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import app from "../package.json"
import pacote from "../../../packages/tome/package.json"
import { pedidoPermitido } from "../src/main/rede"
import { iconeSvg } from "../src/compartilhado/logo"

describe("configuração do app", () => {
  it("tem a mesma versão do pacote do Tome", () => {
    expect(app.version).toBe(pacote.version)
  })

  it("o instalador associa o .tom ao app no Linux e no Windows", () => {
    const associacao = app.build.fileAssociations[0]
    expect(associacao).toMatchObject({ ext: "tom", mimeType: "application/vnd.runas.tome" })
    expect(app.build.win.target[0].target).toBe("nsis")
    expect(app.build.linux.target.map(t => t.target)).toEqual(["deb", "AppImage"])
  })

  it("leva o dicionário pt-BR sem rede, o mesmo do Codex", () => {
    const bytes = readFileSync(join(__dirname, "../resources/dicionarios/pt-BR-3-0.bdic"))
    expect(createHash("sha256").update(bytes).digest("hex")).toBe("6b2850f5a54994a5204a9a88d4b586e9d4e028a0360b67352b04cffdb2a3e0ea")
  })

  it("bloqueia toda a rede, menos o servidor do Vite em desenvolvimento", () => {
    expect(pedidoPermitido("https://fonts.googleapis.com/css", undefined)).toBe(false)
    expect(pedidoPermitido("ws://localhost:5173/", undefined)).toBe(false)
    expect(pedidoPermitido("ws://localhost:5173/", "http://localhost:5173")).toBe(true)
    expect(pedidoPermitido("http://localhost:9999/", "http://localhost:5173")).toBe(false)
    expect(pedidoPermitido("file:///app/index.html", undefined)).toBe(true)
    expect(pedidoPermitido("devtools://devtools", undefined)).toBe(true)
  })

  it("o ícone do sistema é o desenho da logo (build/icon.svg gerado de src/compartilhado/logo.ts)", () => {
    expect(readFileSync(join(__dirname, "../build/icon.svg"), "utf8")).toBe(iconeSvg())
  })
})
