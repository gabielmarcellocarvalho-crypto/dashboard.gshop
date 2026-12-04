'use client'
import { useEffect, useRef, useState } from 'react'
import type { ErroApi } from '@/lib/types'

// Busca na rota interna. Mantém o resultado anterior na tela enquanto recarrega.
export function useApi<T>(url: string | null, versao = 0) {
  const [dados, setDados] = useState<T | null>(null)
  const [erro, setErro] = useState<ErroApi | null>(null)
  const [carregando, setCarregando] = useState(true)
  const ultima = useRef(versao)

  useEffect(() => {
    if (!url) return
    const ctrl = new AbortController()
    const forcar = versao !== ultima.current
    setCarregando(true)
    fetch(forcar ? `${url}${url.includes('?') ? '&' : '?'}atualizar=1` : url, { signal: ctrl.signal })
      .then(async r => {
        if (r.status === 401) { window.location.assign('/login'); return }
        const j = await r.json()
        if (!r.ok) { setErro(j as ErroApi); setDados(null) } else { setDados(j as T); setErro(null) }
        ultima.current = versao
        setCarregando(false)
      })
      .catch(e => {
        if ((e as Error).name === 'AbortError') return
        setErro({ erro: 'Não foi possível falar com o servidor do dash.', codigo: 'api' })
        setCarregando(false)
      })
    return () => ctrl.abort()
  }, [url, versao])

  return { dados, erro, carregando }
}
