import { NextRequest, NextResponse } from 'next/server'
import { COOKIE, modoAcesso, sessaoValida } from '@/lib/sessao'

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl
  if (pathname === '/login' || pathname === '/api/login') return NextResponse.next()
  const modo = modoAcesso()
  if (modo === 'aberto') return NextResponse.next()
  if (modo === 'senha' && (await sessaoValida(req.cookies.get(COOKIE)?.value))) return NextResponse.next()
  if (pathname.startsWith('/api/')) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo.', codigo: 'permissao' }, { status: 401 })
  return NextResponse.redirect(new URL('/login', req.url))
}

export const config = { matcher: ['/((?!_next/static|_next/image|logo-gshop\\.png|icon\\.png|favicon\\.ico).*)'] }
