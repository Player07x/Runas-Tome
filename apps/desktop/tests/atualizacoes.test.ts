import { createHash } from "node:crypto"
import { mkdtemp, readFile, readdir } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { compararVersoes, consultaVencida, escolherVersao, lerReleases, somaDoArquivo } from "../src/compartilhado/atualizacoes"
import { alvoDeste, Atualizador, baixar, PREFIXO_DOWNLOAD, procurar } from "../src/main/atualizacoes"

const BAIXAR = PREFIXO_DOWNLOAD + "v0.6.1/"
const release = (tag: string, prerelease = true, nomes = ["Runas-Tome-Setup-X.exe", "Runas-Tome-X-linux-amd64.deb", "Runas-Tome-X-linux-x86_64.AppImage"]) => ({
  tag_name: tag, prerelease, draft: false, html_url: "https://github.com/Player07x/Runas-Tome/releases/tag/" + tag,
  assets: nomes.flatMap(n => {
    const nome = n.replace("X", tag.slice(1))
    return [{ name: nome, size: 10, browser_download_url: BAIXAR + nome }, { name: nome + ".sha256", size: 1, browser_download_url: BAIXAR + nome + ".sha256" }]
  }),
})

describe("versões e Releases", () => {
  it("compara pelo SemVer", () => {
    expect(compararVersoes("0.6.0", "0.5.0")).toBeGreaterThan(0)
    expect(compararVersoes("0.6.0-beta.1", "0.6.0")).toBeLessThan(0)
    expect(compararVersoes("0.10.0", "0.9.9")).toBeGreaterThan(0)
  })

  it("na 0.x aceita as Releases marcadas como pré-lançamento; da 1.0 em diante, não", () => {
    const lista = lerReleases([release("v0.6.1"), release("v0.6.0"), { tag_name: "rascunho", draft: true }])
    const achada = escolherVersao("0.6.0", lista, "deb")
    expect(achada.nova?.versao).toBe("0.6.1")
    expect(achada.instalador?.nome).toBe("Runas-Tome-0.6.1-linux-amd64.deb")
    expect(achada.soma?.nome).toBe("Runas-Tome-0.6.1-linux-amd64.deb.sha256")
    expect(escolherVersao("1.0.0", lerReleases([release("v1.1.0-beta.1")]), "deb").nova).toBeNull()
    expect(escolherVersao("1.0.0", lerReleases([release("v1.1.0", false)]), "windows").instalador?.nome).toBe("Runas-Tome-Setup-1.1.0.exe")
  })

  it("não oferece a mesma versão nem uma mais velha", () => {
    expect(escolherVersao("0.6.1", lerReleases([release("v0.6.1"), release("v0.6.0")]), "appimage").nova).toBeNull()
  })

  it("lê a soma do .sha256 só se ela for do arquivo certo", () => {
    const h = "a".repeat(64)
    expect(somaDoArquivo(`${h}  app.deb\n`, "app.deb")).toBe(h)
    expect(somaDoArquivo(`${h} *app.exe`, "app.exe")).toBe(h)
    expect(somaDoArquivo(`${h}  outro.deb`, "app.deb")).toBeNull()
  })

  it("consulta sozinho uma vez por dia", () => {
    const hoje = new Date(2026, 11, 12, 9).getTime()
    expect(consultaVencida(null, hoje)).toBe(true)
    expect(consultaVencida(new Date(2026, 11, 12, 8).getTime(), hoje)).toBe(false)
    expect(consultaVencida(new Date(2026, 11, 11, 23).getTime(), hoje)).toBe(true)
  })

  it("só se atualiza o app instalado", () => {
    expect(alvoDeste(false, "linux", {})).toBeNull()
    expect(alvoDeste(true, "linux", { APPIMAGE: "/x.AppImage" })).toBe("appimage")
    expect(alvoDeste(true, "linux", {})).toBe("deb")
    expect(alvoDeste(true, "win32", {})).toBe("windows")
    expect(alvoDeste(true, "darwin", {})).toBeNull()
  })
})

function servidor(arquivos: Record<string, string | Uint8Array<ArrayBuffer>>, status = 200): typeof fetch {
  return (async (entrada: string | URL | Request) => {
    const url = String(entrada)
    if (url.startsWith("https://api.github.com/")) return new Response(JSON.stringify([release("v0.6.1")]), { status })
    const nome = url.slice(BAIXAR.length)
    return nome in arquivos ? new Response(arquivos[nome]) : new Response("", { status: 404 })
  }) as typeof fetch
}

describe("download conferido", () => {
  const conteudo = new TextEncoder().encode("instalador de teste")
  const soma = createHash("sha256").update(conteudo).digest("hex")
  const nome = "Runas-Tome-0.6.1-linux-amd64.deb"

  it("baixa, confere a soma e guarda o arquivo", async () => {
    const buscar = servidor({ [nome]: conteudo, [nome + ".sha256"]: `${soma}  ${nome}\n` })
    const achada = await procurar("0.6.0", "deb", buscar)
    const pasta = await mkdtemp(join(tmpdir(), "tome-atualizacao-"))
    const andamento: number[] = []
    const arquivo = await baixar(achada, pasta, r => andamento.push(r), buscar)
    expect(new Uint8Array(await readFile(arquivo))).toEqual(conteudo)
    expect(andamento.at(-1)).toBe(conteudo.byteLength)
  })

  it("recusa e apaga o arquivo quando a soma não bate", async () => {
    const buscar = servidor({ [nome]: conteudo, [nome + ".sha256"]: `${"0".repeat(64)}  ${nome}\n` })
    const pasta = await mkdtemp(join(tmpdir(), "tome-atualizacao-"))
    await expect(baixar(await procurar("0.6.0", "deb", buscar), pasta, () => {}, buscar)).rejects.toThrow(/não confere/)
    expect(await readdir(pasta)).toEqual([])
  })

  it("explica o limite de consultas do GitHub", async () => {
    await expect(procurar("0.6.0", "deb", servidor({}, 403))).rejects.toThrow(/limitou/)
  })
})

describe("Atualizador", () => {
  it("guarda a consulta, avisa as janelas e não instala com livro sem salvar", async () => {
    const perfil = await mkdtemp(join(tmpdir(), "tome-perfil-"))
    const avisos: string[] = []
    const a = new Atualizador({
      versao: "0.6.0", alvo: "deb", perfil, downloads: perfil, buscar: servidor({}),
      avisar: e => avisos.push(e.fase), livrosSujos: () => true, sair: () => {}, reiniciar: () => {}, agora: () => 1000,
    })
    await a.iniciar(() => {})
    const estado = await a.procurar()
    expect(estado.disponivel?.versao).toBe("0.6.1")
    expect(avisos).toEqual(["procurando", "parado"])
    expect(JSON.parse(await readFile(join(perfil, "atualizacao.json"), "utf8"))).toEqual({ automatica: true, consultado: 1000 })
    await expect(a.instalar()).rejects.toThrow(/Salve os livros/)
    await a.definirAutomatica(false)
    const depois = new Atualizador({ versao: "0.6.0", alvo: "deb", perfil, downloads: perfil, avisar: () => {}, livrosSujos: () => false, sair: () => {}, reiniciar: () => {} })
    let agendou = false
    await depois.iniciar(() => { agendou = true })
    expect(depois.atual().automatica).toBe(false)
    expect(agendou).toBe(false)
  })
})
