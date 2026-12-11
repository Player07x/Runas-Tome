import { useEffect, useState, type FormEvent } from "react"
import type { Command } from "prosemirror-state"
import type { EstadoFormatacao } from "./formatacao"
import { alternarTarefa, aplicarLista, configurarMarcador, configurarNumeracao, diminuirRecuoLista, MARCADORES_LISTA, recuarLista } from "./listas"

type Props = { formato: EstadoFormatacao | null; executar: (comando: Command, focar?: boolean) => void }
const TIPOS = [
  { tipo: "marcadores", rotulo: "Marcadores" },
  { tipo: "numerada", rotulo: "Numeração" },
  { tipo: "tarefas", rotulo: "Tarefas" },
] as const
const SIMBOLOS = ["Ponto cheio", "Círculo", "Quadrado", "Traço"]

export function FerramentasLista({ formato, executar }: Props) {
  const lista = formato?.lista
  const presente = lista ? lista.tarefa !== null ? "tarefas" : lista.numerada ? "numerada" : "marcadores" : null
  const [inicio, setInicio] = useState("1")
  const [separador, setSeparador] = useState(".")
  useEffect(() => {
    setInicio(String(lista?.inicio ?? 1))
    setSeparador(lista?.separador ?? ".")
  }, [lista?.inicio, lista?.separador])
  function aplicarNumeracao(ev: FormEvent) {
    ev.preventDefault()
    executar(configurarNumeracao(Number(inicio), separador))
  }
  return <div className="tome-ferramentas-lista">
    <fieldset className="tome-acoes">
      <legend>Listas</legend>
      {TIPOS.map(({ tipo, rotulo }) => <button key={tipo} type="button" aria-pressed={presente === tipo}
        onMouseDown={e => { if (e.button === 0) e.preventDefault() }} onClick={() => executar(aplicarLista(tipo))}>{rotulo}</button>)}
      {lista && <>
        <button type="button" onClick={() => executar(recuarLista)}>Recuar item</button>
        <button type="button" onClick={() => executar(diminuirRecuoLista)}>Diminuir recuo</button>
      </>}
      {lista && lista.tarefa !== null && <button type="button" aria-pressed={lista.tarefa}
        onClick={() => executar(alternarTarefa)}>Tarefa concluída</button>}
    </fieldset>
    {lista?.numerada && <form className="tome-acoes tome-campos" onSubmit={aplicarNumeracao}>
      <label>Número de início<input type="number" min={0} max={999999999} required value={inicio}
        onChange={e => setInicio(e.currentTarget.value)} /></label>
      <label>Separador<select value={separador} onChange={e => setSeparador(e.currentTarget.value)}>
        <option value=".">Ponto</option><option value=")">Parêntese</option>
      </select></label>
      <button type="submit">Aplicar numeração</button>
    </form>}
    {lista && !lista.numerada && lista.tarefa === null && <label className="tome-escolher-marcador">Marcador visual
      <select value={lista.marcador} onChange={e => executar(configurarMarcador(e.currentTarget.value || null))}>
        <option value="">Padrão</option>
        {MARCADORES_LISTA.map((m, i) => <option key={m} value={m}>{m} {SIMBOLOS[i]}</option>)}
      </select>
    </label>}
  </div>
}
