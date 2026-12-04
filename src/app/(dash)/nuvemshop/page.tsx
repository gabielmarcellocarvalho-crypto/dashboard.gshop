'use client'
import { useEffect, useMemo, useState } from 'react'
import { usePeriodo } from '@/hooks/periodo'
import { useApi } from '@/hooks/useApi'
import { COR, PainelGrafico, type Rodape, type Serie } from '@/components/Grafico'
import Tabela, { type Coluna } from '@/components/Tabela'
import { Aviso, Kpi, Miniatura, Pilulas, Secao, Selecao, Vazio } from '@/components/ui'
import { brl, brl0, dec, eixoBrl, int, perc, variacao, vezes } from '@/lib/formato'
import type { DiaLoja, DiaMeta, DiaTotal, EstoqueProduto, Origem, OrigemFatia, ProdutoLinha, RespostaCruzamento, RespostaEstoque, RespostaLoja } from '@/lib/types'

const COR_ORIGEM: Record<Origem, string> = { 'Meta pago': COR.metaPago, 'Orgânico/direto': COR.organico, 'Instagram orgânico': COR.instagram, Outros: COR.outros }
const EIXO_FAT = { esq: { titulo: 'Faturamento', fmt: eixoBrl }, dir: { titulo: 'Pedidos', fmt: (v: number) => (Number.isInteger(v) ? int(v) : '') } }
const EIXO_TM = { esq: { titulo: 'Ticket médio', fmt: eixoBrl } }

