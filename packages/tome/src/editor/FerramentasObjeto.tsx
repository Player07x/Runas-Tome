import { useEffect, useState, type FormEvent } from "react"
import type { Command } from "prosemirror-state"
import { CAUDAS, FORMAS, FORMAS_QUADRO, formaPadrao, srcDaForma, type Cauda, type GrupoForma, type TipoForma } from "../nucleo/formas"
import { FILTRO_ORIGINAL, type Filtro, type Mascara, type Volta } from "../nucleo/imagens"
import type { EstadoFormatacao } from "./formatacao"
import { Cores } from "./FerramentasTabela"
import { Icone, type NomeIcone } from "./icones"
import { BotaoGrande, BotaoPequeno, ItemMenu, SeparadorMenu, Suspenso, segurar } from "./Menus"
import {
  definirAlt, definirBorda, definirFiltro, definirLivre, definirMascara, definirPosicao, definirSombra, definirVolta, espelhar, girar,
  inserirForma, inserirLegenda, inserirQuadro, mudarCamada, mudarForma, mudarQuadro, redimensionar, ajustarImagem, selecionarQuadro,
  type ImagemSelecionada, type QuadroSelecionado,
} from "./objetos"

type Executar = (comando: Command, focar?: boolean) => void
/** O lugar do objeto na página agora (mm desde o canto da folha) e o tamanho do quadro (px), pelo leiaute. */
export type MedidasDoObjeto = { x: number; y: number; largura: number; altura: number }
export type AcoesDeObjeto = {
  /** Abre a escolha de arquivo; ausente quando o anfitrião não guarda imagens. */
  escolherImagem?: () => void
  alternarRecorte: () => void
  emRecorte: boolean
  medidas: () => MedidasDoObjeto | null
}

const MM = 96 / 25.4
const mm = (px: number) => Math.round(px / MM * 10) / 10

const VOLTAS: { valor: Volta; rotulo: string; detalhe: string; icone: NomeIcone }[] = [
  { valor: "linha", rotulo: "Alinhado ao texto", detalhe: "No meio do texto, como uma letra grande", icone: "voltaLinha" },
  { valor: "quadrado", rotulo: "Quadrado", detalhe: "O texto corre ao lado", icone: "voltaQuadrado" },
  { valor: "acima-abaixo", rotulo: "Acima e abaixo", detalhe: "O texto para em cima e continua embaixo", icone: "voltaAcimaAbaixo" },
  { valor: "atras", rotulo: "Atrás do texto", detalhe: "Fica no lugar, embaixo do texto", icone: "voltaAtras" },
  { valor: "frente", rotulo: "Na frente do texto", detalhe: "Fica no lugar, por cima do texto", icone: "voltaFrente" },
]
const MASCARAS: { valor: Mascara | null; rotulo: string }[] = [
  { valor: null, rotulo: "Retângulo (sem máscara)" }, { valor: "elipse", rotulo: "Elipse" },
  { valor: "arredondado", rotulo: "Cantos arredondados" }, { valor: "losango", rotulo: "Losango" }, { valor: "hexagono", rotulo: "Hexágono" },
]
const GRUPOS: { valor: GrupoForma; rotulo: string }[] = [
  { valor: "basicas", rotulo: "Básicas" }, { valor: "setas", rotulo: "Setas" }, { valor: "linhas", rotulo: "Linhas" }, { valor: "baloes", rotulo: "Balões e faixas" },
]
const CAUDA: Record<Cauda, string> = {
  "baixo-esquerda": "Embaixo, à esquerda", "baixo-direita": "Embaixo, à direita", "cima-esquerda": "Em cima, à esquerda", "cima-direita": "Em cima, à direita",
}
const ESPESSURAS = [0.5, 1, 1.5, 2, 3, 4, 6]

/** A miniatura da forma no menu: o mesmo SVG que vai para o documento. */
function Miniatura({ tipo }: { tipo: TipoForma }) {
  return <img className="tome-miniatura" alt="" src={srcDaForma(formaPadrao(tipo), 40, 28)} />
}

