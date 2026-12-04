'use client'
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Chart, registerables, type ChartDataset, type Plugin, type ScriptableContext } from 'chart.js'
import { brCurto, br } from '@/lib/datas'
import { Secao, Variacao, Vazio } from './ui'

Chart.register(...registerables)

// Cor segue a fonte, sempre: azul = Meta, branco = loja (G Shop), laranja = investimento. Cinza tracejado = período anterior.
export const COR = { invest: '#d9702f', meta: '#338ced', loja: '#f4f4f4', pedidos: '#9a6cf0', fantasma: '#8a8a8a', organico: '#f4f4f4', metaPago: '#338ced', instagram: '#e24d8b', outros: '#6f6f6f', ga4: '#f29d38' }

export interface Serie {
  nome: string; dados: (number | null)[]; cor: string; eixo: 'esq' | 'dir'; fmt: (v: number) => string
  area?: boolean // degradê até a base
  preencherAte?: number // pinta a diferença até outra série
  anterior?: string[] // dias do período anterior: linha tracejada, alinhada por posição
}
interface Eixo { titulo: string; fmt: (v: number) => string }
export interface Eixos { esq: Eixo; dir?: Eixo }
export interface Rodape { texto: string; tom: 'up' | 'dn' | 'nt' }
interface Props { dias: string[]; series: Serie[]; eixos: Eixos; alt: string; rodape?: (i: number) => Rodape | null; altura?: number }

const transp = (hex: string, a: number) => hex + Math.round(a * 255).toString(16).padStart(2, '0')

const mira: Plugin = {
  id: 'mira',
  beforeDatasetsDraw(c) {
    const x = c.getActiveElements()[0]?.element.x
    if (x === undefined) return
    const { top, bottom } = c.chartArea
    c.ctx.save()
    c.ctx.strokeStyle = '#4a4a4a'
    c.ctx.lineWidth = 1
    c.ctx.beginPath()
    c.ctx.moveTo(x, top)
    c.ctx.lineTo(x, bottom)
    c.ctx.stroke()
    c.ctx.restore()
  },
}

export default function Grafico({ dias, series, eixos, alt, rodape, altura = 280 }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const chartRef = useRef<Chart | null>(null)
  const [dica, setDica] = useState<{ i: number; x: number; w: number } | null>(null)

  useEffect(() => {
    if (!ref.current) return
    const fam = getComputedStyle(document.body).fontFamily
    const largo = ref.current.clientWidth > 520 // no celular o título do eixo rouba espaço; a legenda já diz
    const eixo = (pos: 'left' | 'right', e: Eixo) => ({
      position: pos, beginAtZero: true, border: { display: false, dash: [2, 4] },
      grid: { color: '#262626', drawOnChartArea: pos === 'left', drawTicks: false },
      title: { display: largo, text: e.titulo, color: '#8c8c8c', font: { size: 11, family: fam } },
      ticks: { color: '#8c8c8c', padding: 8, maxTicksLimit: 5, font: { size: 11, family: fam }, callback: (v: string | number) => e.fmt(Number(v)) },
    })
    const datasets = series.map((s): ChartDataset<'line'> => ({
          label: s.nome, data: s.dados, borderColor: s.cor, yAxisID: s.eixo, order: s.anterior ? 2 : 1,
          borderWidth: s.anterior ? 1.5 : 2, borderDash: s.anterior ? [4, 4] : [], borderCapStyle: 'round', borderJoinStyle: 'round',
          cubicInterpolationMode: 'monotone', spanGaps: true, // monótona: a curva não passa do valor real
          pointRadius: s.dados.filter(x => x !== null).length === 1 ? 4 : 0, pointHoverRadius: s.anterior ? 4 : 5, pointHoverBorderWidth: 2, pointBackgroundColor: s.cor,
          pointHoverBackgroundColor: s.anterior ? '#121212' : s.cor, pointHoverBorderColor: s.anterior ? s.cor : '#121212',
          backgroundColor: s.area ? (c: ScriptableContext<'line'>) => {
            const a = c.chart.chartArea
            if (!a) return 'transparent'
            const g = c.chart.ctx.createLinearGradient(0, a.top, 0, a.bottom)
            g.addColorStop(0, transp(s.cor, 0.22))
            g.addColorStop(1, transp(s.cor, 0))
            return g
          } : s.cor,
          fill: s.preencherAte !== undefined ? { target: s.preencherAte, above: 'rgba(255,255,255,.10)', below: 'rgba(220,60,61,.35)' } : s.area ? 'origin' : false,
        }))
    const chart = new Chart(ref.current, {
      type: 'line', data: { labels: dias, datasets }, plugins: [mira],
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            enabled: false,
            external: ({ chart: c, tooltip: t }) => {
              const i = t.dataPoints?.[0]?.dataIndex
              setDica(t.opacity === 0 || i === undefined ? null : { i, x: t.caretX, w: c.width })
            },
          },
        },
        scales: {
          x: { grid: { display: false }, border: { color: '#333' }, ticks: { color: '#8c8c8c', maxRotation: 0, autoSkipPadding: 16, font: { size: 11, family: fam }, callback: (_, i) => brCurto(dias[i]) } },
          esq: eixo('left', eixos.esq), ...(eixos.dir ? { dir: eixo('right', eixos.dir) } : {}),
        },
      },
    })
    chartRef.current = chart
    return () => { chart.destroy(); chartRef.current = null; setDica(null) }
  }, [dias, series, eixos])

  const marcar = (i: number | null) => {
    const c = chartRef.current
    if (!c) return
    const els = i === null ? [] : c.data.datasets.map((_, datasetIndex) => ({ datasetIndex, index: i })).filter(e => c.data.datasets[e.datasetIndex].data[i!] != null)
    c.setActiveElements(els)
    c.tooltip?.setActiveElements(els, { x: 0, y: 0 })
    c.update('none')
  }
  const tecla = (e: KeyboardEvent) => {
    const fim = dias.length - 1
    const at = dica?.i
    const prox = { ArrowRight: at === undefined ? 0 : Math.min(fim, at + 1), ArrowLeft: at === undefined ? fim : Math.max(0, at - 1), Home: 0, End: fim }[e.key]
    if (e.key === 'Escape') return marcar(null)
    if (prox === undefined) return
    e.preventDefault()
    marcar(prox)
  }

  const linhas = dica ? series.map(s => ({ s, v: s.dados[dica.i] ?? null })) : []
  const rod = dica && rodape ? rodape(dica.i) : null
  const nome = (s: Serie, i: number) => (s.anterior?.[i] ? `${s.nome} (${brCurto(s.anterior[i])})` : s.nome)

  return (
    <div className="chart-wrap" style={{ height: altura }} tabIndex={0} role="group" aria-label={`${alt}. Use as setas para ler cada dia.`} onKeyDown={tecla} onBlur={() => marcar(null)}>
      <canvas ref={ref} role="img" aria-label={alt} />
      {dica && (
        <div className="dica" aria-hidden style={dica.x > dica.w / 2 ? { right: dica.w - dica.x + 12 } : { left: dica.x + 12 }}>
          <p>{br(dias[dica.i] ?? '')}</p>
          <dl>{linhas.map(({ s, v }) => (
            <div key={s.nome}><dt><i className={s.anterior ? 'lg-t' : 'lg-l'} style={{ color: s.cor }} />{nome(s, dica.i)}</dt><dd>{v === null ? '—' : s.fmt(v)}</dd></div>
          ))}</dl>
          {rod && <p className={`dica-r ${rod.tom}`}>{rod.texto}</p>}
        </div>
      )}
      <span className="sr" aria-live="polite">{dica ? `${br(dias[dica.i] ?? '')}: ${linhas.map(({ s, v }) => `${nome(s, dica.i)} ${v === null ? 'sem dado' : s.fmt(v)}`).join(', ')}` : ''}</span>
    </div>
  )
}

