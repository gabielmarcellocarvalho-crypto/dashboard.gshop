import 'server-only'
import { NextRequest, NextResponse } from 'next/server'
import { diasEntre, ehData, hojeSP, periodoPadrao } from './datas'
import { FalhaFonte } from './erros'
import { env } from './env'

const MAX_DIAS = 186

export function lerPeriodo(req: NextRequest) {
  const q = req.nextUrl.searchParams
  let { de, ate } = periodoPadrao()
  const a = q.get('de'), b = q.get('ate')
  if (ehData(a) && ehData(b) && a <= b) { de = a; ate = b > hojeSP() ? hojeSP() : b }
  if (de > ate) de = ate
  if (diasEntre(de, ate) > MAX_DIAS) throw new FalhaFonte('api', `Escolha um período de até ${MAX_DIAS} dias.`)
  return { de, ate, forcar: q.get('atualizar') === '1' }
}

export async function responder(fn: () => Promise<object>) {
  try {
    return NextResponse.json(await fn(), { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (e) {
    const falha = e instanceof FalhaFonte ? e : new FalhaFonte('api', 'Falha inesperada ao montar os dados.')
    // Nunca deixar um token escapar em log ou resposta.
    const esconder = (s: string) => [env.metaToken, env.nuvemToken, env.gaChave].filter(Boolean).reduce((t, k) => t.split(k).join('***'), s)
    if (falha.codigo !== 'nao_configurado') console.error('[api]', esconder(e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e)))
    return NextResponse.json({ erro: esconder(falha.message), codigo: falha.codigo },
      { status: falha.codigo === 'nao_configurado' ? 424 : 502, headers: { 'Cache-Control': 'no-store' } })
  }
}

export const pediuAtualizar = (req: NextRequest) => req.nextUrl.searchParams.get('atualizar') === '1'

export function filtroMeta(req: NextRequest) {
  const q = req.nextUrl.searchParams
  return { conta: q.get('conta') || undefined, campanha: q.get('campanha') || undefined }
}