/** Os botões da guia Inserir: imagem do arquivo, formas, caixas de texto e separadores. */
export function InserirObjetos({ formato, executar, acoes }: { formato: EstadoFormatacao | null; executar: Executar; acoes: AcoesDeObjeto }) {
  const desativado = !formato
  return <>
    <BotaoGrande rotulo="Imagem" icone="imagem" desativado={desativado || !acoes.escolherImagem}
      dica={acoes.escolherImagem ? "Inserir uma imagem do computador (também dá para colar ou arrastar)" : "Este programa não guarda imagens"}
      onClick={() => acoes.escolherImagem?.()} />
    <Suspenso rotulo="Formas" icone="formas" desativado={desativado} dica="Inserir uma forma">
      {fechar => GRUPOS.map(g => <div key={g.valor} role="group" aria-label={g.rotulo} className="tome-menu-grupo">
        <div className="tome-nota-painel" aria-hidden="true">{g.rotulo}</div>
        <div className="tome-grade-formas">
          {FORMAS.filter(f => f.grupo === g.valor).map(f => <button key={f.tipo} type="button" role="menuitem" title={f.nome} aria-label={f.nome}
            onMouseDown={segurar} onClick={() => { executar(inserirForma(f.tipo), true); fechar() }}><Miniatura tipo={f.tipo} /></button>)}
        </div>
      </div>)}
    </Suspenso>
    <Suspenso rotulo="Caixa de texto" icone="caixaTexto" desativado={desativado} dica="Inserir uma caixa de texto ou um balão">
      {fechar => FORMAS_QUADRO.map(f => <ItemMenu key={f.valor} rotulo={f.nome} icone={f.valor === "balao" || f.valor === "pensamento" ? "balao" : "caixaTexto"}
        onClick={() => { executar(inserirQuadro(f.valor), true); fechar() }} />)}
    </Suspenso>
    <Suspenso rotulo="Separador" icone="separador" desativado={desativado} dica="Inserir um separador decorado entre trechos">
      {fechar => FORMAS.filter(f => f.grupo === "separadores").map(f => <button key={f.tipo} type="button" role="menuitem" className="tome-item-separador"
        aria-label={f.nome} onMouseDown={segurar} onClick={() => { executar(inserirForma(f.tipo), true); fechar() }}>
        <img alt="" src={srcDaForma(formaPadrao(f.tipo), 160, 18)} /><span>{f.nome}</span></button>)}
    </Suspenso>
  </>
}

/** O nome da guia contextual do objeto selecionado. */
export function nomeDaGuia(formato: EstadoFormatacao | null): string | null {
  const o = formato?.objeto
  if (!o) return null
  return o.tipo === "quadro" ? "Caixa de texto" : o.forma ? "Forma" : "Imagem"
}

/** A guia contextual: Imagem, Forma ou Caixa de texto. */
export function FerramentasObjeto({ formato, executar, acoes }: { formato: EstadoFormatacao | null; executar: Executar; acoes: AcoesDeObjeto }) {
  const o = formato?.objeto
  if (!o) return null
  return o.tipo === "imagem" ? <FerramentasImagem s={o} executar={executar} acoes={acoes} /> : <FerramentasQuadro s={o} executar={executar} acoes={acoes} />
}

function Volta({ atual, executar, sozinha }: { atual: Volta; executar: Executar; sozinha: boolean }) {
  const icone = VOLTAS.find(v => v.valor === atual)?.icone ?? "voltaLinha"
  return <Suspenso rotulo="Quebra de texto" icone={icone} forma="pequeno" desativado={!sozinha}
    dica={sozinha ? "Como o texto corre em volta" : "A imagem no meio de uma linha fica alinhada ao texto"}>
    {fechar => VOLTAS.map(v => <ItemMenu key={v.valor} rotulo={v.rotulo} detalhe={v.detalhe} icone={v.icone} marcado={atual === v.valor}
      onClick={() => { executar(definirVolta(v.valor), true); fechar() }} />)}
  </Suspenso>
}

function Camadas({ executar }: { executar: Executar }) {
  return <div className="tome-grupo-pequeno" role="group" aria-label="Camadas">
    <BotaoPequeno so rotulo="Trazer para a frente" icone="trazerFrente" onClick={() => executar(mudarCamada(1), true)} />
    <BotaoPequeno so rotulo="Enviar para trás" icone="enviarTras" onClick={() => executar(mudarCamada(-1), true)} />
  </div>
}

