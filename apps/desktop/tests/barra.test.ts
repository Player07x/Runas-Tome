import { describe, expect, it } from "vitest"
import { lerOrdem } from "../src/compartilhado/janela"
import { alvoDoSeletor, imagensDoTema } from "../src/main/tema-gtk"

describe("ordem dos botões da janela", () => {
  it("segue o button-layout do GNOME, com os botões de cada lado", () => {
    expect(lerOrdem("'appmenu:minimize,maximize,close'")).toEqual({ inicio: [], fim: ["minimizar", "maximizar", "fechar"] })
    expect(lerOrdem("close,minimize,maximize:")).toEqual({ inicio: ["fechar", "minimizar", "maximizar"], fim: [] })
    expect(lerOrdem("close:maximize")).toEqual({ inicio: ["fechar"], fim: ["maximizar"] })
  })

  it("mostra só o fechar quando o sistema só tem o fechar (o padrão do GNOME)", () => {
    expect(lerOrdem("appmenu:close")).toEqual({ inicio: [], fim: ["fechar"] })
  })

  it("ignora nomes que o app não tem e repetidos, e usa o padrão sem resposta", () => {
    expect(lerOrdem("icon,menu:spacer,close,close")).toEqual({ inicio: [], fim: ["fechar"] })
    expect(lerOrdem(null).fim).toEqual(["minimizar", "maximizar", "fechar"])
    expect(lerOrdem("sem dois pontos").fim).toEqual(["minimizar", "maximizar", "fechar"])
  })
})

describe("imagens dos botões no tema GTK", () => {
  it("reconhece o botão e o estado pelo seletor", () => {
    expect(alvoDoSeletor(".titlebar .titlebutton.close")).toEqual({ botao: "fechar", estado: "normal" })
    expect(alvoDoSeletor("headerbar button.titlebutton.minimize:hover")).toEqual({ botao: "minimizar", estado: "passando" })
    expect(alvoDoSeletor(".titlebar .titlebutton.maximize:checked")).toEqual({ botao: "maximizar", estado: "pressionado" })
    expect(alvoDoSeletor(".titlebar:backdrop .titlebutton.close")).toEqual({ botao: "fechar", estado: "desfocado" })
    expect(alvoDoSeletor(".selection-mode.titlebar .titlebutton.close")).toBeNull()
    expect(alvoDoSeletor(".maximized .titlebar .titlebutton.maximize")).toBeNull()
    expect(alvoDoSeletor(".titlebar .titlebutton.close-extra")).toBeNull()
    expect(alvoDoSeletor("button.close")).toBeNull()
  })

  it("acha as imagens seguindo os @import, com a última regra valendo", async () => {
    const arquivos: Record<string, string> = {
      "/t/gtk-3.0/gtk.css": `@import url("botoes.css");\n/* .titlebar .titlebutton.close { background-image: url("comentario.svg") } */\n@define-color fundo #000;\n.titlebar .titlebutton.minimize:hover { background-image: url("../img/min-mouse.png"); }`,
      "/t/gtk-3.0/botoes.css": `.titlebar .titlebutton.close, headerbar .titlebutton.close { color: transparent; background-image: -gtk-scaled(url("../img/fechar.svg"), url("../img/fechar@2.svg")); }
        .titlebar .titlebutton.close:backdrop { background-image: url("../img/fechar-sem-foco.svg"); }
        .titlebar .titlebutton.minimize { background-image: url("../img/min.svg"); }
        .titlebar .titlebutton.maximize { background-image: url("../img/max.svg"); }
        .titlebar .titlebutton.maximize { background-image: none; }
        .titlebar .titlebutton.minimize:hover { background-image: url("../img/min-antes.svg"); }`,
    }
    const achadas = await imagensDoTema("/t/gtk-3.0/gtk.css", async c => arquivos[c] ?? null, "/t")
    expect(achadas.fechar).toEqual({ normal: "/t/img/fechar.svg", desfocado: "/t/img/fechar-sem-foco.svg" })
    expect(achadas.minimizar).toEqual({ normal: "/t/img/min.svg", passando: "/t/img/min-mouse.png" })
    expect(achadas.maximizar).toEqual({})
  })

  it("não lê nada fora da pasta do tema", async () => {
    const arquivos: Record<string, string> = {
      "/t/gtk-3.0/gtk.css": `@import url("../../segredo.css"); .titlebar .titlebutton.close { background-image: url("../../../etc/x.svg"); }`,
      "/segredo.css": `.titlebar .titlebutton.minimize { background-image: url("t/min.svg"); }`,
    }
    const lidos: string[] = []
    const achadas = await imagensDoTema("/t/gtk-3.0/gtk.css", async c => { lidos.push(c); return arquivos[c] ?? null }, "/t")
    expect(lidos).toEqual(["/t/gtk-3.0/gtk.css"])
    expect(achadas).toEqual({ minimizar: {}, maximizar: {}, fechar: {} })
  })
})
