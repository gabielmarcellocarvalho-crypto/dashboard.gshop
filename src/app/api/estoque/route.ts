import type { NextRequest } from 'next/server'
import { painelEstoque } from '@/lib/nuvemshop'
import { pediuAtualizar, responder } from '@/lib/rota'

export const maxDuration = 60

export const GET = (req: NextRequest) => responder(() => painelEstoque(pediuAtualizar(req)))