function FerramentasImagem({ s, executar, acoes }: { s: ImagemSelecionada; executar: Executar; acoes: AcoesDeObjeto }) {
  const v = s.visual
  const fixar = () => {
    const m = acoes.medidas()
    if (m) executar(definirLivre({ x: m.x, y: m.y }), true)
  }
  return <div className="tome-linha-faixa">
    <Volta atual={s.volta} executar={executar} sozinha={s.sozinha} />
    <Suspenso rotulo="Posição" icone="posicao" forma="pequeno" desativado={!s.sozinha} dica="O lado na coluna ou um lugar fixo na página">
      {fechar => <>
        {(["esquerda", "centro", "direita", "largo"] as const).map(p => <ItemMenu key={p} marcado={!v.livre && (s.posicao ?? "centro") === p}
          rotulo={p === "esquerda" ? "À esquerda" : p === "centro" ? "No meio" : p === "direita" ? "À direita" : "Na largura toda"}
          detalhe={p === "largo" ? "Atravessa as colunas" : undefined} onClick={() => { executar(definirPosicao(p), true); fechar() }} />)}
        <SeparadorMenu />
        {v.livre
          ? <ItemMenu rotulo="Voltar para a coluna" icone="voltaLinha" detalhe="Segue o texto de novo" onClick={() => { executar(definirLivre(null), true); fechar() }} />
          : <ItemMenu rotulo="Fixar na página" icone="fixar" detalhe="Fica onde está; arraste para mover" onClick={() => { fixar(); fechar() }} />}
      </>}
    </Suspenso>
    <Camadas executar={executar} />
    <span className="tome-separador" aria-hidden="true" />
    <Suspenso rotulo="Girar" icone="girarDireita" forma="pequeno" dica="Girar e espelhar">
      {fechar => <>
        <ItemMenu rotulo="Girar 90° à direita" icone="girarDireita" onClick={() => { executar(girar(90), true); fechar() }} />
        <ItemMenu rotulo="Girar 90° à esquerda" icone="girarEsquerda" onClick={() => { executar(girar(-90), true); fechar() }} />
        <ItemMenu rotulo="Espelhar na horizontal" icone="espelharH" marcado={v.espelharH} onClick={() => { executar(espelhar("h"), true); fechar() }} />
        <ItemMenu rotulo="Espelhar na vertical" icone="espelharV" marcado={v.espelharV} onClick={() => { executar(espelhar("v"), true); fechar() }} />
        <SeparadorMenu />
        <ItemMenu rotulo="Sem giro" desativado={!v.giro} onClick={() => { executar(girar(0, false), true); fechar() }} />
      </>}
    </Suspenso>
    {!s.forma && <>
      <BotaoPequeno rotulo="Recortar" icone="recortar" pressionado={acoes.emRecorte} desativado={!!v.giro}
        dica={v.giro ? "Tire o giro para recortar" : "Arraste as marcas pretas; Enter ou Esc termina"} onClick={acoes.alternarRecorte} />
      <Suspenso rotulo="Máscara" icone="mascara" forma="pequeno" dica="Recortar a imagem numa forma">
        {fechar => MASCARAS.map(m => <ItemMenu key={m.rotulo} rotulo={m.rotulo} marcado={v.mascara === m.valor}
          onClick={() => { executar(definirMascara(m.valor), true); fechar() }} />)}
      </Suspenso>
    </>}
    <span className="tome-separador" aria-hidden="true" />
    {s.forma ? <FerramentasForma s={s} executar={executar} /> : <>
      <Suspenso rotulo="Borda" icone="borda" forma="pequeno" papel="dialog" dica="A linha em volta da imagem">
        {fechar => <div className="tome-painel-bordas">
          <Cores atual={v.borda?.cor ?? null} rotuloSem="Sem borda" aoEscolher={c => {
            executar(definirBorda(c ? { cor: c, largura: v.borda?.largura ?? 1 } : null), true); fechar()
          }} />
          <Espessura atual={v.borda?.largura ?? null} desativado={!v.borda} aoEscolher={n => executar(definirBorda(v.borda && { ...v.borda, largura: n }), true)} />
        </div>}
      </Suspenso>
      <BotaoPequeno rotulo="Sombra" icone="sombra" pressionado={v.sombra} onClick={() => executar(definirSombra(!v.sombra), true)} />
      <Suspenso rotulo="Cor" icone="ajustesCor" forma="pequeno" papel="dialog" dica="Brilho, contraste, saturação e transparência">
        {() => <AjustesDeCor filtro={v.filtro} executar={executar} />}
      </Suspenso>
    </>}
    <span className="tome-separador" aria-hidden="true" />
    <BotaoPequeno rotulo={s.legenda ? "Ir à legenda" : "Legenda"} icone="legenda" desativado={!s.sozinha}
      dica="Uma linha “Figura N” logo abaixo, numerada sozinha" onClick={() => executar(inserirLegenda, true)} />
    <Suspenso rotulo="Texto alternativo" icone="textoAlt" forma="pequeno" papel="dialog" dica="O que o leitor de tela diz da imagem">
      {fechar => <TextoAlternativo atual={s.alt} aoSalvar={t => { executar(definirAlt(t), true); fechar() }} />}
    </Suspenso>
  </div>
}

