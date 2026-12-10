import { Fragment, Node } from "prosemirror-model"
import { Transform } from "prosemirror-transform"
import { esquema } from "../../packages/tome/src/nucleo/esquema"
import { lerMarkdown } from "../../packages/tome/src/nucleo/markdown/ler"
import { ConversorDocumento, modeloManual, type EstiloDocumento } from "../../packages/tome/src/paginas/documento"
import { medidorCanvas } from "../../packages/tome/src/paginas/medir"
import type { ModeloPagina, Secao } from "../../packages/tome/src/paginas/modelo"
import { Paginador, type Composicao } from "../../packages/tome/src/paginas/paginar"
import { pintar } from "../../packages/tome/src/paginas/pintar"
import { linhasDaPagina } from "../../packages/tome/src/paginas/resultado"
import { carregar } from "./fontes"
import { TEXTO_TESTE } from "./texto-teste"

const status = document.getElementById("resultado")!
const raiz = document.getElementById("livro")!

type SecaoLocal = { titulo?: string; md: string; nivel?: number; colunas?: number; comeca?: Secao["comeca"] }
type DadosLocais = {
  titulo: string;
  secoes: SecaoLocal[];
  modelo?: ModeloPagina;
  estilo?: Omit<EstiloDocumento, "dimensoesImagem">;
  dimensoes?: Record<string, { largura: number; altura: number }>;
}

function resumo(composto: Composicao) {
  return {
    paginas: composto.paginas.length,
    linhas: composto.paginas.reduce((n, p) => n + linhasDaPagina(p).length, 0),
    imagens: composto.paginas.reduce((n, p) => n + p.bandas.reduce((total, b) =>
      total + b.colunas.reduce((s, c) => s + c.imagens.length, 0), 0), 0),
  }
}

function numeros(valores: number[]) {
  const v = [...valores].sort((a, b) => a - b)
  return { mediana: v[Math.floor(v.length / 2)], p95: v[Math.floor(v.length * 0.95)], max: v.at(-1) }
}

function montarLivroSintetico() {
  const unico = lerMarkdown(TEXTO_TESTE).doc
  // Cada bloco tem o próprio nó, como num livro editado no ProseMirror.
  const tamanhos = [...Array(unico.childCount)].map((_, i) => unico.child(i).toJSON())
  const paginasAlvo = 300
  const medidor = medidorCanvas()
  const ensaio = new Paginador(medidor), conversorDeEnsaio = new ConversorDocumento(medidor)
  const amostra = Array.from({ length: 120 }, (_, i) => Node.fromJSON(esquema, tamanhos[i % tamanhos.length]))
  const s = ensaio.compor({ secoes: [conversorDeEnsaio.secao(unico.copy(Fragment.fromArray(amostra)))] })
  const total = Math.ceil(amostra.length * paginasAlvo / Math.max(1, s.paginas.length))
  const blocos = Array.from({ length: Math.ceil(total * 1.2) }, (_, i) => Node.fromJSON(esquema, tamanhos[i % tamanhos.length]))
  let de = 1, ate = blocos.length
  while (de < ate) {
    const meio = (de + ate) >>> 1
    const teste = unico.copy(Fragment.fromArray(blocos.slice(0, meio)))
    const resultado = ensaio.compor({ secoes: [conversorDeEnsaio.secao(teste)] })
    if (resultado.paginas.length >= paginasAlvo) ate = meio
    else de = meio + 1
  }
  return unico.copy(Fragment.fromArray(blocos.slice(0, de)))
}

async function sintetico() {
  const docOriginal = montarLivroSintetico()
  const medidor = medidorCanvas()
  const conversor = new ConversorDocumento(medidor)
  const paginador = new Paginador(medidor)
  const inicio = performance.now()
  const composto = paginador.compor({ secoes: [conversor.secao(docOriginal)] })
  const msAbrir = performance.now() - inicio
  const medidas: Record<string, {
    ms: ReturnType<typeof numeros>; converter: ReturnType<typeof numeros>; compor: ReturnType<typeof numeros>;
    paginasRecompostas: ReturnType<typeof numeros>;
  }> = {}
  const indices = { comeco: 3, meio: Math.floor(docOriginal.childCount / 2), fim: docOriginal.childCount - 4 }
  for (const [nome, indice] of Object.entries(indices)) {
    let doc = docOriginal, anterior = composto
    const tempos: number[] = [], conversoes: number[] = [], composicoes: number[] = [], refeitas: number[] = []
    const pontos: { indice: number; pos: number }[] = []
    doc.forEach((no, deslocamento, i) => {
      if (no.isTextblock) pontos.push({ indice: i, pos: deslocamento + 1 + Math.min(2, no.content.size) })
    })
    let pos = pontos.reduce((a, b) => Math.abs(b.indice - indice) < Math.abs(a.indice - indice) ? b : a).pos
    for (let i = 0; i < 60; i++) {
      const t0 = performance.now()
      doc = new Transform(doc).insert(pos++, esquema.text(i % 7 === 6 ? " " : "a")).doc
      const transformou = performance.now()
      const secao = conversor.secao(doc)
      const formou = performance.now()
      anterior = paginador.recompor({ secoes: [secao] }, anterior)
      const terminou = performance.now()
      tempos.push(terminou - t0)
      conversoes.push(formou - transformou)
      composicoes.push(terminou - formou)
      refeitas.push(anterior.recompostas)
    }
    medidas[nome] = { ms: numeros(tempos), converter: numeros(conversoes), compor: numeros(composicoes), paginasRecompostas: numeros(refeitas) }
  }
  const inicioPintar = performance.now()
  pintar(raiz, composto)
  void raiz.offsetHeight
  return { ...resumo(composto), abrir: msAbrir, pintar: performance.now() - inicioPintar, medidas }
}

async function local() {
  const resposta = await fetch("/dados/valknut.json")
  if (!resposta.ok) throw new Error("O arquivo local provas/dados/valknut.json está indisponível.")
  const dados: DadosLocais = await resposta.json()
  const medidor = medidorCanvas()
  const conversor = new ConversorDocumento(medidor, {
    ...dados.estilo, dimensoesImagem: src => dados.dimensoes?.[src],
  })
  const paginador = new Paginador(medidor)
  const modelo = dados.modelo ?? modeloManual
  const secoes = dados.secoes.map((s, i) => {
    let doc = lerMarkdown(s.md).doc
    if (s.titulo && s.nivel) {
      const titulo = esquema.nodes.titulo.create({ nivel: s.nivel }, esquema.text(s.titulo))
      doc = doc.copy(Fragment.from(titulo).append(doc.content))
    }
    return conversor.secao(doc, {
      chave: s, titulo: s.titulo, modelo: { ...modelo, colunas: s.colunas ?? modelo.colunas },
      comeca: s.comeca ?? (i ? "pagina" : "continua"),
    })
  })
  const inicio = performance.now()
  const composto = paginador.compor({ titulo: dados.titulo, secoes })
  pintar(raiz, composto)
  return { ...resumo(composto), abrir: performance.now() - inicio }
}

async function main() {
  await carregar()
  const resultado = new URLSearchParams(location.search).has("local") ? await local() : await sintetico()
  status.textContent = `${resultado.paginas} páginas e ${resultado.linhas} linhas. Abertura em ${Math.round(resultado.abrir)} ms.`
  Object.assign(window, { resultadoPaginas: resultado })
}

void main().catch((erro: unknown) => {
  status.textContent = erro instanceof Error ? erro.message : "Falha ao compor o documento."
  status.dataset.erro = "1"
})
