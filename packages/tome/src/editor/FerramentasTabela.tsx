import { useState, type FormEvent, type KeyboardEvent } from "react"
import type { Command } from "prosemirror-state"
import type { EstadoFormatacao } from "./formatacao"
import { Icone, type NomeIcone } from "./icones"
import { BotaoPequeno, ItemMenu, SeparadorMenu, Suspenso, segurar } from "./Menus"
import {
  ajustarTabela, alinharColuna, alinharVertical, alternarRepetirCabecalho, apagarColuna, apagarLinha, apagarTabela,
  bordasDasCelulas, corDaBorda, dividirCelula, estiloDeTabela, inserirColunaDireita, inserirColunaEsquerda,
  inserirLinhaAbaixo, inserirLinhaAcima, inserirTabela, LIMITE_TABELA, mesclarCelulas, sombrearCelulas,
  type AlinhamentoColuna, type TipoBorda,
} from "./tabelas"
import type { AlinhamentoVertical, EstiloTabela } from "../nucleo/tabelas"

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
    <div className="tome-icones" role="group" aria-label="Alinhamento vertical na célula">
      {VERTICAIS.map(({ valor, rotulo, icone }) => <BotaoPequeno key={valor} so rotulo={rotulo} icone={icone}
        pressionado={tabela.vertical === valor} onClick={() => executar(alinharVertical(valor), true)} />)}
    </div>
    <span className="tome-separador" aria-hidden="true" />
    <Suspenso rotulo="Estilo" icone="estiloTabela" forma="pequeno" dica="Estilo da tabela">
      {fechar => ESTILOS.map(({ valor, rotulo, detalhe }) => <ItemMenu key={valor} rotulo={rotulo} detalhe={detalhe} marcado={tabela.estilo === valor}
        onClick={() => { executar(estiloDeTabela(valor), true); fechar() }} />)}
    </Suspenso>
    <Suspenso rotulo="Sombreamento" icone="sombrear" forma="pequeno" papel="dialog" dica="Cor de fundo das células selecionadas">
      {fechar => <Cores atual={tabela.fundo} rotuloSem="Sem cor" aoEscolher={c => { executar(sombrearCelulas(c), true); fechar() }} />}
    </Suspenso>
    <Suspenso rotulo="Bordas" icone="bordaTodas" forma="pequeno" papel="dialog" dica="Bordas das células selecionadas e cor das linhas">
      {fechar => <div className="tome-painel-bordas">
        <div className="tome-grade-bordas" role="group" aria-label="Bordas das células selecionadas">
          {BORDAS.map(({ valor, rotulo, icone }) => <button key={valor} type="button" className="tome-icone-so" title={rotulo} aria-label={rotulo}
            onMouseDown={segurar} onClick={() => { executar(bordasDasCelulas(valor), true); fechar() }}><Icone nome={icone} /></button>)}
        </div>
        <button type="button" className="tome-pequeno" onMouseDown={segurar} onClick={() => { executar(bordasDasCelulas("estilo"), true); fechar() }}>
          <span>Bordas do estilo</span></button>
        <div className="tome-nota-painel">Cor das linhas da tabela</div>
        <Cores atual={tabela.corBorda} rotuloSem="Do tema" aoEscolher={c => { executar(corDaBorda(c), true); fechar() }} />
      </div>}
    </Suspenso>
    <Suspenso rotulo="Ajustar" icone="ajustar" forma="pequeno" dica="Largura da tabela e das colunas">
      {fechar => <>
        <ItemMenu rotulo="Ao conteúdo" detalhe="A tabela fica tão larga quanto o texto pede" marcado={tabela.ajuste === "conteudo"}
          onClick={() => { executar(ajustarTabela("conteudo"), true); fechar() }} />
        <ItemMenu rotulo="À largura da página" detalhe="Ocupa a coluna inteira; as colunas seguem o texto" marcado={tabela.ajuste === "pagina"}
          onClick={() => { executar(ajustarTabela("pagina"), true); fechar() }} />
        <SeparadorMenu />
        <ItemMenu rotulo="Distribuir colunas" detalhe="Todas com a mesma largura; arraste a divisa para mudar" marcado={tabela.ajuste === "larguras"}
          onClick={() => { executar(ajustarTabela("distribuir"), true); fechar() }} />
      </>}
    </Suspenso>
    <BotaoPequeno rotulo="Repetir cabeçalho" icone="repetirCabecalho" pressionado={tabela.repetirCabecalho}
      dica="Repetir a primeira linha quando a tabela continua em outra coluna ou página" onClick={fazer(alternarRepetirCabecalho)} />
  </div>
}

