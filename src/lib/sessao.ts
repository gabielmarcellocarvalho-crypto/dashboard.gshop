// Sessão por cookie assinado (HMAC). Sem banco: uma senha única protege o dash.
export const COOKIE = 'gs_sessao'
export const DURACAO_S = 60 * 60 * 24 * 14

const cod = new TextEncoder()
async function assinar(texto: string) {
  // A senha entra na chave: trocar a senha derruba as sessões antigas.
  const chave = await crypto.subtle.importKey('raw', cod.encode(`${process.env.AUTH_SECRET}|${process.env.DASHBOARD_PASSWORD}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', chave, cod.encode(texto))), b => b.toString(16).padStart(2, '0')).join('')
}
function iguais(a: string, b: string) {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}
export async function criarSessao() {
  const exp = String(Math.floor(Date.now() / 1000) + DURACAO_S)
  return `${exp}.${await assinar(exp)}`
}
export async function sessaoValida(valor: string | undefined) {
  const [exp, ass] = (valor ?? '').split('.')
  return Boolean(exp && ass && Number(exp) > Date.now() / 1000 && iguais(ass, await assinar(exp)))
}
export async function senhaConfere(tentativa: string) {
  const senha = (process.env.DASHBOARD_PASSWORD ?? '').trim()
  return Boolean(senha) && iguais(await assinar(`s:${tentativa}`), await assinar(`s:${senha}`))
}
export type Acesso = 'aberto' | 'senha' | 'bloqueado'
// Sem senha: liberado só em desenvolvimento. Em produção fica bloqueado (não vaza faturamento).
export function modoAcesso(): Acesso {
  const ok = Boolean((process.env.DASHBOARD_PASSWORD ?? '').trim() && (process.env.AUTH_SECRET ?? '').trim().length >= 16)
  return ok ? 'senha' : process.env.NODE_ENV === 'production' ? 'bloqueado' : 'aberto'
}
