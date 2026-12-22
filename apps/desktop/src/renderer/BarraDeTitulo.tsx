import { useState } from "react"
import type { BarraDaJanela } from "../compartilhado/janela"

/** O quadro da tela Início: botões da janela na barra do app (como no Word) ou a barra de título do sistema. */
export function BarraDeTitulo({ barra }: { barra: BarraDaJanela }) {
  const ponte = window.tome.janela
  const [preferida, setPreferida] = useState(barra.preferida)
  const [aviso, setAviso] = useState("")
  // Num sistema sem barra própria (só Linux e Windows têm), não há o que escolher.
  if (barra.modo === "sistema" && barra.preferida === "app") return null
  const atual = barra.modo === "sistema" ? "sistema" : "app"
  async function escolher(nova: "app" | "sistema") {
    setPreferida(nova)
    setAviso("")
    try { await ponte.escolher(nova) } catch { setAviso("Não foi possível guardar a escolha.") }
  }
  async function reabrir() {
    if (!await ponte.reabrir()) setAviso("Salve ou feche os livros com mudanças antes de reabrir.")
  }
  const tema = barra.modo === "propria"
    ? barra.imagens ? `Os botões seguem o tema ${barra.tema} do sistema.` : "Este tema do sistema não tem imagens próprias para os botões: o Tome usa os dele."
    : null
  return <section className="app-atualizacoes" aria-labelledby="barra-titulo">
    <h2 id="barra-titulo">Barra de título</h2>
    <fieldset className="app-escolha">
      <legend className="app-oculto">Onde ficam os botões da janela</legend>
      <label className="app-opcao">
        <input type="radio" name="barra" checked={preferida === "app"} onChange={() => void escolher("app")} />
        <span>Botões na barra do livro<span className="app-suave">Como no Word: sem a barra do sistema, sobra mais espaço para a página.</span></span>
      </label>
      <label className="app-opcao">
        <input type="radio" name="barra" checked={preferida === "sistema"} onChange={() => void escolher("sistema")} />
        <span>Barra de título do sistema<span className="app-suave">Para quando a barra do app não combinar com o seu ambiente.</span></span>
      </label>
    </fieldset>
    {tema && preferida === "app" && <p className="app-suave app-nota">{tema}</p>}
    {preferida !== atual && <div className="app-andamento" role="status">
      <span>A escolha vale quando o Tome abrir de novo.</span>
      <div className="app-acoes"><button type="button" onClick={() => void reabrir()}>Reabrir agora</button></div>
    </div>}
    {aviso && <p className="app-aviso" role="alert">{aviso}</p>}
  </section>
}
