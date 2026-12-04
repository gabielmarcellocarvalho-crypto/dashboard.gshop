import type { NextRequest } from 'next/server'
import { painelGA4 } from '@/lib/ga4'
import { lerPeriodo, responder } from '@/lib/rota'

export const maxDuration = 60

export const GET = (req: NextRequest) => responder(() => {
  const { de, ate, forcar } = lerPeriodo(req)
  return painelGA4(de, ate, forcar, req.nextUrl.searchParams.get('simular') === '1')
})
