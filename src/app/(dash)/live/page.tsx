'use client'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { usePeriodo } from '@/hooks/periodo'
import { useApi } from '@/hooks/useApi'
import { Aviso, Kpi, Miniatura, Secao, Vazio } from '@/components/ui'
import { brl, dec, hora, int, perc, perc2 } from '@/lib/formato'
import type { LiveCupom, LiveEvento, LiveLoja, LiveMeta, LiveProduto, RespostaGA4Agora, RespostaLive, TipoEvento } from '@/lib/types'

const SEG_AO_VIVO = 30
const SEG_PARADO = 120

const diaHora = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' })
function duracao(ms: number) {
  const m = Math.max(0, Math.round(ms / 60_000))
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`
}
const razao = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null)

export default function TelaLive() {
  const { versao, setCarimbo, setDemo } = usePeriodo()
  const simular = useSearchParams().get('simular') === '1'
  const [tick, setTick] = useState(0)
  const r = useApi<RespostaLive>(`/api/live?${simular ? 'simular=1&' : ''}t=${tick}`, versao)
  const d = r.dados
  const aoVivo = d?.estado === 'ao_vivo'
  // Usuários no site agora (GA4 tempo real): só faz sentido com a live no ar.
  const agoraGA = useApi<RespostaGA4Agora>(aoVivo ? `/api/ga4/agora?${simular ? 'simular=1&' : ''}t=${tick}` : null, versao)
  const ga = aoVivo && agoraGA.erro?.codigo !== 'nao_configurado' ? agoraGA : null

  useEffect(() => {
    setCarimbo(d?.atualizadoEm ?? null)
    setDemo(d?.fonte === 'demo' && !d.simulado)
  }, [d, setCarimbo, setDemo])

  // Ao vivo, consulta a cada 30 s (o servidor guarda cache curto para várias telas abertas não estourarem as APIs).
  useEffect(() => {
    const id = setTimeout(() => setTick(t => t + 1), (aoVivo ? SEG_AO_VIVO : SEG_PARADO) * 1000)
    return () => clearTimeout(id)
  }, [tick, aoVivo])

  const [agora, setAgora] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setAgora(Date.now()), 15_000)
    return () => clearInterval(id)
  }, [])

  // Eventos novos desde a última consulta viram aviso flutuante.
  const vistos = useRef<Set<string> | null>(null)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const [avisos, setAvisos] = useState<LiveEvento[]>([])
  const [novos, setNovos] = useState<Set<string>>(new Set())
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  useEffect(() => {
    const evs = d?.loja?.eventos
    if (!evs) return
    if (!vistos.current) { vistos.current = new Set(evs.map(e => e.id)); return }
    const chegaram = evs.filter(e => !vistos.current!.has(e.id))
    chegaram.forEach(e => vistos.current!.add(e.id))
    if (!chegaram.length) return
    setNovos(new Set(chegaram.map(e => e.id)))
    const mostrar = chegaram.slice(0, 3)
    setAvisos(a => [...mostrar, ...a].slice(0, 3))
    const ids = new Set(mostrar.map(e => e.id))
    timers.current.push(setTimeout(() => setAvisos(a => a.filter(x => !ids.has(x.id))), 8000))
  }, [d])

  if (r.erro && !d) return <Aviso erro={r.erro} fonte="Live" />
  if (!d) return <Vazio>Carregando a live…</Vazio>

  return (
    <div className="live">
      {d.simulado && <div className="aviso y" role="status"><strong>Simulação</strong><span>Dados fictícios para ver a tela ao vivo. <Link href="/live">Voltar aos dados reais</Link>.</span></div>}
      <Status d={d} agora={agora} />
      {d.erroMeta && <div className="aviso r"><strong>Meta indisponível</strong><span>{d.erroMeta}</span></div>}
      {d.erroLoja && <div className="aviso r"><strong>Nuvemshop indisponível</strong><span>{d.erroLoja}</span></div>}

      {d.estado !== 'sem_live' && <>
        <Metricas m={d.meta} />
        <div className="live-lin">
          <div className="live-col">
            <div className={`kpi-grid live-k2${ga ? ' tres-k' : ''}`}>
              {ga && <Kpi rotulo="No site agora" fonte="GA4 · 30 min" valor={ga.erro ? '—' : int(ga.dados?.ativos)} carregando={!ga.dados && !ga.erro}
                extra={ga.erro ? ga.erro.erro : ga.dados && <AgoraGA a={ga.dados} />} />}
              <Kpi rotulo="Visitas no perfil" fonte="Instagram" valor={int(d.meta?.visitasPerfil)} carregando={!d.meta && !d.erroMeta}
                extra="visitas vindas do anúncio da live" />
              <Kpi rotulo="Visitas ao site" fonte="Meta · pixel" valor={int(d.meta?.visitasSite)} carregando={!d.meta && !d.erroMeta}
                extra={d.meta ? `${perc(razao(d.meta.visitasSite, d.meta.cliques))} dos cliques viraram visita` : 'produtos vistos na loja'} />
            </div>
            <Secao titulo="Funil ao vivo" sub="Do anúncio da live até a venda.">
              <Funil m={d.meta} l={d.loja} />
            </Secao>
          </div>
          <Feed l={d.loja} novos={novos} aoVivo={aoVivo} />
        </div>
        <div className="live-lin">
          <Secao titulo="Cupons usados na live" sub="Pedidos criados no horário da live que usaram cupom.">
            <Cupons lista={d.loja?.cupons} />
          </Secao>
          <Secao titulo="Produtos mais procurados" sub="O que entrou em carrinho e pedido durante a live, com o estoque de agora.">
            <Produtos lista={d.loja?.produtos} critico={d.criticoPadrao} aoVivo={aoVivo} />
          </Secao>
        </div>
      </>}

      <div className="toasts" aria-live="polite">
        {avisos.map(e => <Evento key={e.id} e={e} flutuante onFechar={() => setAvisos(a => a.filter(x => x.id !== e.id))} />)}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- status
function Status({ d, agora }: { d: RespostaLive; agora: number }) {
  const camps = d.campanhas.map(c => c.nome).join(', ')
  if (d.estado === 'sem_live') {
    return (
      <div className="live-st">
        <span className="live-b">LIVE OFF</span>
        <p>Nenhuma campanha de live na conta. A aba acompanha as campanhas com <strong>live</strong> ou <strong>ao vivo</strong> no nome.</p>
      </div>
    )
  }
  const ini = d.inicio ? Date.parse(d.inicio) : agora
  const fim = d.fim ? Date.parse(d.fim) : agora
  return (
    <div className="live-st">
      {d.estado === 'ao_vivo'
        ? <span className="live-b on"><i aria-hidden />AO VIVO</span>
        : <span className="live-b">LIVE OFF</span>}
      {d.janelaSemMeta
        ? <p><strong>Loja de hoje</strong> desde 00:00. Sem a Meta não dá para saber o horário da live.</p>
        : d.estado === 'ao_vivo'
          ? <p><strong>há {duracao(agora - ini)}</strong> · começou às {hora(d.inicio!)}{camps && <span className="live-cp"> · {camps}</span>}</p>
          : <p>Última live: <strong>{diaHora(d.inicio!)}, das {hora(d.inicio!)} às {hora(d.fim!)}</strong> ({duracao(fim - ini)}). Os números abaixo são dela.{camps && <span className="live-cp"> · {camps}</span>}</p>}
      <span className="live-at">
        {d.estado === 'ao_vivo'
          ? `Atualiza sozinho a cada ${SEG_AO_VIVO} s. A Meta chega com alguns minutos de atraso.`
          : !d.simulado && <Link href="/live?simular=1">Ver a tela ao vivo (simulação)</Link>}
      </span>
    </div>
  )
}

// ---------------------------------------------------------------- ga4 tempo real
function AgoraGA({ a }: { a: RespostaGA4Agora }) {
  const cel = a.dispositivos.find(x => x.nome === 'Celular')?.ativos ?? 0
  return (
    <ul className="lv-agora">
      {a.cidades.slice(0, 3).map(c => <li key={c.nome}><span>{c.nome}</span><strong>{int(c.ativos)}</strong></li>)}
      {a.ativos > 0 && <li><span>No celular</span><strong>{perc(razao(cel, a.ativos))}</strong></li>}
    </ul>
  )
}

// ---------------------------------------------------------------- meta
function Metricas({ m }: { m: LiveMeta | null }) {
  const c = !m
  return (
    <div className="kpi-grid quatro live-k">
      <Kpi rotulo="Impressões" fonte="Meta" valor={int(m?.impressoes)} carregando={c} extra={m && `investido ${brl(m.investimento)}`} />
      <Kpi rotulo="Alcance" fonte="Meta" valor={int(m?.alcance)} carregando={c} extra={m && `frequência ${dec(m.alcance ? m.impressoes / m.alcance : null)} · alcance do dia`} />
      <Kpi rotulo="Cliques" fonte="Meta" valor={int(m?.cliques)} carregando={c} extra={m && `CTR ${perc2(razao(m.cliques, m.impressoes))}`} />
      <Kpi rotulo="Engajamento" fonte="Meta" valor={int(m?.engajamento)} carregando={c} extra={m && `${perc2(razao(m.engajamento, m.impressoes))} das impressões`} />
    </div>
  )
}

// ---------------------------------------------------------------- funil
function Funil({ m, l }: { m: LiveMeta | null; l: LiveLoja | null }) {
  const et: { nome: string; v: number; fonte: 'meta' | 'loja' }[] = [
    ...(m ? [{ nome: 'Impressões', v: m.impressoes, fonte: 'meta' as const }, { nome: 'Cliques', v: m.cliques, fonte: 'meta' as const }, { nome: 'Visitas ao site', v: m.visitasSite, fonte: 'meta' as const }] : []),
    ...(l ? [{ nome: 'Carrinhos', v: l.carrinhos, fonte: 'loja' as const }, { nome: 'Pedidos', v: l.pedidos, fonte: 'loja' as const }, { nome: 'Vendas', v: l.vendas, fonte: 'loja' as const }] : []),
  ]
  const topo = Math.max(...et.map(e => e.v), 0)
  if (!topo) return <Vazio>Ainda sem movimento na live.</Vazio>
  // Impressões são milhares de vezes maiores que vendas: a largura é logarítmica, só para dar a forma. O número manda.
  const larg = (v: number) => (v > 0 ? Math.max(6, (Math.log10(v + 1) / Math.log10(topo + 1)) * 100) : 2)
  return (
    <>
      <ol className="lfunil">
        {et.map((e, i) => {
          const ant = i ? et[i - 1] : null
          const tx = ant ? razao(e.v, ant.v) : null
          return (
            <li key={e.nome}>
              <span className="lf-n">{e.nome}</span>
              <span className="lf-b"><i className={e.fonte} style={{ width: `${larg(e.v)}%` }} /></span>
              <span className="lf-v">{int(e.v)}</span>
              <span className="lf-t">{ant ? (tx === null ? '—' : `${perc(tx)} da etapa anterior`) : ''}</span>
            </li>
          )
        })}
      </ol>
      <ul className="chart-legend lf-leg">
        {m && <li className="leg-item"><i className="lg-q meta" />Meta: só a campanha da live</li>}
        {l && <li className="leg-item"><i className="lg-q loja" />Loja: todo pedido no horário da live</li>}
      </ul>
      {m && l && <p className="nota">Clique → venda: <strong>{perc2(razao(l.vendas, m.cliques))}</strong>. Largura em escala logarítmica.</p>}
    </>
  )
}

// ---------------------------------------------------------------- feed
const TITULO: Record<TipoEvento, string> = { pago: 'Pagamento aprovado!', pedido: 'Pedido feito', carrinho: 'Carrinho criado' }
const ICONE: Record<TipoEvento, string> = {
  pago: 'M5 10.5l3.2 3.2L15 7',
  pedido: 'M6 3.5h8v13l-2-1.4-2 1.4-2-1.4-2 1.4zM8 7.5h4M8 10.5h4',
  carrinho: 'M3 4h2l1.6 8.2h8.2L16.5 6.5H6M8 16h.01M14 16h.01',
}

function Evento({ e, novo, flutuante, onFechar }: { e: LiveEvento; novo?: boolean; flutuante?: boolean; onFechar?: () => void }) {
  const Tag = flutuante ? 'div' : 'li'
  return (
    <Tag className={`ev ${e.tipo}${novo ? ' novo' : ''}${flutuante ? ' flut' : ''}`}>
      <i className="ev-i" aria-hidden><svg viewBox="0 0 20 20"><path d={ICONE[e.tipo]} /></svg></i>
      <div className="ev-c">
        <p className="ev-t">{TITULO[e.tipo]} <strong>{brl(e.valor)}</strong>{e.tipo === 'pedido' && <span className="ev-s"> · aguardando pagamento</span>}</p>
        <p className="ev-q">{e.cliente}{e.local && ` · ${e.local}`}</p>
        {e.produto && <p className="ev-p">{e.produto}{e.mais ? ` +${e.mais} ${e.mais > 1 ? 'itens' : 'item'}` : ''}</p>}
      </div>
      {flutuante
        ? <button className="ev-x" aria-label="Fechar aviso" onClick={onFechar}>×</button>
        : <time className="ev-h" dateTime={e.em}>{hora(e.em)}</time>}
    </Tag>
  )
}

function Feed({ l, novos, aoVivo }: { l: LiveLoja | null; novos: Set<string>; aoVivo: boolean }) {
  return (
    <Secao className="live-feed" titulo="Carrinhos, pedidos e vendas" sub={aoVivo ? 'Em tempo real, durante a live.' : 'Tudo o que entrou na loja durante a live.'}>
      {!l ? <Vazio>Sem dados da loja.</Vazio> : <>
        <div className="lv-cont">
          <div><span>Carrinhos</span><strong>{int(l.carrinhos)}</strong></div>
          <div><span>Pedidos</span><strong>{int(l.pedidos)}</strong></div>
          <div><span>Vendas</span><strong>{int(l.vendas)}</strong></div>
          <div><span>Faturamento</span><strong>{brl(l.faturamento)}</strong><em>ticket {brl(l.ticket)}</em></div>
        </div>
        {!l.carrinhosOk && <p className="nota y">Os carrinhos abandonados não vieram da Nuvemshop agora: o total de carrinhos conta só os que viraram pedido.</p>}
        <div className="ev-wrap">
          {l.eventos.length
            ? <ul className="ev-lista" aria-label="Eventos da live, mais recente primeiro">{l.eventos.map(e => <Evento key={e.id} e={e} novo={novos.has(e.id)} />)}</ul>
            : <Vazio>{aoVivo ? 'Esperando o primeiro carrinho…' : 'Nenhum carrinho ou pedido no horário da live.'}</Vazio>}
        </div>
      </>}
    </Secao>
  )
}

// ---------------------------------------------------------------- cupons
function Cupons({ lista }: { lista: LiveCupom[] | undefined }) {
  if (!lista) return <Vazio>Sem dados da loja.</Vazio>
  if (!lista.length) return <Vazio>Nenhum cupom usado durante a live.</Vazio>
  return (
    <div className="rolagem">
      <table className="ctable">
        <thead><tr><th className="tx" scope="col">Cupom</th><th scope="col">Pedidos</th><th scope="col">Pagos</th><th scope="col">Faturamento</th><th scope="col">Desconto dado</th></tr></thead>
        <tbody>{lista.map(c => (
          <tr key={c.codigo}><th className="tx" scope="row"><code className="cupom">{c.codigo}</code></th><td>{int(c.usos)}</td><td>{int(c.pagos)}</td><td>{brl(c.faturamento)}</td><td>{brl(c.desconto)}</td></tr>
        ))}</tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------- produtos
function Produtos({ lista, critico, aoVivo }: { lista: LiveProduto[] | undefined; critico: number; aoVivo: boolean }) {
  if (!lista) return <Vazio>Sem dados da loja.</Vazio>
  if (!lista.length) return <Vazio>{aoVivo ? 'Aparece assim que entrarem os primeiros carrinhos.' : 'Nenhum produto em carrinho ou pedido durante a live.'}</Vazio>
  const max = Math.max(...lista.map(p => p.vendidos + p.aguardando + p.carrinho), 1)
  return (
    <>
      <ul className="chart-legend lp-leg">
        <li className="leg-item"><i className="lg-q v" />Vendido</li>
        <li className="leg-item"><i className="lg-q a" />Aguardando pagamento</li>
        <li className="leg-item"><i className="lg-q c" />Carrinho aberto</li>
      </ul>
      <ol className="lprods">
        {lista.map(p => {
          const w = (v: number) => `${(v / max) * 100}%`
          const est = p.estoque === null ? null : p.estoque === 0 ? <span className="al r">esgotado</span>
            : p.estoque <= critico ? <span className="al y">restam {int(p.estoque)}</span> : <span className="lp-est">{int(p.estoque)} em estoque</span>
          return (
            <li key={p.id}>
              <Miniatura src={p.imagem} alt="" />
              <div className="lp-c">
                <div className="lp-t"><strong>{p.nome}</strong>{est}</div>
                <span className="lp-b" aria-hidden>
                  {p.vendidos > 0 && <b className="v" style={{ width: w(p.vendidos) }} />}
                  {p.aguardando > 0 && <b className="a" style={{ width: w(p.aguardando) }} />}
                  {p.carrinho > 0 && <b className="c" style={{ width: w(p.carrinho) }} />}
                </span>
                <span className="lp-n">
                  {int(p.vendidos)} vendido{p.vendidos === 1 ? '' : 's'}{p.receita > 0 && ` (${brl(p.receita)})`}
                  {p.aguardando > 0 && ` · ${int(p.aguardando)} aguardando`}
                  {p.carrinho > 0 && ` · ${int(p.carrinho)} em carrinho aberto`}
                </span>
                {p.acabando.length > 0 && p.estoque !== 0 && <span className="lp-acab">Acabando: {p.acabando.slice(0, 5).map(v => `${v.nome} (${v.estoque === 0 ? 'zerado' : v.estoque})`).join(' · ')}</span>}
              </div>
            </li>
          )
        })}
      </ol>
    </>
  )
}
