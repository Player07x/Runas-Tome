import { Fragment, Node } from "prosemirror-model"
import { esquema } from "../../packages/tome/src/nucleo/esquema"
import { lerMarkdown } from "../../packages/tome/src/nucleo/markdown/ler"
import { ConversorDocumento, modeloManual } from "../../packages/tome/src/paginas/documento"
import { medidorCanvas } from "../../packages/tome/src/paginas/medir"
import type { ModeloPagina } from "../../packages/tome/src/paginas/modelo"
import { Paginador, type Composicao } from "../../packages/tome/src/paginas/paginar"
import { TEXTO_TESTE } from "./texto-teste"

export function montarLivroSintetico(modelo: ModeloPagina = modeloManual) {
  const unico = lerMarkdown(TEXTO_TESTE).doc
  // Cada bloco tem o próprio nó, como num livro editado no ProseMirror.
  const tamanhos = [...Array(unico.childCount)].map((_, i) => unico.child(i).toJSON())
  const paginasAlvo = 300
  const medidor = medidorCanvas()
  const ensaio = new Paginador(medidor), conversorDeEnsaio = new ConversorDocumento(medidor)
  const amostra = Array.from({ length: 120 }, (_, i) => Node.fromJSON(esquema, tamanhos[i % tamanhos.length]))
  const s = ensaio.compor({ secoes: [conversorDeEnsaio.secao(unico.copy(Fragment.fromArray(amostra)), { modelo })] })
  const total = Math.ceil(amostra.length * paginasAlvo / Math.max(1, s.paginas.length))
  const blocos = Array.from({ length: Math.ceil(total * 1.2) }, (_, i) => Node.fromJSON(esquema, tamanhos[i % tamanhos.length]))
  let de = 1, ate = blocos.length
  let anterior: Composicao | undefined
  while (de < ate) {
    const meio = (de + ate) >>> 1
    const teste = unico.copy(Fragment.fromArray(blocos.slice(0, meio)))
    const livro = { secoes: [conversorDeEnsaio.secao(teste, { modelo })] }
    // Reaproveita o prefixo durante a procura pelo tamanho do livro sintético.
    anterior = anterior ? ensaio.recompor(livro, anterior) : ensaio.compor(livro)
    if (anterior.paginas.length >= paginasAlvo) ate = meio
    else de = meio + 1
  }
  return unico.copy(Fragment.fromArray(blocos.slice(0, de)))
}
