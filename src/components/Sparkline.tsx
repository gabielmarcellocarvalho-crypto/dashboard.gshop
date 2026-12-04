'use client'
import { useId } from 'react'

// Interpolação cúbica monótona: a curva nunca passa do valor real.
function curva(p: [number, number][]) {
  const n = p.length
  const dx: number[] = []
  const inc: number[] = []
  for (let i = 0; i < n - 1; i++) {
    dx.push(p[i + 1][0] - p[i][0])
    inc.push((p[i + 1][1] - p[i][1]) / (dx[i] || 1))
  }
  const m = [inc[0]]
  for (let i = 1; i < n - 1; i++) {
    m.push(inc[i - 1] * inc[i] <= 0 ? 0 : (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / inc[i - 1] + (dx[i] + 2 * dx[i - 1]) / inc[i]))
  }
  m.push(inc[n - 2])
  let d = `M ${p[0][0].toFixed(2)} ${p[0][1].toFixed(2)}`
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3
    d += ` C ${(p[i][0] + h).toFixed(2)} ${(p[i][1] + m[i] * h).toFixed(2)}, ${(p[i + 1][0] - h).toFixed(2)} ${(p[i + 1][1] - m[i + 1] * h).toFixed(2)}, ${p[i + 1][0].toFixed(2)} ${p[i + 1][1].toFixed(2)}`
  }
  return d
}

const L = 100
const A = 36

/** Tendência diária dentro do card. Decorativa: o número e a variação já dizem o valor. */
export default function Sparkline({ valores, tom }: { valores: (number | null)[]; tom: 'up' | 'dn' | 'nt' }) {
  const id = useId()
  const v = valores.flatMap((x, i) => (x === null || !Number.isFinite(x) ? [] : [[i, x] as const]))
  if (v.length < 2) return null
  const min = Math.min(...v.map(x => x[1]))
  const max = Math.max(...v.map(x => x[1]))
  const fim = valores.length - 1
  const pts = v.map(([i, x]): [number, number] => [(i / fim) * L, A - 4 - (max === min ? 0.5 : (x - min) / (max - min)) * (A - 9)])
  const d = curva(pts)
  const ult = pts[pts.length - 1]
  return (
    <div className="spark" aria-hidden>
      <svg viewBox={`0 0 ${L} ${A}`} preserveAspectRatio="none">
        <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".13" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient></defs>
        <path d={`${d} L ${ult[0]} ${A} L ${pts[0][0]} ${A} Z`} fill={`url(#${id})`} />
        <path d={d} fill="none" stroke="#8a8a8a" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <i className={tom} style={{ left: `${ult[0]}%`, top: `${(ult[1] / A) * 100}%` }} />
    </div>
  )
}
