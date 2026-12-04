'use client'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { usePeriodo } from '@/hooks/periodo'
import { br } from '@/lib/datas'
import { hora } from '@/lib/formato'
import SeletorPeriodo from './SeletorPeriodo'

const NAV = [
  { href: '/meta', nome: 'Meta Ads', icone: 'ni-meta' },
  { href: '/nuvemshop', nome: 'Nuvemshop', icone: 'ni-nuvemshop' },
  { href: '/ga4', nome: 'Google Analytics', icone: 'ni-ga4' },
  { href: '/live', nome: 'Live', icone: 'ni-live' },
]

export default function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname()
  const sp = useSearchParams()
  const p = usePeriodo()
  const q = sp.get('de') ? `?de=${p.de}&ate=${p.ate}` : ''
  const titulo = NAV.find(n => n.href === path)?.nome ?? ''
  const live = path === '/live' // a live tem horário próprio: período e comparação não se aplicam

  async function sair() {
    await fetch('/api/logout', { method: 'POST' })
    window.location.assign('/login')
  }

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="s-logo"><img src="/logo-gshop.png" alt="G Shop" width={122} height={30} /></div>
        <div className="s-section">Navegação</div>
        <nav className="s-nav">
          {NAV.map(n => (
            <Link key={n.href} href={n.href + q} className={`nav-item${path === n.href ? ' active' : ''}`} aria-current={path === n.href ? 'page' : undefined}>
              <i className={`ni ${n.icone}`} aria-hidden />
              {n.nome}
            </Link>
          ))}
        </nav>
        <div className="s-footer">
          <button className="s-sair" onClick={sair}>Sair</button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <h1 className="tb-title">{titulo}</h1>
          <div className="tb-spacer" />
          {!live && <span className="tb-comp">vs. {br(p.deAnt)} a {br(p.ateAnt)}</span>}
          {!live && <SeletorPeriodo />}
          <button className="btn-upd" onClick={p.atualizar}>
            <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M10.5 6A4.5 4.5 0 1 1 6 1.5" /><path d="M10.5 1.5v4H6.5" /></svg>
            Atualizar
          </button>
          <span className="tb-ts">{p.carimbo ? `Dados das ${hora(p.carimbo)}` : ''}</span>
        </header>
        {p.demo && <div className="faixa-demo" role="status"><strong>Dados fictícios.</strong> Nenhum token preenchido no .env: estes números são só para ver o layout.</div>}
        <main className="content">{children}</main>
      </div>
    </div>
  )
}
