import { describe, expect, it } from "vitest"
import { Fragment, type Mark, type Node } from "prosemirror-model"
import { sorteio, type Sorteio } from "../apoio-testes"
import { esquema } from "../esquema"
import { escreverMarkdown, projetar } from "./escrever"
import { lerMarkdown } from "./ler"
import { blocosDeTexto, textoDoBloco } from "../texto"

/** Um capítulo de teste com o Markdown que os livros do Codex usam (texto escrito para o teste). */
export const EXEMPLO = `---
titulo: A Torre de Vidro
tags: [teste, exemplo]
---
# A Torre de Vidro

Era uma *torre* de **vidro**, com _janelas_ e __portas__ de ~~ferro~~ ==ouro==.
A segunda linha do mesmo parágrafo tem \`código\` e um [link](https://exemplo.org "título").

Subtítulo em setext
-------------------

- item um
- item dois
  - item aninhado
- [ ] tarefa aberta
- [x] tarefa feita

1) primeiro
2) segundo

3. outro começo

* frouxa

* com linha em branco

\`\`\`js
const x = 1 // nada de *ênfase* aqui
\`\`\`

    código recuado

| Nome | Custo | Efeito |
|:-----|:-----:|-------:|
| Chama | 3 PM | Fogo \\| calor |
| Gelo | | |

> [!magia]- Chama de Teste
> **Custo:** 3 PM
>
> Uma lâmina de fogo.

> Citação simples
> em duas linhas.

> [!nota]
> Caixa sem título.

Nota no fim[^1] e no texto^[uma nota curta]. Comentário %%escondido%% e fórmula $x^2$ e $$y$$.

[^1]: A nota de rodapé.
    Com uma segunda linha.

$$
E = mc^2
$$

%%
comentário de várias linhas
%%

Link do cofre [[Runas]] e [[Runas#Fogo|a runa do fogo]], inclusão ![[Ficha]] e imagem ![[mapa.png|direita|300]].
Imagem em Markdown ![um mapa|200x100](imagens/mapa.png) e <kbd>Ctrl</kbd> fica.
Quebra com dois espaços
e com barra\\
e com br<br>fim. Entidades: &amp; &copy; &#169;. Escape: \\*não é ênfase\\*.

<details><summary>Mais</summary>

Texto dentro.

</details>

Parágrafo com âncora. ^ancora-1

***

[ref]: https://exemplo.org
Fim sem quebra de linha no final`

/**
 * Documentos sorteados por teste. A escrita do zero também passou em 30.000 por teste com os pares de sementes
 * 1007/1011, 37/31, 43/41, 59/53 e 67/61 (10/12/2026); para repetir, troque aqui e as sementes abaixo.
 */
const CASOS = 2000

/** Pedaços de texto que o Markdown leria como marcação, para a escrita do zero ter de escapar. */
const PEDACOS = [
  "palavra", "outra", " ", " ", "  ", "*", "**", "_", "__", "snake_case", "`", "``", "[", "]", "[x]", "(", ")", "<", "<b>", "</i>",
  "&", "&amp;", "&#169;", "#", "# ", "-", "- ", "+ ", "1.", "2) ", ">", "> ", "=", "==", "~", "~~", "%", "%%", "$", "$x$", "\\",
  "\\*", "!", "![", "^", "^[", "[^1]", "|", "---", "***", "é", "ção", "http://x.org", "www.x.org", "a@b.com", " ", "\t",
]

function textoSorteado(rng: Sorteio): string {
  let t = ""
  for (let k = 1 + rng.int(8); k > 0; k--) t += rng.um(PEDACOS)
  return t
}

const M = esquema.marks
const MARCAS: (() => Mark)[] = [
  () => M.negrito.create(), () => M.italico.create(), () => M.tachado.create(), () => M.destaque.create(), () => M.codigo.create(),
  () => M.link.create({ href: "https://exemplo.org/a_b(c)" }), () => M.link_cofre.create({ alvo: "Runas" }),
]

/**
 * Um bloco de texto sorteado. `livre`: pode ter o que o Markdown não representa como está (espaço na ponta de um
 * trecho marcado, quebra de linha nas pontas ou duas seguidas); o texto tem de voltar igual, mas a forma muda.
 */
