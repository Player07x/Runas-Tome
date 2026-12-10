// Entrada do build: a interface pública (index.ts) mais o CSS, que o Vite separa em dist/tome.css. O CSS fica fora do
// index.ts para os tipos publicados não importarem um .css (quem usa o Tome importa "@runas/tome/estilo.css").
import "./editor/tome.css"
export * from "./index"
