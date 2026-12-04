'use client'
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { ehData, hojeSP, periodoAnterior, periodoPadrao } from '@/lib/datas'

interface Ctx {
  de: string; ate: string; deAnt: string; ateAnt: string
  definir: (de: string, ate: string) => void
  versao: number; atualizar: () => void
  carimbo: string | null; setCarimbo: (s: string | null) => void
  demo: boolean; setDemo: (b: boolean) => void
}
const Contexto = createContext<Ctx | null>(null)

export function PeriodoProvider({ children }: { children: ReactNode }) {
  const sp = useSearchParams()
  const router = useRouter()
  const path = usePathname()
  const [versao, setVersao] = useState(0)
  const [carimbo, setCarimbo] = useState<string | null>(null)
  const [demo, setDemo] = useState(false)
  const a = sp.get('de')
  const b = sp.get('ate')
  const { de, ate } = useMemo(() => {
    if (ehData(a) && ehData(b) && a <= b) { const h = hojeSP(); return { de: a > h ? h : a, ate: b > h ? h : b } }
    return periodoPadrao()
  }, [a, b])
  // O período fica na URL: dá para compartilhar o link e ele vale nas duas telas.
  const definir = useCallback((d: string, t: string) => router.replace(`${path}?de=${d}&ate=${t}`, { scroll: false }), [router, path])
  const atualizar = useCallback(() => setVersao(v => v + 1), [])
  const valor = useMemo(() => ({ de, ate, ...periodoAnterior(de, ate), definir, versao, atualizar, carimbo, setCarimbo, demo, setDemo }), [de, ate, definir, versao, atualizar, carimbo, demo])
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>
}
export const usePeriodo = () => {
  const c = useContext(Contexto)
  if (!c) throw new Error('usePeriodo fora do PeriodoProvider')
  return c
}