export default function TelaNuvemshop() {
  const { de, ate, versao, setCarimbo, setDemo } = usePeriodo()
  const [marca, setMarca] = useState('')
  const per = `de=${de}&ate=${ate}`
  const loja = useApi<RespostaLoja>(`/api/nuvemshop?${per}${marca ? `&marca=${encodeURIComponent(marca)}` : ''}`, versao)
  const cruz = useApi<RespostaCruzamento>(`/api/cruzamento?${per}`, versao)
  const est = useApi<RespostaEstoque>('/api/estoque', versao)

  const d = loja.dados
  useEffect(() => {
    setCarimbo(d?.atualizadoEm ?? null)
    setDemo(d?.fonte === 'demo')
  }, [d, setCarimbo, setDemo])

  const dias = useMemo(() => d?.diario.map(x => x.dia) ?? [], [d])
  const diasAnt = useMemo(() => d?.diarioAnt.map(x => x.dia) ?? [], [d])
  const serieFat = useMemo((): Serie[] => [
    { nome: 'Pedidos', dados: d?.diario.map(x => x.pedidos) ?? [], cor: COR.pedidos, eixo: 'dir', fmt: int },
    { nome: 'Faturamento', dados: d?.diario.map(x => x.faturamento) ?? [], cor: COR.loja, eixo: 'esq', fmt: brl, area: true },
    { nome: 'Faturamento anterior', dados: d?.diarioAnt.map(x => x.faturamento) ?? [], cor: COR.fantasma, eixo: 'esq', fmt: brl, anterior: diasAnt },
  ], [d, diasAnt])
  const serieTm = useMemo((): Serie[] => [
    { nome: 'Ticket médio', dados: d?.diario.map(x => x.ticket) ?? [], cor: COR.loja, eixo: 'esq', fmt: brl, area: true },
    { nome: 'Período anterior', dados: d?.diarioAnt.map(x => x.ticket) ?? [], cor: COR.fantasma, eixo: 'esq', fmt: brl, anterior: diasAnt },
  ], [d, diasAnt])
  const compara = (f: (x: DiaLoja) => number | null) => (i: number): Rodape | null => {
    const v = d?.diario[i] && d.diarioAnt[i] ? variacao(f(d.diario[i]), f(d.diarioAnt[i])) : null
    return v === null ? null : { texto: `${v >= 0 ? '+' : '−'}${perc(Math.abs(v))} vs. anterior`, tom: v >= 0 ? 'up' : 'dn' }
  }
  const tend = (f: (x: DiaLoja) => number | null) => d?.diario.map(f)

  if (loja.erro) return <Aviso erro={loja.erro} fonte="Nuvemshop" />
  const a = d?.atual
  const b = d?.anterior
  const c = !d
  const utmFalha = !marca && d?.rastreio.disponivel && cruz.dados && cruz.dados.atual.valorMeta > 0 && d.atual.pago < cruz.dados.atual.valorMeta * 0.5
  const semOrigem = d ? !d.rastreio.disponivel : false

  return (
    <div className={loja.carregando && d ? 'velado' : ''}>
      <div className="filtros">
        <Selecao rotulo="Marca" valor={marca} onChange={setMarca} opcoes={[{ v: '', n: 'Todas' }, ...(d?.opcoesMarca ?? []).map(m => ({ v: m, n: m }))]} />
        <span className="chip">Status: pago, sem cancelados</span>
        {marca && <span className="kc-meta">Valor do pedido rateado pelos itens da marca, com desconto e frete.</span>}
      </div>

      <Cruzamento {...cruz} />

      <div className="kpi-grid seis">
        <Kpi rotulo="Faturamento total" tendencia={tend(x => x.faturamento)} valor={brl(a?.faturamento)} atual={a?.faturamento} anterior={b?.faturamento} fmt={brl0} carregando={c} />
        <Kpi rotulo="Pedidos" tendencia={tend(x => x.pedidos)} valor={int(a?.pedidos)} atual={a?.pedidos} anterior={b?.pedidos} fmt={int} carregando={c} />
        <Kpi rotulo="Ticket médio" tendencia={tend(x => x.ticket)} valor={brl(a?.ticket)} atual={a?.ticket} anterior={b?.ticket} fmt={brl} carregando={c} />
        <Kpi rotulo="Itens por pedido" tendencia={tend(x => (x.pedidos ? x.itens / x.pedidos : null))} valor={dec(a?.itensPorPedido)} atual={a?.itensPorPedido} anterior={b?.itensPorPedido} fmt={dec} carregando={c} />
        <Kpi rotulo="Vendas orgânicas" tendencia={semOrigem ? undefined : tend(x => x.organico)} valor={semOrigem ? '—' : brl(a?.organico)} atual={semOrigem ? null : a?.organico} anterior={b?.organico} carregando={c}
          extra={!semOrigem && a && <span>{perc(a.organicoPct)} do faturamento</span>} />
        <Kpi rotulo="Vendas pagas (Meta)" tendencia={semOrigem ? undefined : tend(x => x.pago)} valor={semOrigem ? '—' : brl(a?.pago)} atual={semOrigem ? null : a?.pago} anterior={b?.pago} carregando={c}
          extra={!semOrigem && a && <span>{perc(a.pagoPct)} do faturamento{a.outraPaga > 0 ? ` · outra mídia paga ${brl0(a.outraPaga)}` : ''}</span>} />
      </div>
      {semOrigem && <div className="aviso r"><strong>Origem indisponível</strong><span>Nenhum pedido do período trouxe landing_url, então não dá para separar orgânico de pago. Confira NUVEMSHOP_API_VERSION no .env e rode npm run check.</span></div>}

      {utmFalha && cruz.dados && a && (
        <div className="aviso r"><strong>Orgânico provavelmente inflado</strong><span>O pixel atribui {brl0(cruz.dados.atual.valorMeta)} à Meta, mas só {brl0(a.pago)} dos pedidos chegaram com UTM de anúncio. Venda de anúncio sem UTM entra como orgânico.</span></div>
      )}

      <PainelGrafico titulo="Faturamento e pedidos por dia" sub="Cada eixo tem a própria escala." pronto={Boolean(d)} destaque={{ valor: brl(a?.faturamento), atual: a?.faturamento, anterior: b?.faturamento }}
        dias={dias} series={serieFat} eixos={EIXO_FAT} rodape={compara(x => x.faturamento)} altura={300} alt="Linhas de faturamento e pedidos por dia" />

      <div className="duas">
        <PainelGrafico titulo="Ticket médio por dia" pronto={Boolean(d)} destaque={{ valor: brl(a?.ticket), atual: a?.ticket, anterior: b?.ticket }}
          dias={dias} series={serieTm} eixos={EIXO_TM} rodape={compara(x => x.ticket)} altura={230} alt="Ticket médio por dia" />
        <Secao titulo="Vendas por origem" sub="Pela UTM da página em que o cliente entrou.">
          {!d ? <Vazio>Carregando…</Vazio> : semOrigem ? <Vazio>Sem landing_url nos pedidos.</Vazio> : <Origens fatias={d.origens} />}
          {d && !semOrigem && <Rastreio d={d} utm={est.dados?.utm ?? null} />}
        </Secao>
      </div>

      <div className="duas">
        <Secao titulo="Top 10 produtos">{d ? d.produtos.length ? <Produtos linhas={d.produtos} /> : <Vazio>Nenhuma venda no período.</Vazio> : <Vazio>Carregando…</Vazio>}</Secao>
        <Secao titulo="Vendas por marca" sub="Campo marca do produto; se vazio, pelo nome.">
          {d ? d.marcas.length ? <Barras itens={d.marcas.map(m => ({ nome: m.marca, valor: m.receita, texto: `${brl0(m.receita)} · ${perc(m.pct)}`, sub: `${int(m.unidades)} un.` }))} /> : <Vazio>Nenhuma venda no período.</Vazio> : <Vazio>Carregando…</Vazio>}
        </Secao>
      </div>

      <h2 className="bloco">Estoque</h2>
      <Estoque {...est} marca={marca} />
    </div>
  )
}

