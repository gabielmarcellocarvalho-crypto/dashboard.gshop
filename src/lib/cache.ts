import 'server-only'
import { env } from './env'
import { FalhaFonte } from './erros'

// Cache em memória por instância + deduplicação de chamadas simultâneas.
// As respostas cruas das APIs ficam guardadas; os filtros são aplicados por cima.
interface Item { dados: unknown; em: number }
const g = globalThis as unknown as { __gsCache?: Map<string, Item>; __gsVoo?: Map<string, Promise<unknown>> }
const guardado = (g.__gsCache ??= new Map())
const emVoo = (g.__gsVoo ??= new Map())
const MIN_REFRESH_MS = 30_000 // "Atualizar" clicado em sequência não estoura o limite das APIs
const MAX_ITENS = 400
const RESERVA_MS = 2 * 3600_000 // limite da API estourado: melhor o último dado (com o horário dele) do que erro

export interface Com<T> { dados: T; em: number }

export async function comCache<T>(chave: string, buscar: () => Promise<T>, forcar = false, ttl = env.cacheMs): Promise<Com<T>> {
  const achado = guardado.get(chave) as Item | undefined
  const idade = achado ? Date.now() - achado.em : Infinity
  if (achado && idade < (forcar ? MIN_REFRESH_MS : ttl)) return achado as Com<T>

  const voando = emVoo.get(chave) as Promise<Com<T>> | undefined
  if (voando) return voando

  const p = buscar()
    .then(dados => {
      const item = { dados, em: Date.now() }
      if (guardado.size >= MAX_ITENS) guardado.delete(guardado.keys().next().value as string)
      guardado.set(chave, item)
      return item
    })
    .catch(e => {
      if (achado && idade < RESERVA_MS && e instanceof FalhaFonte && e.codigo === 'limite') return achado as Com<T>
      throw e
    })
    .finally(() => emVoo.delete(chave))
  emVoo.set(chave, p)
  return p
}
