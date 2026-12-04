const nf = (o: Intl.NumberFormatOptions) => new Intl.NumberFormat('pt-BR', o)
const BRL2 = nf({ style: 'currency', currency: 'BRL' })
const BRL0 = nf({ style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
const INT = nf({ maximumFractionDigits: 0 })
const D1 = nf({ minimumFractionDigits: 1, maximumFractionDigits: 1 })
const D2 = nf({ minimumFractionDigits: 2, maximumFractionDigits: 2 })

type N = number | null | undefined
const ou = (v: N, f: (x: number) => string) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : f(v))
export const brl = (v: N) => ou(v, x => BRL2.format(x))
export const brl0 = (v: N) => ou(v, x => BRL0.format(x))
export const int = (v: N) => ou(v, x => INT.format(x))
export const dec = (v: N) => ou(v, x => D2.format(x))
export const vezes = (v: N) => ou(v, x => `${D2.format(x)}x`)
export const perc = (v: N) => ou(v, x => `${D1.format(x)}%`)
export const perc2 = (v: N) => ou(v, x => `${D2.format(x)}%`)
export const eixoBrl = (v: number) => (Math.abs(v) >= 1000 ? `R$ ${nf({ maximumFractionDigits: 1 }).format(v / 1000)} mil` : `R$ ${INT.format(v)}`)
export const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
export function variacao(atual: N, anterior: N): number | null {
  if (atual === null || atual === undefined || anterior === null || anterior === undefined || anterior === 0) return null
  return ((atual - anterior) / Math.abs(anterior)) * 100
}
