import { useId } from "react"
import { LOGO_QUADRO, PEDRA, RACHADURA, RUNA } from "../compartilhado/logo"

/** A logo em recorte, na cor do texto em volta. Decorativa: o nome do app está sempre ao lado. */
export function Logo({ className, pequena = false }: { className?: string; pequena?: boolean }) {
  const mascara = "furos-" + useId().replace(/[^\w-]/g, "")
  // Até 32 px a rachadura vira ruído: a versão pequena fica sem ela, com a runa mais grossa (como no Codex).
  const furos = pequena ? [{ ...RUNA, largura: 40 }] : [...RACHADURA, RUNA]
  return <svg className={className} viewBox={`0 0 ${LOGO_QUADRO} ${LOGO_QUADRO}`} aria-hidden="true" focusable="false">
    <mask id={mascara} maskUnits="userSpaceOnUse" x="0" y="0" width={LOGO_QUADRO} height={LOGO_QUADRO}>
      <rect width={LOGO_QUADRO} height={LOGO_QUADRO} fill="#fff" />
      {furos.map(t => <path key={t.d} d={t.d} fill="none" stroke="#000" strokeWidth={t.largura} strokeLinecap="round" strokeLinejoin="round" />)}
    </mask>
    <path d={PEDRA} fill="currentColor" mask={`url(#${mascara})`} />
  </svg>
}
