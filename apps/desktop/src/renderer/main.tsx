// As fontes livres (OFL) dos temas do Tome, dentro do app: nada vem da rede.
import "@fontsource/eb-garamond/latin-400.css"
import "@fontsource/eb-garamond/latin-400-italic.css"
import "@fontsource/eb-garamond/latin-700.css"
import "@fontsource/eb-garamond/latin-700-italic.css"
import "@fontsource/cinzel/latin-400.css"
import "@fontsource/cinzel/latin-700.css"
import "@fontsource/geist/latin-400.css"
import "@fontsource/geist/latin-600.css"
import "@fontsource/source-serif-4/latin-400.css"
import "@fontsource/source-serif-4/latin-400-italic.css"
import "@fontsource/source-serif-4/latin-700.css"
import "@fontsource/atkinson-hyperlegible-next/latin-400.css"
import "@fontsource/atkinson-hyperlegible-next/latin-700.css"
import "@runas/tome/estilo.css"
import "./app.css"
import { createRoot } from "react-dom/client"
import { App } from "./App"

// Sem StrictMode: abrir o livro inicial e registrar o "salvar e fechar" são pedidos ao processo principal que não
// podem acontecer duas vezes.
// O motor mede o texto no canvas: as fontes precisam estar prontas antes de o primeiro livro abrir.
const FONTES = ['400 16px "EB Garamond"', 'italic 400 16px "EB Garamond"', '700 16px "EB Garamond"', '700 16px "Cinzel"', '400 16px "Cinzel"',
  '400 16px "Geist"', '400 16px "Source Serif 4"', '400 16px "Atkinson Hyperlegible Next"']

void Promise.allSettled(FONTES.map(f => document.fonts.load(f))).then(() => {
  createRoot(document.getElementById("raiz")!).render(<App />)
})