function TabelaDias({ dias, series, alt }: Props) {
  return (
    <div className="rolagem tab-dias" tabIndex={0} role="region" aria-label={alt}>
      <table className="ctable">
        <thead><tr><th className="tx" scope="col">Dia</th>{series.map(s => <th key={s.nome} scope="col">{s.nome}</th>)}</tr></thead>
        <tbody>{dias.map((d, i) => (
          <tr key={d}><th className="tx" scope="row">{br(d)}</th>{series.map(s => <td key={s.nome} className={s.anterior ? 'ant' : ''}>{s.dados[i] == null ? '—' : s.fmt(s.dados[i]!)}</td>)}</tr>
        ))}</tbody>
      </table>
    </div>
  )
}

/** Cartão de gráfico: total em destaque, legenda, alternância gráfico/tabela. */
export function PainelGrafico({ titulo, sub, destaque, pronto, antes, depois, ...g }: Props & {
  titulo: string; sub?: ReactNode; pronto: boolean; antes?: ReactNode; depois?: ReactNode
  destaque?: { valor: string; atual: number | null | undefined; anterior: number | null | undefined; sentido?: 'sobe' | 'desce' | 'neutro' }
}) {
  const [tabela, setTabela] = useState(false)
  return (
    <Secao titulo={titulo} sub={sub} lado={
      <div className="lado">
        <ul className="chart-legend" aria-label="Legenda">{g.series.map(s => <li key={s.nome} className="leg-item"><i className={s.anterior ? 'lg-t' : 'lg-l'} style={{ color: s.cor }} />{s.nome}</li>)}</ul>
        <div className="vista" role="group" aria-label="Forma de exibição">
          <button aria-pressed={!tabela} aria-label="Ver gráfico" title="Gráfico" onClick={() => setTabela(false)}><svg viewBox="0 0 16 16"><path d="M2 2v12h12M4.5 11V8.5L7 6l2.5 2L13 4.5V11z" /></svg></button>
          <button aria-pressed={tabela} aria-label="Ver tabela" title="Tabela" onClick={() => setTabela(true)}><svg viewBox="0 0 16 16"><path d="M2 3h12v10H2zM2 6.5h12M2 10h12M7 3v10" /></svg></button>
        </div>
      </div>}>
      {destaque && pronto && <p className="destaque"><strong>{destaque.valor}</strong><Variacao atual={destaque.atual} anterior={destaque.anterior} sentido={destaque.sentido} /><span className="kc-meta">vs. período anterior</span></p>}
      {antes}
      {!pronto ? <Vazio>Carregando…</Vazio> : tabela ? <TabelaDias {...g} /> : <Grafico {...g} />}
      {depois}
    </Secao>
  )
}
