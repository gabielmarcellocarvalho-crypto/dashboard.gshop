import type { NextRequest } from 'next/server'
import { campanhasHoje } from '@/lib/meta'
import { filtroMeta, pediuAtualizar, responder } from '@/lib/rota'

export const maxDuration = 60

export const GET = (req: NextRequest) => responder(() => campanhasHoje(filtroMeta(req), pediuAtualizar(req)))
