import { useEffect, useState } from "react"
import type { Command } from "prosemirror-state"
import { FICHAS, TIPOS_FICHA, type CampoFicha, type TipoFicha } from "../nucleo/fichas"
import type { EstadoFormatacao } from "./formatacao"
import { converterSelecaoEmFicha, definirCampos, inserirFicha, mudarTipoDaFicha } from "./fichas"
import { ItemMenu, SeparadorMenu, Suspenso } from "./Menus"

type Props = { formato: EstadoFormatacao | null; executar: (comando: Command, focar?: boolean) => boolean | void; avisar: (texto: string) => void }

/** Inserir › Ficha: os oito tipos do Codex e “Converter em ficha” (a magia no formato antigo, selecionada). */
export function InserirFicha({ formato, executar, avisar }: Props) {
  return <Suspenso rotulo="Ficha" icone="ficha" dica="Inserir uma ficha de magia, runa, criatura… ou converter o texto selecionado"
    desativado={!formato || !!formato.tabela}>
    {fechar => <>
      {TIPOS_FICHA.map(tipo => <ItemMenu key={tipo} rotulo={FICHAS[tipo]} onClick={() => { executar(inserirFicha(tipo), true); fechar() }} />)}
      <SeparadorMenu />
      <ItemMenu rotulo="Converter em ficha" detalhe="Nome em negrito, custo e tipo embaixo, depois o texto" onClick={() => {
        fechar()
        if (executar(converterSelecaoEmFicha(), true) === false) avisar("Converter em ficha: selecione o nome em negrito, a linha do custo e o texto da magia.")
      }} />
    </>}
  </Suspenso>
}

/** A seção Ficha do inspetor: o tipo e os campos (rótulo e valor), com o campo novo e o de tirar. */
export function SecaoFicha({ formato, executar }: Omit<Props, "avisar">) {
  const ficha = formato?.ficha
  const original = JSON.stringify(ficha?.campos ?? [])
  const [campos, setCampos] = useState<CampoFicha[]>(ficha?.campos ?? [])
  useEffect(() => { setCampos(JSON.parse(original) as CampoFicha[]) }, [original])
  if (!ficha) return null
  const mudou = JSON.stringify(campos) !== original
  const trocar = (i: number, campo: Partial<CampoFicha>) => setCampos(lista => lista.map((c, j) => j === i ? { ...c, ...campo } : c))
  return <details className="tome-secao" open>
    <summary>Ficha</summary>
    <label className="tome-linha-campo">Tipo
      <select value={ficha.tipo} onChange={e => executar(mudarTipoDaFicha(e.currentTarget.value as TipoFicha))}>
        {ficha.tipo === "statblock" && <option value="statblock" disabled>Criatura (statblock)</option>}
        {TIPOS_FICHA.map(t => <option key={t} value={t}>{FICHAS[t]}</option>)}
      </select>
    </label>
    <form className="tome-campos-ficha" aria-label="Campos da ficha" onSubmit={e => { e.preventDefault(); executar(definirCampos(campos)) }}>
      {campos.map((c, i) => <fieldset key={i}>
        <legend className="tome-oculto">Campo {i + 1}</legend>
        <input aria-label={`Rótulo do campo ${i + 1}`} value={c.rotulo} placeholder="Rótulo" onChange={e => trocar(i, { rotulo: e.currentTarget.value })} />
        <input aria-label={`Valor do campo ${i + 1}`} value={c.valor} placeholder="Valor" onChange={e => trocar(i, { valor: e.currentTarget.value })} />
        <button type="button" className="tome-icone-so" aria-label={`Tirar o campo ${c.rotulo || i + 1}`} title="Tirar o campo"
          onClick={() => setCampos(lista => lista.filter((_, j) => j !== i))}>×</button>
      </fieldset>)}
      <div className="tome-acoes">
        <button type="button" onClick={() => setCampos(lista => [...lista, { rotulo: "", valor: "" }])}>Novo campo</button>
        <button type="submit" className="tome-principal" disabled={!mudou}>Aplicar</button>
      </div>
      <p className="tome-nota-painel">Custo, tipo, alcance, grupo, categoria, raridade e origem saem só com o valor; campo vazio não sai.</p>
    </form>
  </details>
}
