import { useEffect, useState, type FormEvent } from "react"
import type { Command } from "prosemirror-state"
import type { EstadoFormatacao } from "./formatacao"
import { BotaoGrande, Suspenso } from "./Menus"
import { alternarNota, inserirNota } from "./notas"
import { criarAncora, inserirReferencia, inserirSumario, mostrarReferencia, type Destino, type Mostrar } from "./referencias"

type Props = {
  formato: EstadoFormatacao | null
  executar: (comando: Command, focar?: boolean) => void
  /** Os destinos do capítulo agora (lidos só quando a lista vai ser usada: percorrem o documento). */
  destinos: () => Destino[]
}
const MOSTRAR: { valor: Mostrar; rotulo: string }[] = [
  { valor: "titulo", rotulo: "Título" }, { valor: "pagina", rotulo: "Número da página" }, { valor: "ambos", rotulo: "Título e página" },
]

export function FerramentasReferencias({ formato, executar, destinos }: Props) {
  const referencia = formato?.referencia
  const naNota = formato?.nota.naNota
  return <div className="tome-linha-faixa">
    <BotaoGrande rotulo="Nota de rodapé" icone="nota" dica="Inserir nota de rodapé" desativado={!formato?.nota.podeInserir}
      onClick={() => executar(inserirNota, true)} />
    <BotaoGrande rotulo={naNota ? "Voltar ao texto" : "Ir para a nota"} icone={naNota ? "voltarChamada" : "irNota"}
      dica={naNota ? "Voltar à chamada da nota" : "Ir para a nota desta chamada"} desativado={!formato?.nota.podeAlternar}
      onClick={() => executar(alternarNota, true)} />
    <span className="tome-separador" aria-hidden="true" />
    <BotaoGrande rotulo="Sumário" icone="sumario" dica="Inserir o sumário dos títulos do capítulo" desativado={!formato}
      onClick={() => executar(inserirSumario, true)} />
    <span className="tome-separador" aria-hidden="true" />
    <Suspenso rotulo="Referência cruzada" icone="referencia" papel="dialog" desativado={!referencia?.podeInserir}
      dica="Citar um título ou uma âncora, pelo título ou pela página">
      {fechar => <FormularioReferencia destinos={destinos} inserir={(d, m) => { executar(inserirReferencia(d, m), true); fechar() }} />}
    </Suspenso>
    {referencia?.mostrar && <label className="tome-campo-faixa">Esta referência mostra
      <select value={referencia.mostrar} onChange={e => executar(mostrarReferencia(e.currentTarget.value as Mostrar))}>
        {MOSTRAR.map(m => <option key={m.valor} value={m.valor}>{m.rotulo}</option>)}
      </select>
    </label>}
    <BotaoGrande rotulo="Âncora" icone="ancora" dica="Criar uma âncora no parágrafo (destino de referências)"
      desativado={!referencia?.podeAncorar} onClick={() => executar(criarAncora, true)} />
  </div>
}

function FormularioReferencia({ destinos, inserir }: { destinos: () => Destino[]; inserir(d: Destino, m: Mostrar): void }) {
  const [lista, setLista] = useState<Destino[]>([])
  const [escolhido, setEscolhido] = useState("")
  const [mostrar, setMostrar] = useState<Mostrar>("titulo")
  // Lê os destinos uma vez, ao abrir: o anfitrião recria a função a cada desenho.
  const [ler] = useState(() => destinos)
  useEffect(() => {
    const nova = ler()
    setLista(nova)
    setEscolhido(nova[0] ? String(nova[0].pos) : "")
  }, [ler])
  function enviar(e: FormEvent) {
    e.preventDefault()
    const destino = lista.find(d => String(d.pos) === escolhido)
    if (destino) inserir(destino, mostrar)
  }
  return <form className="tome-formulario" onSubmit={enviar} aria-label="Referência cruzada">
    <label>Referência a<select value={escolhido} onChange={e => setEscolhido(e.currentTarget.value)}>
      {!lista.length && <option value="">Sem títulos nem âncoras</option>}
      {lista.map(d => <option key={d.pos} value={d.pos}>
        {d.nivel ? "  ".repeat(d.nivel - 1) + (d.texto || "(título vazio)") : "^" + d.ancora + " — " + (d.texto.slice(0, 40) || "(vazio)")}
      </option>)}
    </select></label>
    <label>Mostrar<select value={mostrar} onChange={e => setMostrar(e.currentTarget.value as Mostrar)}>
      {MOSTRAR.map(m => <option key={m.valor} value={m.valor}>{m.rotulo}</option>)}
    </select></label>
    <button type="submit" className="tome-principal" disabled={!escolhido}>Inserir referência</button>
  </form>
}
