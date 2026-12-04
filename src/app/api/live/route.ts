import type { NextRequest } from 'next/server'
import { painelLive } from '@/lib/live'
import { pediuAtualizar, responder } from '@/lib/rota'

export const maxDuration = 60

export const GET = (req: NextRequest) => responder(() => painelLive(pediuAtualizar(req), req.nextUrl.searchParams.get('simular') === '1'))
