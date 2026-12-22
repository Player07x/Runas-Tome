import { useEffect, useState, type ReactNode } from "react"
import type { BarraDaJanela, BotaoDaJanela } from "../compartilhado/janela"

const ponte = () => window.tome.janela

/** O estado da barra desta janela: o modo já no primeiro quadro; os botões, o tema e o foco chegam do processo principal. */
export function useBarra(): BarraDaJanela | null {
  const [barra, setBarra] = useState<BarraDaJanela | null>(null)
  useEffect(() => {
    let vivo = true
    void ponte().estado().then(b => { if (vivo) setBarra(b) })
    const parar = ponte().aoMudar(setBarra)
    return () => { vivo = false; parar() }
  }, [])
  return barra
}

const ROTULOS: Record<BotaoDaJanela, string> = { minimizar: "Minimizar", maximizar: "Maximizar", fechar: "Fechar" }

/** Os desenhos do app para quando o tema não tem imagens (Adwaita, Yaru, KDE): traço de 1,5 numa grade de 16. */
function Desenho({ botao, maximizada }: { botao: BotaoDaJanela; maximizada: boolean }) {
  const d = botao === "minimizar" ? "M4 8.5h8"
    : botao === "fechar" ? "M4.5 4.5l7 7M11.5 4.5l-7 7"
    : maximizada ? "M4 6h6v6H4zM6 6V4h6v6h-2" : "M4 4h8v8H4z"
  return <svg className="app-janela-desenho" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d={d} /></svg>
}

function Botao({ botao, barra }: { botao: BotaoDaJanela; barra: BarraDaJanela }) {
  const rotulo = botao === "maximizar" && barra.maximizada ? "Restaurar" : ROTULOS[botao]
  const imagens = barra.imagens?.[botao]
  // Fora da tela de toque o botão do sistema não entra no Tab (o teclado tem Alt+F4, Super+↑…); o leitor de tela acha.
  return <button type="button" className="app-janela-botao" data-botao={botao} aria-label={rotulo} title={rotulo} tabIndex={-1}
    onClick={() => ponte().botao(botao)} onDoubleClick={e => e.stopPropagation()}>
    {imagens ? <>
      {/* Uma imagem por estado, trocadas pelo CSS: sem piscar ao passar o mouse. */}
      <img className="app-janela-imagem" data-estado="normal" src={imagens.normal} alt="" draggable={false} />
      {imagens.desfocado && <img className="app-janela-imagem" data-estado="desfocado" src={imagens.desfocado} alt="" draggable={false} />}
      {imagens.passando && <img className="app-janela-imagem" data-estado="passando" src={imagens.passando} alt="" draggable={false} />}
      {imagens.pressionado && <img className="app-janela-imagem" data-estado="pressionado" src={imagens.pressionado} alt="" draggable={false} />}
    </> : <Desenho botao={botao} maximizada={barra.maximizada} />}
  </button>
}

/**
 * Os botões de um lado da barra. No Windows, o próprio sistema desenha os botões por cima do canto: o lado do fim só
 * guarda o espaço deles (a largura vem das variáveis `titlebar-area-*` do Chromium).
 */
export function BotoesDaJanela({ barra, lado }: { barra: BarraDaJanela | null; lado: "inicio" | "fim" }): ReactNode {
  const modo = barra?.modo ?? ponte().modo
  if (modo === "sobreposta") return lado === "fim" ? <span className="app-janela-sobreposta" aria-hidden="true" /> : null
  if (modo !== "propria" || !barra) return null
  const botoes = barra[lado]
  if (!botoes.length) return null
  return <div className="app-janela-botoes" role="group" aria-label="Janela" data-lado={lado}
    data-tema={barra.imagens ? "imagens" : "desenho"} data-focada={barra.focada ? "" : undefined}>
    {botoes.map(b => <Botao key={b} botao={b} barra={barra} />)}
  </div>
}

/** A faixa do alto das telas sem barra do livro (Início, Abrindo…): arrasta a janela e leva os botões. */
export function FaixaDaJanela({ barra }: { barra: BarraDaJanela | null }) {
  if ((barra?.modo ?? ponte().modo) === "sistema") return null
  return <header className="app-faixa-janela">
    <BotoesDaJanela barra={barra} lado="inicio" />
    <span className="app-faixa-vao" />
    <BotoesDaJanela barra={barra} lado="fim" />
  </header>
}
