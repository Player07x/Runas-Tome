import { useState, type FormEvent, type KeyboardEvent } from "react"
import type { Command } from "prosemirror-state"
import type { EstadoFormatacao } from "./formatacao"
import type { NomeIcone } from "./icones"
import { BotaoPequeno, ItemMenu, Suspenso, segurar } from "./Menus"
import {
  alinharColuna, apagarColuna, apagarLinha, apagarTabela, dividirCelula, inserirColunaDireita, inserirColunaEsquerda,
  inserirLinhaAbaixo, inserirLinhaAcima, inserirTabela, LIMITE_TABELA, mesclarCelulas, type AlinhamentoColuna,
} from "./tabelas"

type Props = { formato: EstadoFormatacao | null; executar: (comando: Command, focar?: boolean) => void }
const GRADE = { linhas: 8, colunas: 10 }

/**
 * Inserir tabela como no Word: a grade escolhe linhas e colunas com o mouse ou com as setas (Enter insere); embaixo,
 * os números para tabelas maiores. A primeira linha é o cabeçalho (a tabela do Markdown sempre tem um).
 */
export function InserirTabela({ formato, executar }: Props) {
  // Uma tabela não entra dentro de outra: o Markdown não tem tabela aninhada.
  return <Suspenso rotulo="Tabela" icone="tabela" papel="dialog" desativado={!formato || !!formato.tabela}
    dica={formato?.tabela ? "Uma tabela não entra dentro de outra" : "Inserir tabela"}>
    {fechar => <PainelTabela executar={(c) => { executar(c, true); fechar() }} />}
  </Suspenso>
}

function PainelTabela({ executar }: { executar: (comando: Command) => void }) {
  const [sobre, setSobre] = useState({ l: 2, c: 3 })
  const [linhas, setLinhas] = useState("3")
  const [colunas, setColunas] = useState("3")
  function teclas(e: KeyboardEvent) {
    const d = ({ ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] } as Record<string, number[]>)[e.key]
    if (!d) return
    e.preventDefault()
    const l = Math.min(GRADE.linhas, Math.max(2, sobre.l + d[0])), c = Math.min(GRADE.colunas, Math.max(1, sobre.c + d[1]))
    setSobre({ l, c })
    document.getElementById(idCelula(l, c))?.focus()
  }
  function enviar(e: FormEvent) {
    e.preventDefault()
    executar(inserirTabela(Number(linhas), Number(colunas)))
  }
  return <div className="tome-painel-tabela">
    <div className="tome-grade-tabela" role="group" aria-label="Escolher o tamanho da tabela" onKeyDown={teclas}>
      {Array.from({ length: GRADE.linhas }, (_, li) => li + 1).map(l => Array.from({ length: GRADE.colunas }, (_, ci) => ci + 1).map(c =>
        <button key={l + "x" + c} id={idCelula(l, c)} type="button" tabIndex={l === sobre.l && c === sobre.c ? 0 : -1}
          data-dentro={l <= sobre.l && c <= sobre.c} aria-disabled={l < 2} aria-label={`${l} linhas e ${c} colunas`}
          onMouseEnter={() => setSobre({ l: Math.max(2, l), c })} onFocus={() => setSobre({ l: Math.max(2, l), c })}
          onMouseDown={segurar} onClick={() => executar(inserirTabela(Math.max(2, l), c))} />))}
    </div>
    <div className="tome-nota-painel" aria-hidden="true">{sobre.l} × {sobre.c} · a primeira linha é o cabeçalho</div>
    <form className="tome-formulario tome-formulario-linha" onSubmit={enviar} aria-label="Tabela maior">
      <label>Linhas<input type="number" min={2} max={LIMITE_TABELA} required value={linhas} onChange={e => setLinhas(e.currentTarget.value)} /></label>
      <label>Colunas<input type="number" min={1} max={LIMITE_TABELA} required value={colunas} onChange={e => setColunas(e.currentTarget.value)} /></label>
      <button type="submit" className="tome-principal">Inserir</button>
    </form>
  </div>
}
const idCelula = (l: number, c: number) => "tome-grade-" + l + "-" + c

const ALINHAMENTOS: { valor: Exclude<AlinhamentoColuna, null>; rotulo: string; icone: NomeIcone }[] = [
  { valor: "esquerda", rotulo: "Alinhar a coluna à esquerda", icone: "esquerda" },
  { valor: "centro", rotulo: "Centralizar a coluna", icone: "centro" },
  { valor: "direita", rotulo: "Alinhar a coluna à direita", icone: "direita" },
]

/** A guia Tabela (só com o cursor numa tabela): linhas e colunas, excluir, mesclar e dividir, alinhar a coluna. */
export function FerramentasTabela({ formato, executar }: Props) {
  const tabela = formato?.tabela
  if (!tabela) return null
  const fazer = (comando: Command) => () => executar(comando, true)
  return <div className="tome-linha-faixa">
    <div className="tome-grupo-pequeno" role="group" aria-label="Inserir linhas e colunas">
      <BotaoPequeno rotulo="Linha acima" dica="Inserir linha acima" icone="linhaAcima" onClick={fazer(inserirLinhaAcima)} />
      <BotaoPequeno rotulo="Linha abaixo" dica="Inserir linha abaixo" icone="linhaAbaixo" onClick={fazer(inserirLinhaAbaixo)} />
      <BotaoPequeno rotulo="Coluna à esquerda" dica="Inserir coluna à esquerda" icone="colunaEsquerda" onClick={fazer(inserirColunaEsquerda)} />
      <BotaoPequeno rotulo="Coluna à direita" dica="Inserir coluna à direita" icone="colunaDireita" onClick={fazer(inserirColunaDireita)} />
    </div>
    <span className="tome-separador" aria-hidden="true" />
    <Suspenso rotulo="Excluir" icone="excluir" forma="pequeno" dica="Excluir linha, coluna ou a tabela">
      {fechar => <>
        <ItemMenu rotulo="Excluir linha" icone="linhaAbaixo" onClick={() => { executar(apagarLinha, true); fechar() }} />
        <ItemMenu rotulo="Excluir coluna" icone="colunaDireita" onClick={() => { executar(apagarColuna, true); fechar() }} />
        <ItemMenu rotulo="Excluir tabela" icone="tabela" onClick={() => { executar(apagarTabela, true); fechar() }} />
      </>}
    </Suspenso>
    <span className="tome-separador" aria-hidden="true" />
    <div className="tome-grupo-pequeno" role="group" aria-label="Células">
      <BotaoPequeno rotulo="Mesclar" dica="Mesclar as células selecionadas (Shift+setas seleciona)" icone="mesclar" desativado={!tabela.podeMesclar} onClick={fazer(mesclarCelulas)} />
      <BotaoPequeno rotulo="Dividir" dica="Dividir a célula mesclada" icone="dividir" desativado={!tabela.podeDividir} onClick={fazer(dividirCelula)} />
    </div>
    <span className="tome-separador" aria-hidden="true" />
    <div className="tome-icones" role="group" aria-label="Alinhamento da coluna">
      {ALINHAMENTOS.map(({ valor, rotulo, icone }) => <BotaoPequeno key={valor} so rotulo={rotulo} icone={icone}
        pressionado={tabela.alinhamento === valor} onClick={() => executar(alinharColuna(tabela.alinhamento === valor ? null : valor), true)} />)}
    </div>
  </div>
}
