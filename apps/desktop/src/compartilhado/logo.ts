/**
 * A logo do Runas-Tome: a pedra em recorte da logo do Runas-Codex, com a runa ᛟ (Othala) e a rachadura vazadas, a
 * rachadura do lado direito (a do Codex fica à esquerda) e o amarelo do app no lugar do ciano. Uma geometria só, num
 * quadro de 512, para a interface (`Logo.tsx`) e o ícone do sistema (`build/icon.svg`, `scripts/gerar-icone.cjs`).
 */
export const LOGO_QUADRO = 512
export const LOGO_AMARELO = "#f2b632"
/** O mesmo grafite do fundo do ícone do Codex. */
export const LOGO_FUNDO = "#11131a"

/** A pedra, com os cantos arredondados (os mesmos pontos da logo do Codex). */
export const PEDRA = "M149.39 112.42 Q162 92 184.87 84.71 L277.13 55.29 Q300 48 319.9 61.42 L363.1 90.58 Q383 104 385.91 127.82 " +
  "L403.09 268.18 Q406 292 395.33 313.5 L343.67 417.5 Q333 439 309.16 441.73 L225.84 451.27 Q202 454 188.89 433.89 " +
  "L127.11 339.11 Q114 319 113.67 295 L112.33 197 Q112 173 124.61 152.58 Z"
/** Othala: o losango de cima e as duas pernas que se cruzam embaixo, num traço só. */
export const RUNA = { d: "M197.2 362 L314 216 L258 146 L202 216 L318.8 362", largura: 32 }
/** A rachadura entra pela borda de cima, à direita, e afina descendo. */
export const RACHADURA = [
  { d: "M336 66 L356 140", largura: 13 },
  { d: "M356 140 L346 196", largura: 8 },
  { d: "M346 196 L360 240", largura: 4 },
] as const

/** O SVG do ícone do sistema: a pedra amarela num quadrado arredondado grafite. */
export function iconeSvg(): string {
  const furos = [...RACHADURA, RUNA].map(t => `<path d="${t.d}" fill="none" stroke="#000" stroke-width="${t.largura}" stroke-linecap="round" stroke-linejoin="round"/>`).join("")
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LOGO_QUADRO} ${LOGO_QUADRO}">` +
    `<mask id="furos" maskUnits="userSpaceOnUse" x="0" y="0" width="${LOGO_QUADRO}" height="${LOGO_QUADRO}"><rect width="${LOGO_QUADRO}" height="${LOGO_QUADRO}" fill="#fff"/>${furos}</mask>` +
    `<rect x="24" y="24" width="464" height="464" rx="102" fill="${LOGO_FUNDO}"/>` +
    `<path d="${PEDRA}" fill="${LOGO_AMARELO}" mask="url(#furos)"/></svg>\n`
}