function linhaSorteada(rng: Sorteio, livre: boolean, tipo = esquema.nodes.paragrafo, attrs: Record<string, unknown> = {}, celula = false): Node {
  let filhos: Node[] = []
  const umaLinha = celula || tipo !== esquema.nodes.paragrafo
  for (let k = 1 + rng.int(5); k > 0; k--) {
    const r = rng.r()
    // no título e na célula a quebra só pode ser <br>
    if (r < 0.08) filhos.push(umaLinha ? esquema.nodes.quebra.create({ suave: false, forma: "<br>" }) : rng.r() < 0.5 ? esquema.nodes.quebra.create({ suave: true, forma: "" }) : esquema.nodes.quebra.create({ suave: false, forma: "\\" }))
    else if (r < 0.14) filhos.push(rng.um([
      esquema.nodes.imagem.create({ src: "a b.png", alt: "mapa", wiki: rng.r() < 0.5 }),
      esquema.nodes.matematica.create({ tex: "x^2" }),
      esquema.nodes.nota_ref.create({ rotulo: "n1" }),
      esquema.nodes.comentario.create({ texto: "oculto" }),
      esquema.nodes.inclusao.create({ alvo: "Ficha" }),
    ]))
    else {
      let t = textoSorteado(rng)
      const marcas = rng.r() < 0.5 ? [rng.um(MARCAS)()] : []
      // limite do Obsidian: o texto de [[alvo|texto]] não pode ter colchetes nas pontas nem `[[`/`]]`
      if (marcas.some(m => m.type.name === "link_cofre")) t = t.replace(/[[\]]/g, "") || "x"
      // limite conhecido (escrever.ts): na célula, `\` antes de `|` em código ou link do cofre não tem escrita
      if (celula && marcas.some(m => m.type.name === "codigo" || m.type.name === "link_cofre")) t = t.replace(/\\/g, "/")
      if (!livre && marcas.length) t = t.trim() || "x"
      filhos.push(esquema.text(t, marcas))
    }
  }
  if (!livre) {
    // sem quebra nas pontas nem duas seguidas
    filhos = filhos.filter((f, i) => f.type.name !== "quebra" || (i > 0 && filhos[i - 1].type.name !== "quebra"))
    while (filhos[filhos.length - 1]?.type.name === "quebra") filhos.pop()
    // o parágrafo vazio o Markdown não guarda
    if (!filhos.length) filhos.push(esquema.text("x"))
    // espaço no começo e no fim do bloco o Markdown guarda como &#32;, mas a marca vizinha não pode ter
  }
  return tipo.create(attrs, Fragment.fromArray(filhos))
}

/** O documento lido do Markdown é o mesmo que foi escrito (sem o que é do auxiliar). */
const igualAoEscrito = (doc: Node, lido: Node) => semMarcador(projetar(lido)).eq(semMarcador(projetar(doc)))

/** O marcador da lista é só a forma: duas listas seguidas precisam de marcadores diferentes e o Tome troca o segundo. */
function semMarcador(no: Node): Node {
  if (no.isText) return no
  const filhos: Node[] = []
  no.forEach(f => filhos.push(semMarcador(f)))
  const attrs = no.type.name === "lista" ? { ...no.attrs, marcador: "-" } : no.type.name === "lista_numerada" ? { ...no.attrs, separador: "." } : no.attrs
  return no.type.create(attrs, filhos, no.marks)
}

/** O texto de cada bloco de texto (sem os blocos vazios, que o Markdown não guarda). */
const textos = (doc: Node) => blocosDeTexto(doc).map(textoDoBloco).filter((t, i, ts) => t !== "" || ts.length === 1)

