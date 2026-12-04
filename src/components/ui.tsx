'use client'
import type { ReactNode } from 'react'
import type { ErroApi } from '@/lib/types'
import { perc, variacao } from '@/lib/formato'
import Sparkline from './Sparkline'

type N = number | null | undefined
export type Sentido = 'sobe' | 'desce' | 'neutro' // direção que é boa para o negócio

function tomDe(atual: N, anterior: N, sentido: Sentido): 'up' | 'dn' | 'nt' {
  const v = variacao(atual, anterior)
  if (v === null || Math.abs(v) < 0.05 || sentido === 'neutro') return 'nt'
  return (v > 0) === (sentido === 'sobe') ? 'up' : 'dn'
}

export function Variacao({ atual, anterior, sentido = 'sobe' }: { atual: N; anterior: N; sentido?: Sentido }) {
  const v = variacao(atual, anterior)
  if (v === null) return <span className="kc-var nt">sem base</span>
  const parado = Math.abs(v) < 0.05
  const tom = tomDe(atual, anterior, sentido)
  return (
    <span className={`kc-var ${tom}`} title={tom === 'nt' ? undefined : tom === 'up' ? 'Melhora' : 'Piora'}>
      {!parado && <svg viewBox="0 0 12 12" aria-hidden><path d={v > 0 ? 'M3.5 8.5l5-5M4.5 3.5h4v4' : 'M3.5 3.5l5 5M8.5 4.5v4h-4'} /></svg>}
      {parado ? '' : v > 0 ? '+' : '−'}{perc(Math.abs(v))}
      {tom !== 'nt' && <span className="sr"> ({tom === 'up' ? 'melhora' : 'piora'})</span>}
    </span>
  )
}

export function Kpi({ rotulo, fonte, valor, atual, anterior, fmt, sentido, extra, pequeno, carregando, tendencia }: {
  rotulo: string; fonte?: string; valor: string; atual?: N; anterior?: N; fmt?: (v: N) => string; sentido?: Sentido; extra?: ReactNode; pequeno?: boolean; carregando?: boolean; tendencia?: (number | null)[]
}) {
  return (
    <div className={`kcard${pequeno ? ' peq' : ''}`}>
      <div className="kc-top"><span className="kc-lbl">{rotulo}</span>{fonte && <span className="kc-src">{fonte}</span>}</div>
      <div className="kc-val">{carregando ? <span className="esq" /> : valor}</div>
      {atual !== undefined && <div className="kc-bot">
        <Variacao atual={atual} anterior={anterior} sentido={sentido} />
        {fmt && anterior !== undefined && <span className="kc-meta">antes {fmt(anterior)}</span>}
      </div>}
      {extra && <div className="kc-extra">{extra}</div>}
      {tendencia && <Sparkline valores={tendencia} tom={tomDe(atual, anterior, sentido ?? 'sobe')} />}
    </div>
  )
}

export function Secao({ titulo, sub, lado, children, className = '', velando }: { titulo: string; sub?: ReactNode; lado?: ReactNode; children: ReactNode; className?: string; velando?: boolean }) {
  return (
    <section className={`chart-sec ${className}`} aria-busy={velando}>
      <div className="chart-head">
        <div><h2 className="chart-title">{titulo}</h2>{sub && <p className="chart-sub">{sub}</p>}</div>
        {lado}
      </div>
      <div className={velando ? 'velado' : ''}>{children}</div>
    </section>
  )
}

export function Aviso({ erro, fonte }: { erro: ErroApi; fonte: string }) {
  return (
    <div className={`aviso ${erro.codigo === 'nao_configurado' ? 'y' : 'r'}`} role="alert">
      <strong>{erro.codigo === 'nao_configurado' ? `${fonte} ainda não conectada` : `${fonte} indisponível`}</strong>
      <span>{erro.erro}</span>
    </div>
  )
}

export const Vazio = ({ children }: { children: ReactNode }) => <p className="vazio">{children}</p>

export function Semaforo({ roas, meta, texto }: { roas: N; meta: number; texto: string }) {
  if (roas === null || roas === undefined) return <span className="sem"><i className="dot n" />{texto}</span>
  const n = roas >= meta ? 'g' : roas >= meta * 0.7 ? 'y' : 'r'
  return <span className="sem" title={{ g: 'Na meta', y: 'Perto da meta', r: 'Abaixo da meta' }[n]}><i className={`dot ${n}`} />{texto}</span>
}

export function Pilulas<T extends string>({ rotulo, opcoes, valor, onChange }: { rotulo: string; opcoes: { v: T; n: string }[]; valor: T; onChange: (v: T) => void }) {
  return (
    <div className="period-pills" role="group" aria-label={rotulo}>
      {opcoes.map(o => <button key={o.v} className={`pp${o.v === valor ? ' active' : ''}`} aria-pressed={o.v === valor} onClick={() => onChange(o.v)}>{o.n}</button>)}
    </div>
  )
}

export function Selecao({ rotulo, valor, onChange, opcoes }: { rotulo: string; valor: string; onChange: (v: string) => void; opcoes: { v: string; n: string }[] }) {
  return (
    <label className="sel"><span>{rotulo}</span>
      <select value={valor} onChange={e => onChange(e.target.value)}>{opcoes.map(o => <option key={o.v} value={o.v}>{o.n}</option>)}</select>
    </label>
  )
}

export function Miniatura({ src, alt }: { src: string | null; alt: string }) {
  return src ? <img className="mini" src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" /> : <span className="mini vz" aria-hidden />
}