const VERTICAIS: { valor: AlinhamentoVertical; rotulo: string; icone: NomeIcone }[] = [
  { valor: "topo", rotulo: "Texto no alto da célula", icone: "verticalTopo" },
  { valor: "meio", rotulo: "Texto no meio da célula", icone: "verticalMeio" },
  { valor: "base", rotulo: "Texto embaixo na célula", icone: "verticalBase" },
]

const ESTILOS: { valor: EstiloTabela; rotulo: string; detalhe: string }[] = [
  { valor: "grade", rotulo: "Grade", detalhe: "Todas as linhas" },
  { valor: "listrada", rotulo: "Listrada", detalhe: "Uma linha sim, outra não, com fundo" },
  { valor: "destaque", rotulo: "Cabeçalho em destaque", detalhe: "A primeira linha com fundo" },
  { valor: "simples", rotulo: "Simples", detalhe: "Só as linhas horizontais" },
  { valor: "sem-bordas", rotulo: "Sem bordas", detalhe: "Só o texto, alinhado em colunas" },
]

const BORDAS: { valor: TipoBorda; rotulo: string; icone: NomeIcone }[] = [
  { valor: "todas", rotulo: "Todas as bordas", icone: "bordaTodas" },
  { valor: "externas", rotulo: "Bordas externas", icone: "bordaExternas" },
  { valor: "internas", rotulo: "Bordas internas", icone: "bordaInternas" },
  { valor: "nenhuma", rotulo: "Sem bordas", icone: "bordaNenhuma" },
  { valor: "cima", rotulo: "Borda superior", icone: "bordaCima" },
  { valor: "baixo", rotulo: "Borda inferior", icone: "bordaBaixo" },
  { valor: "esquerda", rotulo: "Borda esquerda", icone: "bordaEsquerda" },
  { valor: "direita", rotulo: "Borda direita", icone: "bordaDireita" },
]

/** Tons claros para o fundo das células e escuros para as linhas, que funcionam no papel claro dos livros. */
const CORES = [
  "#f3ead6", "#e8dcc0", "#efe2e0", "#e3ebe0", "#e0e8ef", "#ebe3f0", "#d9d9d9",
  "#9a7428", "#7a3b2e", "#3d5a40", "#2f4a63", "#55406b", "#2b2723", "#8c8c8c",
]

/** As amostras de cor e um campo para outra cor em hexadecimal. */
export function Cores({ atual, rotuloSem, aoEscolher }: { atual: string | null | ""; rotuloSem: string; aoEscolher: (cor: string | null) => void }) {
  const [outra, setOutra] = useState("")
  return <div className="tome-cores">
    <div className="tome-amostras" role="group" aria-label="Cores">
      {CORES.map(c => <button key={c} type="button" className="tome-amostra" style={{ backgroundColor: c }} title={c} aria-label={c}
        aria-pressed={atual === c} onMouseDown={segurar} onClick={() => aoEscolher(c)} />)}
    </div>
    <button type="button" className="tome-pequeno" aria-pressed={atual === null} onMouseDown={segurar} onClick={() => aoEscolher(null)}><span>{rotuloSem}</span></button>
    <form className="tome-formulario tome-formulario-linha" onSubmit={e => { e.preventDefault(); aoEscolher(outra) }}>
      <label>Outra<input value={outra} pattern="#[0-9A-Fa-f]{6}" placeholder="#334466" required onChange={e => setOutra(e.currentTarget.value)} /></label>
      <button type="submit" className="tome-principal">Usar</button>
    </form>
  </div>
}
