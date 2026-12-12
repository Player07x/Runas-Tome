import { useState, type FormEvent } from "react"
import type { Command } from "prosemirror-state"
import { MAX_COLUNAS, mesmasColunas, type Colunas } from "../nucleo/estilos"
import { aplicarColunas, type AlcanceColunas } from "./colunas"
import type { EstadoFormatacao } from "./formatacao"
import { Icone, type NomeIcone } from "./icones"
import { ItemMenu, SeparadorMenu, Suspenso } from "./Menus"
import { inserirQuebraDe, type TipoQuebra } from "./quebras"

type Props = { formato: EstadoFormatacao | null; executar: (comando: Command, focar?: boolean) => void; forma?: "grande" | "pequeno" | "icone" }

const RAPIDAS: { n: number; rotulo: string; icone: NomeIcone }[] = [
  { n: 1, rotulo: "Uma", icone: "colunas1" }, { n: 2, rotulo: "Duas", icone: "colunas2" }, { n: 3, rotulo: "Três", icone: "colunas3" },
]
const ALCANCES: { valor: AlcanceColunas; rotulo: string }[] = [
  { valor: "secao", rotulo: "Esta seção" }, { valor: "selecao", rotulo: "Texto selecionado" },
  { valor: "daqui", rotulo: "Deste ponto em diante" }, { valor: "documento", rotulo: "Documento inteiro" },
]
const NAO_MARCA = "As colunas começam num parágrafo ou título fora de listas, tabelas e caixas."

/**
 * Colunas, como no Word. As rápidas valem para a seleção (com uma seção antes e outra depois) ou, sem seleção, para a
 * seção do cursor; embaixo, o "Mais colunas": quantas, o espaço, a linha entre elas e a que parte do texto vale.
 */
export function MenuColunas({ formato, executar, forma = "grande" }: Props) {
  const estado = formato?.colunas
  const icone: NomeIcone = !estado ? "colunas2" : estado.colunas.n === 1 ? "colunas1" : estado.colunas.n === 2 ? "colunas2" : "colunas3"
  return <Suspenso rotulo="Colunas" icone={icone} forma={forma} papel="dialog" desativado={!estado} dica="Dividir o texto em colunas">
    {() => estado && <PainelColunas estado={estado} executar={executar} />}
  </Suspenso>
}

function PainelColunas({ estado, executar }: { estado: NonNullable<EstadoFormatacao["colunas"]>; executar: Props["executar"] }) {
  const [n, setN] = useState(String(estado.colunas.n))
  const [vao, setVao] = useState(String(estado.colunas.vao ?? 6))
  const [fio, setFio] = useState(estado.colunas.fio !== false)
  const [alcance, setAlcance] = useState<AlcanceColunas>(estado.temSelecao ? "selecao" : "secao")
  const [mensagem, setMensagem] = useState("")
  function aplicar(c: Colunas, onde: AlcanceColunas) {
    let feito = false
    executar((s, d) => (feito = aplicarColunas(c, onde)(s, d)))
    setMensagem(!feito ? NAO_MARCA : mesmasColunas(estado.colunas, c) && onde !== "documento" ? "As colunas já eram essas." :
      "Colunas aplicadas: " + c.n + (c.n === 1 ? " coluna" : " colunas") + ", " + ALCANCES.find(a => a.valor === onde)!.rotulo.toLocaleLowerCase("pt-BR") + ".")
  }
  function enviar(e: FormEvent) {
    e.preventDefault()
    aplicar({ n: Number(n), vao: Number(vao), fio }, alcance)
  }
  const ondeRapida: AlcanceColunas = estado.temSelecao ? "selecao" : "secao"
  return <div className="tome-painel-colunas">
    <div className="tome-ladrilhos" role="group" aria-label={estado.temSelecao ? "Colunas do texto selecionado" : "Colunas desta seção"}>
      {RAPIDAS.map(r => <button key={r.n} type="button" className="tome-ladrilho" aria-pressed={estado.colunas.n === r.n}
        disabled={estado.temSelecao && !estado.podeMarcar}
        onClick={() => { setN(String(r.n)); aplicar({ ...estado.colunas, n: r.n }, ondeRapida) }}>
        <Icone nome={r.icone} /><span>{r.rotulo}</span></button>)}
    </div>
    <form className="tome-formulario" onSubmit={enviar} aria-label="Mais colunas">
      <div className="tome-formulario-titulo">Mais colunas</div>
      <label>Número de colunas<input type="number" min={1} max={MAX_COLUNAS} required value={n} onChange={e => setN(e.currentTarget.value)} /></label>
      <label>Espaço entre elas (mm)<input type="number" min={0} max={50} step={0.5} required value={vao} onChange={e => setVao(e.currentTarget.value)} /></label>
      <label className="tome-caixa-marcar"><input type="checkbox" checked={fio} onChange={e => setFio(e.currentTarget.checked)} />Linha entre as colunas</label>
      <label>Aplicar a<select value={alcance} onChange={e => setAlcance(e.currentTarget.value as AlcanceColunas)}>
        {ALCANCES.filter(a => a.valor !== "selecao" || estado.temSelecao).map(a => <option key={a.valor} value={a.valor}>{a.rotulo}</option>)}
      </select></label>
      <button type="submit" className="tome-principal">Aplicar</button>
    </form>
    <p role="status" aria-atomic="true" className="tome-nota-painel">{mensagem}</p>
  </div>
}

const QUEBRAS: { tipo: TipoQuebra; rotulo: string; icone: NomeIcone; detalhe: string }[] = [
  { tipo: "pagina", rotulo: "Quebra de página", icone: "quebraPagina", detalhe: "O texto continua na página seguinte" },
  { tipo: "coluna", rotulo: "Quebra de coluna", icone: "quebraColuna", detalhe: "O texto continua na coluna seguinte" },
  { tipo: "direita", rotulo: "Página da direita", icone: "quebraDireita", detalhe: "Continua na próxima página ímpar" },
]

export function MenuQuebras({ formato, executar, inserirQuebraLinha, forma = "grande" }: Props & { inserirQuebraLinha?: () => void }) {
  const quebra = formato?.quebra
  return <Suspenso rotulo="Quebras" icone="quebraPagina" forma={forma} desativado={!formato} dica="Quebras de página, de coluna e de linha">
    {fechar => <>
      {QUEBRAS.map(q => <ItemMenu key={q.tipo} rotulo={q.rotulo} icone={q.icone} detalhe={q.detalhe} desativado={quebra === undefined}
        marcado={quebra === q.tipo ? true : undefined} onClick={() => { executar(inserirQuebraDe(q.tipo), true); fechar() }} />)}
      {inserirQuebraLinha && <ItemMenu rotulo="Quebra de linha" icone="quebraLinha" detalhe="Shift+Enter"
        onClick={() => { inserirQuebraLinha(); fechar() }} />}
      <SeparadorMenu />
      <ItemMenu rotulo="Tirar a quebra" icone="semQuebra" desativado={!quebra} onClick={() => { executar(inserirQuebraDe(null), true); fechar() }} />
    </>}
  </Suspenso>
}
