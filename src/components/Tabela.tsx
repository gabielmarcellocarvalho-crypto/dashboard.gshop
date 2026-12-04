'use client'
import { useMemo, useState, type ReactNode } from 'react'

export interface Coluna<T> { id: string; nome: string; valor?: (l: T) => number | string | null; celula: (l: T) => ReactNode; texto?: boolean }

export default function Tabela<T>({ linhas, colunas, chave, ordem, limite, rotulo }: {
  linhas: T[]; colunas: Coluna<T>[]; chave: (l: T) => string; ordem: { id: string; desc: boolean }; limite?: number; rotulo: string
}) {
  const [o, setO] = useState(ordem)
  const [tudo, setTudo] = useState(false)
  const ord = useMemo(() => {
    const f = colunas.find(c => c.id === o.id)?.valor
    if (!f) return linhas
    return [...linhas].sort((a, b) => {
      const x = f(a), y = f(b)
      if (x === null) return 1 // sem valor sempre no fim
      if (y === null) return -1
      const r = typeof x === 'string' ? x.localeCompare(String(y), 'pt-BR') : x - Number(y)
      return o.desc ? -r : r
    })
  }, [linhas, colunas, o])
  const vis = limite && !tudo ? ord.slice(0, limite) : ord

  return (
    <>
      <div className="rolagem" tabIndex={0} role="region" aria-label={rotulo}>
        <table className="ctable">
          <thead><tr>{colunas.map(c => (
            <th key={c.id} className={c.texto ? 'tx' : ''} aria-sort={o.id === c.id ? (o.desc ? 'descending' : 'ascending') : undefined}>
              {c.valor ? <button onClick={() => setO({ id: c.id, desc: o.id === c.id ? !o.desc : !c.texto })}>{c.nome}<i aria-hidden>{o.id === c.id ? (o.desc ? '↓' : '↑') : '↕'}</i></button> : c.nome}
            </th>
          ))}</tr></thead>
          <tbody>{vis.map(l => <tr key={chave(l)}>{colunas.map(c => <td key={c.id} className={c.texto ? 'tx' : ''}>{c.celula(l)}</td>)}</tr>)}</tbody>
        </table>
      </div>
      {limite && ord.length > limite && <button className="mais" onClick={() => setTudo(v => !v)}>{tudo ? 'Mostrar menos' : `Mostrar todas (${ord.length})`}</button>}
    </>
  )
}