function FerramentasForma({ s, executar }: { s: ImagemSelecionada; executar: Executar }) {
  const f = s.forma!
  return <>
    <Suspenso rotulo="Preenchimento" icone="sombrear" forma="pequeno" papel="dialog" dica="A cor de dentro da forma">
      {fechar => <Cores atual={f.preenchimento} rotuloSem="Sem preenchimento" aoEscolher={c => { executar(mudarForma({ preenchimento: c }), true); fechar() }} />}
    </Suspenso>
    <Suspenso rotulo="Contorno" icone="borda" forma="pequeno" papel="dialog" dica="A cor e a espessura da linha da forma">
      {fechar => <div className="tome-painel-bordas">
        <Cores atual={f.contorno} rotuloSem="Sem contorno" aoEscolher={c => { executar(mudarForma({ contorno: c }), true); fechar() }} />
        <Espessura atual={f.espessura} aoEscolher={n => executar(mudarForma({ espessura: n }), true)} />
      </div>}
    </Suspenso>
    <Suspenso rotulo="Trocar forma" icone="formas" forma="pequeno" dica="Outra forma no mesmo lugar e tamanho">
      {fechar => <div className="tome-grade-formas">
        {FORMAS.filter(x => x.grupo !== "separadores").map(x => <button key={x.tipo} type="button" role="menuitemradio" aria-checked={x.tipo === f.tipo}
          title={x.nome} aria-label={x.nome} onMouseDown={segurar} onClick={() => { executar(mudarForma({ tipo: x.tipo }), true); fechar() }}><Miniatura tipo={x.tipo} /></button>)}
      </div>}
    </Suspenso>
  </>
}

function FerramentasQuadro({ s, executar, acoes }: { s: QuadroSelecionado; executar: Executar; acoes: AcoesDeObjeto }) {
  const q = s.quadro
  const balao = q.forma === "balao" || q.forma === "pensamento"
  const volta: Volta = q.volta ?? (q.livre ? "frente" : "quadrado")
  const fixar = () => {
    const m = acoes.medidas()
    if (m) executar(mudarQuadro({ livre: { x: m.x, y: m.y }, volta: q.volta ?? "quadrado" }), true)
  }
  return <div className="tome-linha-faixa">
    <Suspenso rotulo="Forma" icone={balao ? "balao" : "caixaTexto"} forma="pequeno" dica="O desenho da caixa">
      {fechar => FORMAS_QUADRO.map(f => <ItemMenu key={f.valor} rotulo={f.nome} marcado={q.forma === f.valor}
        onClick={() => { executar(mudarQuadro({ forma: f.valor }), true); fechar() }} />)}
    </Suspenso>
    {balao && <Suspenso rotulo="Ponta" icone="balao" forma="pequeno" dica="Para onde aponta a ponta do balão">
      {fechar => CAUDAS.map(c => <ItemMenu key={c} rotulo={CAUDA[c]} marcado={q.cauda === c} onClick={() => { executar(mudarQuadro({ cauda: c }), true); fechar() }} />)}
    </Suspenso>}
    <Suspenso rotulo="Fundo" icone="sombrear" forma="pequeno" papel="dialog" dica="A cor de dentro da caixa">
      {fechar => <Cores atual={q.fundo} rotuloSem="Transparente" aoEscolher={c => { executar(mudarQuadro({ fundo: c }), true); fechar() }} />}
    </Suspenso>
    <Suspenso rotulo="Contorno" icone="borda" forma="pequeno" papel="dialog" dica="A linha em volta da caixa">
      {fechar => <div className="tome-painel-bordas">
        <Cores atual={q.contorno} rotuloSem="Sem contorno" aoEscolher={c => { executar(mudarQuadro({ contorno: c }), true); fechar() }} />
        <Espessura atual={q.espessura} aoEscolher={n => executar(mudarQuadro({ espessura: n }), true)} />
      </div>}
    </Suspenso>
    <span className="tome-separador" aria-hidden="true" />
    <Suspenso rotulo="Quebra de texto" icone={VOLTAS.find(v => v.valor === volta)?.icone ?? "voltaQuadrado"} forma="pequeno" dica="Como o texto de fora corre em volta">
      {fechar => VOLTAS.filter(v => v.valor !== "linha" && v.valor !== "frente").map(v => <ItemMenu key={v.valor} rotulo={v.rotulo} detalhe={v.detalhe}
        icone={v.icone} marcado={volta === v.valor} onClick={() => { executar(mudarQuadro({ volta: v.valor }), true); fechar() }} />)}
    </Suspenso>
    <Suspenso rotulo="Posição" icone="posicao" forma="pequeno" dica="O lado na coluna ou um lugar fixo na página">
      {fechar => <>
        {(["esquerda", "centro", "direita"] as const).map(p => <ItemMenu key={p} marcado={!q.livre && q.posicao === p}
          rotulo={p === "esquerda" ? "À esquerda" : p === "centro" ? "No meio" : "À direita"}
          onClick={() => { executar(mudarQuadro({ posicao: p, livre: null }), true); fechar() }} />)}
        <SeparadorMenu />
        {q.livre
          ? <ItemMenu rotulo="Voltar para a coluna" icone="voltaLinha" onClick={() => { executar(mudarQuadro({ livre: null }), true); fechar() }} />
          : <ItemMenu rotulo="Fixar na página" icone="fixar" detalhe="Fica onde está; arraste a alça de cima para mover" onClick={() => { fixar(); fechar() }} />}
      </>}
    </Suspenso>
    <Camadas executar={executar} />
    {s.dentro && <BotaoPequeno rotulo="Selecionar caixa" icone="caixaTexto" dica="A caixa inteira, para mover, copiar ou apagar" onClick={() => executar(selecionarQuadro, true)} />}
  </div>
}