describe("ler e escrever o Markdown", () => {
  it("abrir e salvar sem mexer devolve o arquivo igual, byte a byte", () => {
    const { doc, fonte } = lerMarkdown(EXEMPLO)
    expect(escreverMarkdown(doc, fonte)).toBe(EXEMPLO)
  })

  it("guarda o BOM, o CRLF e a falta de quebra de linha no fim", () => {
    for (const md of ["﻿# T\r\n\r\nTexto.\r\n", "Só uma linha", "\n\n# T\n\n\n\nTexto\n\n\n", "", "---\na: 1\n---\n"]) {
      const { doc, fonte } = lerMarkdown(md)
      expect(escreverMarkdown(doc, fonte)).toBe(md)
    }
  })

  it("lê a estrutura do exemplo", () => {
    const { doc } = lerMarkdown(EXEMPLO)
    const tipos: string[] = []
    doc.forEach(n => tipos.push(n.type.name))
    expect(tipos).toEqual([
      "titulo", "paragrafo", "titulo", "lista", "lista_numerada", "lista_numerada", "lista", "bloco_codigo", "bloco_codigo",
      "tabela", "caixa", "citacao", "caixa", "paragrafo", "nota", "matematica_bloco", "bruto", "paragrafo", "bruto",
      "paragrafo", "bruto", "paragrafo", "regua", "bruto", "paragrafo",
    ])
    const caixa = doc.child(10)
    expect(caixa.attrs).toEqual({ tipo: "magia", dobra: "-", quadro: null })
    expect(caixa.firstChild!.textContent).toBe("Chama de Teste")
    expect(doc.child(12).firstChild!.childCount).toBe(0)
    expect(doc.child(3).child(2).attrs.tarefa).toBe(false)
    expect(doc.child(3).child(3).attrs.tarefa).toBe(true)
    expect(doc.child(4).attrs).toEqual({ apertada: true, inicio: 1, separador: ")", separadorVisual: null })
    expect(doc.child(6).attrs.apertada).toBe(false)
    expect(doc.child(9).attrs.alinhamentos).toEqual(["esquerda", "centro", "direita"])
    expect(doc.child(9).child(1).child(2).textContent).toBe("Fogo | calor")
    expect(doc.child(21).attrs.ancora).toBe("ancora-1")
    expect(doc.child(21).textContent).toBe("Parágrafo com âncora.")
    const imagens: Node[] = []
    doc.descendants(n => { if (n.type.name === "imagem") imagens.push(n); return true })
    expect(imagens.map(i => [i.attrs.src, i.attrs.alt, i.attrs.posicao, i.attrs.largura, i.attrs.altura, i.attrs.wiki])).toEqual([
      ["mapa.png", "", "direita", 300, null, true],
      ["imagens/mapa.png", "um mapa", null, 200, 100, false],
    ])
  })

  it("converte o HTML do Codex em formatação e marca o bloco para migrar", () => {
    const md = [
      '<div class="quebra-pagina"></div>',
      "",
      'Um <u>sublinhado</u>, x<sup>n</sup>, H<sub>2</sub>O e <span style="color: #a33; font-size: 1.2em">cor</span>.',
      "",
      '<p align="center">Centralizado com *ênfase*.</p>',
      "",
      '<span class="capitular">E</span>ra uma vez.',
      "",
      "Sem HTML.",
      "",
    ].join("\n")
    const { doc, fonte } = lerMarkdown(md)
    expect(doc.childCount).toBe(4)
    const p = doc.child(0)
    expect(p.attrs.quebraAntes).toBe("pagina")
    const marcas = (texto: string) => {
      let achou: string[] | null = null
      p.forEach(f => { if (f.text === texto) achou = f.marks.map(m => m.type.name) })
      return achou
    }
    expect(marcas("sublinhado")).toEqual(["sublinhado"])
    expect(marcas("n")).toEqual(["sobrescrito"])
    expect(marcas("2")).toEqual(["subscrito"])
    expect(marcas("cor")).toEqual(["estilo_texto"])
    expect(doc.child(1).attrs.alinhamento).toBe("centro")
    expect(doc.child(2).attrs.capitular).toBe(true)
    expect(doc.child(2).textContent).toBe("Era uma vez.")
    expect(fonte.blocos.map(b => b.convertido)).toEqual([true, true, true, true, false])
    // ao salvar, o HTML sai e o resto fica igual
    expect(escreverMarkdown(doc, fonte)).toBe("Um sublinhado, xn, H2O e cor.\n\nCentralizado com *ênfase*.\n\nEra uma vez.\n\nSem HTML.\n")
  })

  it("mudar um bloco não mexe nos outros", () => {
    const { doc, fonte } = lerMarkdown(EXEMPLO)
    const novo = doc.replace(doc.child(0).nodeSize + 1, doc.child(0).nodeSize + doc.child(1).nodeSize - 1,
      new (doc.slice(0).constructor as typeof import("prosemirror-model").Slice)(Fragment.from(esquema.text("Texto novo.")), 0, 0))
    const md = escreverMarkdown(novo, fonte)
    const linhas = EXEMPLO.split("\n")
    const esperado = [...linhas.slice(0, 6), "Texto novo.", ...linhas.slice(8)].join("\n")
    expect(md).toBe(esperado)
  })

  it("duas listas iguais seguidas não viram uma", () => {
    const n = esquema.nodes
    const lista = () => n.lista.create({ marcador: "-" }, [n.item.create(null, [n.paragrafo.create(null, esquema.text("a"))])])
    const doc = n.doc.create(null, [lista(), lista()])
    const md = escreverMarkdown(doc)
    expect(md).toBe("- a\n\n* a\n")
    expect(lerMarkdown(md).doc.childCount).toBe(2)
  })

  for (const livre of [false, true]) {
    it(livre
      ? "escreve do zero o que o Markdown não representa como está sem perder texto (2.000 documentos sorteados)"
      : "escreve do zero qualquer documento e lê de volta igual (2.000 documentos sorteados)", () => {
      const rng = sorteio(livre ? 11 : 7)
      const n = esquema.nodes
      const linha = (tipo = n.paragrafo, attrs: Record<string, unknown> = {}) => linhaSorteada(rng, livre, tipo, attrs)
      const celula = () => linhaSorteada(rng, livre, n.paragrafo, {}, true)
      for (let caso = 0; caso < CASOS; caso++) {
        const blocos: Node[] = []
        for (let k = 1 + rng.int(4); k > 0; k--) {
          const r = rng.r()
          if (r < 0.4) blocos.push(linha())
          else if (r < 0.5) blocos.push(linha(n.titulo, { nivel: 1 + rng.int(6) }))
          else if (r < 0.6) blocos.push(n.citacao.create(null, [linha()]))
          else if (r < 0.7) blocos.push(n.caixa.create({ tipo: "magia" }, [linha(n.caixa_titulo), linha()]))
          else if (r < 0.8) blocos.push(rng.um([n.lista, n.lista_numerada]).create(null, [n.item.create(null, [linha()]), n.item.create({ tarefa: rng.r() < 0.5 ? null : true }, [linha()])]))
          else if (r < 0.87) blocos.push(n.tabela.create({ alinhamentos: [null, "centro"] }, [
            n.linha.create(null, [n.cabecalho.create(null, celula()), n.cabecalho.create(null, celula())]),
            n.linha.create(null, [n.celula.create(null, celula()), n.celula.create(null, celula())]),
          ]))
          else if (r < 0.92) blocos.push(n.bloco_codigo.create({ linguagem: "js" }, esquema.text("a\n```\nb" + textoSorteado(rng))))
          else if (r < 0.96) blocos.push(n.nota.create({ rotulo: "n1" }, [linha(), linha()]))
          else blocos.push(n.regua.create())
        }
        const doc = n.doc.create(null, blocos)
        const md = escreverMarkdown(doc)
        const lido = lerMarkdown(md).doc
        if (livre) {
          // o texto de cada bloco volta igual; salvar de novo sem mexer dá o mesmo Markdown; e o Markdown escrito do
          // zero a partir do lido já não muda mais
          expect({ md, textos: textos(lido) }).toEqual({ md, textos: textos(doc) })
          expect(escreverMarkdown(lido, lerMarkdown(md).fonte)).toBe(md)
          const md2 = escreverMarkdown(lido)
          expect(escreverMarkdown(lerMarkdown(md2).doc), md2).toBe(md2)
        } else if (!igualAoEscrito(doc, lido)) {
          expect({ md, doc: doc.toJSON() }).toEqual({ md: escreverMarkdown(lido), doc: lido.toJSON() })
        }
      }
    }, 60_000)
  }
})
