import type { ErroApi } from './types'

export class FalhaFonte extends Error {
  constructor(public codigo: ErroApi['codigo'], msg: string) { super(msg) }
}