// ---------------------------------------------------------------- cruzamento
function Cruzamento({ dados, erro, carregando }: ReturnType<typeof useApi<RespostaCruzamento>>) {
  if (erro) return <Aviso erro={erro} fonte="Cruzamento Meta × loja" />
  const a = dados?.atual
  const b = dados?.anterior
  const junto = (f: (l: DiaTotal, m: DiaMeta) => number | null) => dados?.diarioLoja.map((l, i) => f(l, dados.diarioMeta[i]))
  const dif = a?.roasMeta != null && a.roasReal ? (a.roasMeta / a.roasReal) * 100 : null
  return (
    <section className={`cruz${carregando && dados ? ' velado' : ''}`}>
      <div className="cruz-t"><h2 className="chart-title">Meta × loja</h2><p className="chart-sub">Loja inteira, sem filtro de marca.</p></div>
      <div className="kpi-grid quatro">
        <Kpi rotulo="ROAS real" tendencia={junto((l, m) => (m.investimento ? l.faturamento / m.investimento : null))} fonte="loja ÷ Meta" valor={vezes(a?.roasReal)} atual={a?.roasReal} anterior={b?.roasReal} fmt={vezes} carregando={!dados} />
        <Kpi rotulo="ROAS Meta" tendencia={junto((_, m) => (m.investimento ? m.valor / m.investimento : null))} fonte="pixel" valor={vezes(a?.roasMeta)} atual={a?.roasMeta} anterior={b?.roasMeta} fmt={vezes} carregando={!dados} />
        <Kpi rotulo="Pixel ÷ loja" tendencia={junto((l, m) => (l.faturamento ? (m.valor / l.faturamento) * 100 : null))} valor={perc(a?.fatiaMeta)} atual={a?.fatiaMeta} anterior={b?.fatiaMeta} sentido="neutro" fmt={perc} carregando={!dados}
          extra={dif === null ? null : <span>{dif > 100 ? 'O pixel atribui mais do que a loja vendeu: superestima.' : `O pixel atribui ${perc(dif)} de tudo o que a loja vendeu.`}</span>} />
        <Kpi rotulo="CAC" tendencia={junto((l, m) => (l.pedidos ? m.investimento / l.pedidos : null))} fonte="invest. ÷ pedidos" valor={brl(a?.cac)} atual={a?.cac} anterior={b?.cac} sentido="desce" fmt={brl} carregando={!dados}
          extra={a && <span>{brl0(a.investimento)} em {int(a.pedidos)} pedidos</span>} />
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- origem
function Origens({ fatias }: { fatias: OrigemFatia[] }) {
  const total = fatias.reduce((s, f) => s + f.valor, 0)
  if (!total) return <Vazio>Nenhuma venda no período.</Vazio>
  return (
    <>
      <ul className="barras">{fatias.map(f => (
        <li key={f.origem}>
          <div><span>{f.origem}</span><em>{int(f.pedidos)} ped.</em><strong>{brl0(f.valor)}</strong><b className="pc">{perc(f.pct)}</b></div>
          <i><b style={{ width: `${f.pct}%`, background: COR_ORIGEM[f.origem] }} /></i>
        </li>
      ))}</ul>
    </>
  )
}

function Rastreio({ d, utm }: { d: RespostaLoja; utm: RespostaEstoque['utm'] }) {
  const { fbclidSemUtm: n, fbclidSemUtmValor: v, semLanding } = d.rastreio
  const ruins = utm?.problemas.length ?? 0
  return (
    <div className="rast">
      {n > 0 && <p><i className="dot y" />{int(n)} {n === 1 ? 'pedido' : 'pedidos'} ({brl0(v)}) vieram de clique no Facebook ou Instagram sem UTM e contam como Instagram orgânico. Se forem de anúncio, o orgânico está inflado nesse valor.</p>}
      {semLanding > 0 && <p><i className="dot n" />{int(semLanding)} {semLanding === 1 ? 'pedido' : 'pedidos'} da loja sem landing_url contam como orgânico/direto.</p>}
      {utm && (ruins === 0
        ? <p><i className="dot g" />{utm.total ? `Nenhum problema de UTM nos ${int(utm.total)} anúncios ativos.` : 'Nenhum anúncio ativo agora para conferir a UTM.'}</p>
        : <details><summary><i className="dot r" />{ruins} de {utm.total} anúncios ativos com problema de UTM, {brl(utm.problemas.reduce((s, x) => s + x.gasto7d, 0))} gastos em 7 dias</summary>
          <ul>{utm.problemas.map((x, i) => <li key={i}><strong>{x.campanha} › {x.nome}</strong>: {x.motivo} ({brl(x.gasto7d)} em 7 dias)</li>)}</ul></details>)}
    </div>
  )
}

// ---------------------------------------------------------------- produtos e barras
function Produtos({ linhas }: { linhas: ProdutoLinha[] }) {
  const [por, setPor] = useState<'receita' | 'unidades'>('receita')
  const top = [...linhas].sort((a, b) => b[por] - a[por]).slice(0, 10)
  const max = top[0]?.[por] || 1
  return (
    <>
      <Pilulas rotulo="Ordenar produtos por" valor={por} onChange={setPor} opcoes={[{ v: 'receita', n: 'Por receita' }, { v: 'unidades', n: 'Por unidades' }]} />
      <ol className="prods">
        {top.map(p => (
          <li key={p.id}>
            <Miniatura src={p.imagem} alt="" />
            <div className="pr-c"><span title={p.nome}>{p.nome}</span><i><b style={{ width: `${(p[por] / max) * 100}%` }} /></i></div>
            <strong>{brl0(p.receita)}</strong><em>{int(p.unidades)} un.</em>
          </li>
        ))}
      </ol>
    </>
  )
}

function Barras({ itens }: { itens: { nome: string; valor: number; texto: string; sub?: string }[] }) {
  const max = Math.max(...itens.map(i => i.valor), 1)
  return <ul className="barras">{itens.map(i => <li key={i.nome}><div><span>{i.nome}</span><em>{i.sub}</em><strong>{i.texto}</strong></div><i><b style={{ width: `${(i.valor / max) * 100}%` }} /></i></li>)}</ul>
}

// ---------------------------------------------------------------- estoque
const dias = (v: number | null) => (v === null ? 'sem venda' : v < 1 ? 'menos de 1 dia' : `${int(Math.floor(v))} ${Math.floor(v) === 1 ? 'dia' : 'dias'}`)

function Estoque({ dados, erro, carregando, marca }: ReturnType<typeof useApi<RespostaEstoque>> & { marca: string }) {
  const [x, setX] = useState<number | null>(null)
  const [verRisco, setVerRisco] = useState(false)
  useEffect(() => {
    const s = Number(localStorage.getItem('gs_critico'))
    if (s > 0) setX(s)
  }, [])
  const colunas = useMemo((): Coluna<EstoqueProduto>[] => [
    { id: 'nome', nome: 'Produto', texto: true, valor: l => l.nome, celula: l => <div className="cel-nome"><Miniatura src={l.imagem} alt="" /><span title={l.nome}>{l.nome}</span></div> },
    { id: 'marca', nome: 'Marca', texto: true, valor: l => l.marca, celula: l => l.marca },
    { id: 'est', nome: 'Estoque', valor: l => l.estoque, celula: l => int(l.estoque) },
    { id: 'zer', nome: 'Variações zeradas', valor: l => l.zeradas / l.variantes, celula: l => `${l.zeradas} de ${l.variantes}` },
    { id: 'v30', nome: 'Vendas 30d', valor: l => l.vendidos30, celula: l => int(l.vendidos30) },
    { id: 'cob', nome: 'Cobertura', valor: l => l.cobertura, celula: l => dias(l.cobertura) },
  ], [])
  if (erro) return <Aviso erro={erro} fonte="Estoque" />
  if (!dados) return <Vazio>Carregando estoque…</Vazio>

  const critico = x ?? dados.criticoPadrao
  const mudar = (v: string) => {
    const n = Math.max(1, Math.floor(Number(v)) || 1)
    setX(n)
    localStorage.setItem('gs_critico', String(n))
  }
  const ps = dados.produtos.filter(p => !marca || p.marca === marca)
  const zerados = ps.filter(p => p.estoque === 0).sort((a, b) => b.vendidos30 - a.vendidos30)
  const criticos = ps.filter(p => p.estoque > 0 && p.estoque < critico)
  const comVenda = ps.filter(p => p.cobertura !== null && p.estoque > 0)
  const risco = dados.risco.filter(p => !marca || p.marca === marca)
  const marcas = dados.marcas.filter(m => !marca || m.marca === marca)
  const un = marcas.reduce((s, m) => s + m.unidades, 0)
  const media = ps.reduce((s, p) => s + p.mediaDia, 0)

  return (
    <div className={carregando ? 'velado' : ''}>
      <div className="kpi-grid cinco">
        <Kpi rotulo="Unidades em estoque" valor={int(un)} />
        <Kpi rotulo="SKUs ativos" valor={int(marcas.reduce((s, m) => s + m.skus, 0))} extra={dados.skusIlimitados > 0 && !marca ? <span>{int(dados.skusIlimitados)} sem controle de estoque</span> : null} />
        <Kpi rotulo="Produtos zerados" valor={int(zerados.length)} />
        <Kpi rotulo="Estoque crítico" valor={int(criticos.length)} extra={<label className="x">abaixo de <input type="number" min={1} value={critico} onChange={e => mudar(e.target.value)} aria-label="Limite do estoque crítico em unidades" /> un.</label>} />
        <Kpi rotulo="Cobertura geral" valor={dias(media ? un / media : null)} extra={<span>média de vendas dos últimos 30 dias</span>} />
      </div>
      {dados.gemeosIgnorados > 0 && <p className="nota">{int(dados.gemeosIgnorados)} {dados.gemeosIgnorados === 1 ? 'produto gêmeo' : 'produtos gêmeos'} da LP (final -lp) fora da contagem de estoque. As vendas deles somam no produto original.</p>}

      <Secao className={risco.length ? 'alerta' : ''} titulo="Anúncio rodando com produto acabando" sub={`Produto anunciado sem estoque ou com menos de ${dados.coberturaAlerta} dias de cobertura. Gasto dos últimos 7 dias, do maior para o menor.`}>
        {dados.riscoStatus === 'sem_meta' ? <Vazio>Conecte a Meta para cruzar os anúncios com o estoque.</Vazio>
          : dados.riscoStatus === 'erro' ? <Vazio>{dados.riscoErro}</Vazio>
          : !risco.length ? <Vazio>Nenhum produto anunciado está acabando.</Vazio>
          : <><ul className="risco">{(verRisco ? risco : risco.slice(0, 8)).map(p => (
            <li key={p.id}>
              <Miniatura src={p.imagem} alt="" />
              <div><strong>{p.nome}</strong><span>{p.anuncios.slice(0, 3).join(', ')}{p.anuncios.length > 3 ? ` e mais ${p.anuncios.length - 3}` : ''}</span></div>
              <span className={`al ${p.estoque === 0 ? 'r' : 'y'}`}>{p.estoque === 0 ? 'Sem estoque' : `${int(p.estoque)} un. · ${dias(p.cobertura)}`}</span>
              <em>{brl(p.gasto7d)} em anúncios</em>
            </li>
          ))}</ul>{risco.length > 8 && <button className="mais" onClick={() => setVerRisco(v => !v)}>{verRisco ? 'Mostrar menos' : `Mostrar todos (${risco.length})`}</button>}</>}
      </Secao>

      <div className="duas">
        <Secao titulo="Sem estoque" sub="Os que mais venderam nos últimos 30 dias primeiro.">
          {zerados.length ? <Tabela rotulo="Produtos sem estoque" linhas={zerados} colunas={colunas.filter(c => ['nome', 'marca', 'v30'].includes(c.id))} chave={l => l.id} ordem={{ id: 'v30', desc: true }} limite={8} /> : <Vazio>Nenhum produto zerado.</Vazio>}
        </Secao>
        <Secao titulo="Estoque por marca"><Barras itens={marcas.map(m => ({ nome: m.marca, valor: m.unidades, texto: `${int(m.unidades)} un.`, sub: `${int(m.skus)} SKUs` }))} /></Secao>
      </div>
      <Secao titulo="Estoque crítico" sub={`Produtos com 1 a ${critico - 1} unidades somando as variações.`}>
        {criticos.length ? <Tabela rotulo="Estoque crítico" linhas={criticos} colunas={colunas} chave={l => l.id} ordem={{ id: 'cob', desc: false }} limite={10} /> : <Vazio>Nenhum produto abaixo do limite.</Vazio>}
      </Secao>
      <Secao titulo="Cobertura em dias" sub="Estoque ÷ média diária de vendas dos últimos 30 dias, até ontem. Só produtos com venda.">
        {comVenda.length ? <Tabela rotulo="Cobertura em dias" linhas={comVenda} colunas={colunas} chave={l => l.id} ordem={{ id: 'cob', desc: false }} limite={12} /> : <Vazio>Nenhum produto com venda nos últimos 30 dias.</Vazio>}
      </Secao>
    </div>
  )
}
