import { useState, type FormEvent, type MouseEvent } from "react"
import type { Command } from "prosemirror-state"
import type { EstadoFormatacao } from "./formatacao"
import {
  alinharColuna, apagarColuna, apagarLinha, apagarTabela, dividirCelula, inserirColunaDireita, inserirColunaEsquerda,
  inserirLinhaAbaixo, inserirLinhaAcima, inserirTabela, LIMITE_TABELA, mesclarCelulas, type AlinhamentoColuna,
} from "./tabelas"

type Props = { formato: EstadoFormatacao | null; executar: (comando: Command, focar?: boolean) => void }
// O botão não tira o foco do editor: a seleção de células continua de pé para o comando.
const manterSelecao = (e: MouseEvent) => { if (e.button === 0) e.preventDefault() }

export function InserirTabela({ formato, executar }: Props) {
  const [linhas, setLinhas] = useState("3")
  const [colunas, setColunas] = useState("3")
  function inserir(e: FormEvent) {
    e.preventDefault()
    executar(inserirTabela(Number(linhas), Number(colunas)), true)
  }
  return <form className="tome-acoes tome-campos" onSubmit={inserir} aria-label="Inserir tabela">
    <label>Linhas (com o cabeçalho)<input type="number" min={2} max={LIMITE_TABELA} required value={linhas}
      onChange={e => setLinhas(e.currentTarget.value)} /></label>
    <label>Colunas<input type="number" min={1} max={LIMITE_TABELA} required value={colunas}
      onChange={e => setColunas(e.currentTarget.value)} /></label>
    {/* Uma tabela não entra dentro de outra: o Markdown não tem tabela aninhada. */}
    <button type="submit" disabled={!!formato?.tabela}>Inserir tabela</button>
  </form>
}

const ALINHAMENTOS: { valor: AlinhamentoColuna; rotulo: string }[] = [
  { valor: null, rotulo: "Padrão" }, { valor: "esquerda", rotulo: "À esquerda" },
  { valor: "centro", rotulo: "Centralizar" }, { valor: "direita", rotulo: "À direita" },
]

export function FerramentasTabela({ formato, executar }: Props) {
  const tabela = formato?.tabela
  if (!tabela) return null
  const botao = (rotulo: string, comando: Command, desativado = false) =>
    <button type="button" onMouseDown={manterSelecao} disabled={desativado} onClick={() => executar(comando, true)}>{rotulo}</button>
  return <div className="tome-grupos-faixa">
    <fieldset className="tome-acoes">
      <legend>Linhas e colunas</legend>
      {botao("Inserir linha acima", inserirLinhaAcima)}
      {botao("Inserir linha abaixo", inserirLinhaAbaixo)}
      {botao("Inserir coluna à esquerda", inserirColunaEsquerda)}
      {botao("Inserir coluna à direita", inserirColunaDireita)}
      {botao("Excluir linha", apagarLinha)}
      {botao("Excluir coluna", apagarColuna)}
      {botao("Excluir tabela", apagarTabela)}
    </fieldset>
    <fieldset className="tome-acoes">
      <legend>Células</legend>
      {botao("Mesclar células", mesclarCelulas, !tabela.podeMesclar)}
      {botao("Dividir célula", dividirCelula, !tabela.podeDividir)}
    </fieldset>
    <fieldset className="tome-acoes">
      <legend>Alinhamento da coluna</legend>
      {ALINHAMENTOS.map(({ valor, rotulo }) => <button key={rotulo} type="button" onMouseDown={manterSelecao}
        aria-pressed={tabela.alinhamento === valor} onClick={() => executar(alinharColuna(valor), true)}>{rotulo}</button>)}
    </fieldset>
  </div>
}