function Espessura({ atual, desativado, aoEscolher }: { atual: number | null; desativado?: boolean; aoEscolher: (pt: number) => void }) {
  return <label className="tome-linha-campo">Espessura (pt)
    <select value={atual ?? ""} disabled={desativado} onChange={e => aoEscolher(Number(e.currentTarget.value))}>
      {atual !== null && !ESPESSURAS.includes(atual) && <option value={atual}>{atual.toLocaleString("pt-BR")}</option>}
      {atual === null && <option value="">—</option>}
      {ESPESSURAS.map(n => <option key={n} value={n}>{n.toLocaleString("pt-BR")}</option>)}
    </select>
  </label>
}

const AJUSTES: { chave: keyof Filtro; rotulo: string; min: number; max: number }[] = [
  { chave: "brilho", rotulo: "Brilho", min: 0, max: 200 }, { chave: "contraste", rotulo: "Contraste", min: 0, max: 200 },
  { chave: "saturacao", rotulo: "Saturação", min: 0, max: 200 }, { chave: "cinza", rotulo: "Tons de cinza", min: 0, max: 100 },
  { chave: "sepia", rotulo: "Sépia", min: 0, max: 100 }, { chave: "opacidade", rotulo: "Opacidade", min: 5, max: 100 },
]

function AjustesDeCor({ filtro, executar }: { filtro: Filtro | null; executar: Executar }) {
  const atual = filtro ?? FILTRO_ORIGINAL
  const mudar = (chave: keyof Filtro, valor: number) => {
    const novo = { ...atual, [chave]: valor }
    executar(definirFiltro(AJUSTES.every(a => novo[a.chave] === FILTRO_ORIGINAL[a.chave]) ? null : novo))
  }
  return <div className="tome-formulario">
    {AJUSTES.map(a => <label key={a.chave}>{a.rotulo}: {atual[a.chave]}%
      <input type="range" min={a.min} max={a.max} step={5} value={atual[a.chave]} onChange={e => mudar(a.chave, Number(e.currentTarget.value))} />
    </label>)}
    <button type="button" className="tome-pequeno" disabled={!filtro} onMouseDown={segurar} onClick={() => executar(definirFiltro(null))}><span>Cores originais</span></button>
  </div>
}

function TextoAlternativo({ atual, aoSalvar }: { atual: string; aoSalvar: (texto: string) => void }) {
  const [texto, setTexto] = useState(atual)
  return <form className="tome-formulario" onSubmit={(e: FormEvent) => { e.preventDefault(); aoSalvar(texto) }}>
    <label>Descreva a imagem para quem não a vê
      <textarea rows={3} value={texto} onChange={e => setTexto(e.currentTarget.value)} />
    </label>
    <button type="submit" className="tome-principal">Salvar</button>
  </form>
}

