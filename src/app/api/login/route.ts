import { NextRequest, NextResponse } from 'next/server'
import { COOKIE, DURACAO_S, criarSessao, modoAcesso, senhaConfere } from '@/lib/sessao'

// Freio simples contra tentativa e erro (por instância).
const tentativas = new Map<string, { n: number; ate: number }>()

export async function POST(req: NextRequest) {
  if (modoAcesso() !== 'senha') return NextResponse.json({ erro: 'Defina DASHBOARD_PASSWORD e AUTH_SECRET nas variáveis de ambiente.' }, { status: 503 })
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'local'
  const t = tentativas.get(ip)
  const ativa = t && t.ate > Date.now() ? t : null
  if (ativa && ativa.n >= 8) return NextResponse.json({ erro: 'Muitas tentativas. Espere 10 minutos.' }, { status: 429 })

  const corpo = await req.json().catch(() => null) as { senha?: unknown } | null
  if (typeof corpo?.senha !== 'string' || !(await senhaConfere(corpo.senha.trim()))) {
    if (tentativas.size > 5000) tentativas.clear()
    tentativas.set(ip, ativa ? { n: ativa.n + 1, ate: ativa.ate } : { n: 1, ate: Date.now() + 600_000 })
    return NextResponse.json({ erro: 'Senha incorreta.' }, { status: 401 })
  }
  tentativas.delete(ip)
  const res = NextResponse.json({ ok: true })
  res.cookies.set(COOKIE, await criarSessao(), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: DURACAO_S })
  return res
}
