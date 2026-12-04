import type { NextRequest } from 'next/server'
import { gaAgora } from '@/lib/ga4'
import { pediuAtualizar, responder } from '@/lib/rota'

export const maxDuration = 30

export const GET = (req: NextRequest) => responder(() => gaAgora(pediuAtualizar(req), req.nextUrl.searchParams.get('simular') === '1'))