/** Um número que só vale ao sair do campo ou com Enter (sem refazer o leiaute a cada tecla). */
function CampoNumero({ rotulo, valor, min, max, passo = 0.5, vazio, aoMudar }: {
  rotulo: string; valor: number | null; min: number; max: number; passo?: number; vazio?: string; aoMudar: (n: number | null) => void
}) {
  const [texto, setTexto] = useState(valor === null ? "" : String(valor))
  useEffect(() => setTexto(valor === null ? "" : String(valor)), [valor])
  const confirmar = () => {
    const n = texto.trim() === "" ? null : Number(texto.replace(",", "."))
    if (n === null ? valor !== null : Number.isFinite(n) && n !== valor) aoMudar(n === null ? null : Math.min(max, Math.max(min, n)))
    else setTexto(valor === null ? "" : String(valor))
  }
  return <label className="tome-linha-campo">{rotulo}
    <input type="number" inputMode="decimal" min={min} max={max} step={passo} value={texto} placeholder={vazio}
      onChange={e => setTexto(e.currentTarget.value)} onBlur={confirmar} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); confirmar() } }} />
  </label>
}

/** A seção do inspetor com o tamanho, o giro e o lugar do objeto selecionado. */
export function SecaoObjeto({ formato, executar, acoes }: { formato: EstadoFormatacao | null; executar: Executar; acoes: AcoesDeObjeto }) {
  const o = formato?.objeto
  if (!o) return null
  const m = acoes.medidas()
  if (o.tipo === "quadro") {
    const q = o.quadro
    return <details className="tome-secao" open>
      <summary>Caixa de texto</summary>
      <CampoNumero rotulo="Largura (mm)" valor={q.largura} min={10} max={400} aoMudar={n => n !== null && executar(mudarQuadro({ largura: n }))} />
      <CampoNumero rotulo="Altura mínima (mm)" valor={q.altura} min={5} max={500} vazio="Segue o texto" aoMudar={n => executar(mudarQuadro({ altura: n }))} />
      <CampoNumero rotulo="Margem interna (mm)" valor={q.margem} min={0} max={30} aoMudar={n => executar(mudarQuadro({ margem: n ?? 0 }))} />
      {q.livre && <>
        <CampoNumero rotulo="Da esquerda da folha (mm)" valor={q.livre.x} min={-50} max={500} aoMudar={n => n !== null && executar(mudarQuadro({ livre: { ...q.livre!, x: n } }))} />
        <CampoNumero rotulo="Do alto da folha (mm)" valor={q.livre.y} min={-50} max={500} aoMudar={n => n !== null && executar(mudarQuadro({ livre: { ...q.livre!, y: n } }))} />
      </>}
    </details>
  }
  const v = o.visual
  const largura = o.largura ?? (m ? Math.round(m.largura) : null), altura = o.altura ?? (m ? Math.round(m.altura) : null)
  const proporcao = largura && altura ? altura / largura : null
  return <details className="tome-secao" open>
    <summary>{o.forma ? "Forma" : "Imagem"}</summary>
    <CampoNumero rotulo="Largura (mm)" valor={largura === null ? null : mm(largura)} min={2} max={400} vazio="Do arquivo"
      aoMudar={n => n !== null && executar(redimensionar(n * MM, proporcao && !o.forma ? n * MM * proporcao : altura))} />
    <CampoNumero rotulo="Altura (mm)" valor={altura === null ? null : mm(altura)} min={2} max={400} vazio="Do arquivo"
      aoMudar={n => n !== null && executar(redimensionar(proporcao && !o.forma ? n * MM / proporcao : largura ?? n * MM, n * MM))} />
    <CampoNumero rotulo="Giro (graus)" valor={v.giro} min={-180} max={180} passo={1} aoMudar={n => executar(girar(n ?? 0, false))} />
    {v.livre && <>
      <CampoNumero rotulo="Da esquerda da folha (mm)" valor={v.livre.x} min={-50} max={500} aoMudar={n => n !== null && executar(ajustarImagem({ livre: { ...v.livre!, x: n } }))} />
      <CampoNumero rotulo="Do alto da folha (mm)" valor={v.livre.y} min={-50} max={500} aoMudar={n => n !== null && executar(ajustarImagem({ livre: { ...v.livre!, y: n } }))} />
    </>}
    {!o.sozinha && <p className="tome-nota-painel">No meio de uma linha, a imagem acompanha o texto. Sozinha num parágrafo, ela ganha posição e quebra de texto.</p>}
    <p className="tome-nota-painel"><Icone nome="textoAlt" /> {o.alt ? "Texto alternativo: " + o.alt : "Sem texto alternativo"}</p>
  </details>
}
