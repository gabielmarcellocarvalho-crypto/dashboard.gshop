// Datas sempre como 'AAAA-MM-DD' no fuso da loja. Nunca usar toISOString() de "agora".
export const FUSO = 'America/Sao_Paulo'
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' })

export const hojeSP = () => fmt.format(new Date())
export const diaSP = (iso: string) => fmt.format(new Date(iso.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')))
const utc = (d: string) => Date.parse(`${d}T00:00:00Z`)
export const somarDias = (d: string, n: number) => new Date(utc(d) + n * 86_400_000).toISOString().slice(0, 10)
export const diasEntre = (de: string, ate: string) => Math.round((utc(ate) - utc(de)) / 86_400_000) + 1
export const listaDias = (de: string, ate: string) =>
  Array.from({ length: Math.max(0, diasEntre(de, ate)) }, (_, i) => somarDias(de, i))
export function periodoAnterior(de: string, ate: string) {
  const n = diasEntre(de, ate)
  return { deAnt: somarDias(de, -n), ateAnt: somarDias(de, -1) }
}
export const ehData = (s: string | null | undefined): s is string =>
  Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(utc(s)) && new Date(utc(s)).toISOString().startsWith(s))
export const periodoPadrao = () => { const h = hojeSP(); return { de: somarDias(h, -30), ate: somarDias(h, -1) } }
export const br = (d: string) => d.split('-').reverse().join('/')
export const brCurto = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`
