import type { NextRequest } from 'next/server'
import { painelLoja } from '@/lib/nuvemshop'
import { lerPeriodo, responder } from '@/lib/rota'

export const maxDuration = 60

export const GET = (req: NextRequest) => responder(async () => {
  const { de, ate, forcar } = lerPeriodo(req)
  return painelLoja(de, ate, req.nextUrl.searchParams.get('marca') || undefined, forcar)
})
