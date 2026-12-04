import type { NextRequest } from 'next/server'
import { topCriativos } from '@/lib/meta'
import { filtroMeta, lerPeriodo, responder } from '@/lib/rota'

export const maxDuration = 60

export const GET = (req: NextRequest) => responder(async () => {
  const { de, ate, forcar } = lerPeriodo(req)
  return topCriativos(de, ate, filtroMeta(req), forcar)
})
