'use client'
import { useEffect, useRef, useState } from 'react'
import { DayPicker, type DateRange } from 'react-day-picker'
import { ptBR } from 'react-day-picker/locale'
import 'react-day-picker/style.css'
import { usePeriodo } from '@/hooks/periodo'
import { br, hojeSP, periodoAnterior, somarDias } from '@/lib/datas'

// O calendário trabalha com Date local; o resto do dash, com 'AAAA-MM-DD' no fuso da loja.
const paraDate = (s: string) => new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8)))
const paraTexto = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function presets(): [string, string, string][] {
  const h = hojeSP()
  const ontem = somarDias(h, -1)
  const ini = `${h.slice(0, 8)}01`
  const fimPassado = somarDias(ini, -1)
  return [
    ['Hoje', h, h], ['Ontem', ontem, ontem],
    ['Últimos 7 dias', somarDias(h, -7), ontem], ['Últimos 14 dias', somarDias(h, -14), ontem], ['Últimos 30 dias', somarDias(h, -30), ontem],
    ['Este mês', ini, h], ['Mês passado', `${fimPassado.slice(0, 8)}01`, fimPassado],
  ]
}

export default function SeletorPeriodo() {
  const { de, ate, definir } = usePeriodo()
  const [aberto, setAberto] = useState(false)
  const [faixa, setFaixa] = useState<DateRange | undefined>()
  const [meses, setMeses] = useState(2)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setFaixa({ from: paraDate(de), to: paraDate(ate) })
    setMeses(window.matchMedia('(min-width: 900px)').matches ? 2 : 1)
  }, [de, ate, aberto])
  useEffect(() => {
    if (!aberto) return
    const fora = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setAberto(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberto(false) }
    document.addEventListener('mousedown', fora)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc) }
  }, [aberto])

  const aplicar = (x: string, y: string) => { definir(x, y); setAberto(false) }
  // Um clique só vale como um dia.
  const d = faixa?.from ? paraTexto(faixa.from) : null
  const a = faixa?.to ? paraTexto(faixa.to) : d
  const ant = d && a ? periodoAnterior(d, a) : null
  const hoje = paraDate(hojeSP())
  const fim = paraDate(ate)

  return (
    <div ref={ref} className="per">
      <button className="date-range" aria-expanded={aberto} aria-haspopup="dialog" onClick={() => setAberto(v => !v)}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><rect x="1" y="2" width="10" height="9" rx="1.5" /><path d="M4 1v2M8 1v2M1 5h10" /></svg>
        <strong>{br(de)}</strong> a <strong>{br(ate)}</strong>
      </button>
      {aberto && (
        <div className="per-pop" role="dialog" aria-label="Escolher período">
          <div className="per-pre">
            {presets().map(([n, x, y]) => <button key={n} className={x === de && y === ate ? 'on' : ''} onClick={() => aplicar(x, y)}>{n}</button>)}
          </div>
          <div className="per-form">
            <DayPicker key={`${de}${ate}${meses}`} mode="range" locale={ptBR} numberOfMonths={meses} selected={faixa} onSelect={setFaixa} resetOnSelect
              defaultMonth={meses === 2 ? new Date(fim.getFullYear(), fim.getMonth() - 1, 1) : fim} today={hoje} disabled={{ after: hoje }} endMonth={hoje} />
            <div className="per-pe">
              <p aria-live="polite">{d && a && ant ? <><strong>{br(d)}{a !== d && ` a ${br(a)}`}</strong>Compara com {br(ant.deAnt)} a {br(ant.ateAnt)}</> : 'Escolha o primeiro e o último dia.'}</p>
              <button className="btn-upd" disabled={!d || !a} onClick={() => { if (d && a) aplicar(d, a) }}>Aplicar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
