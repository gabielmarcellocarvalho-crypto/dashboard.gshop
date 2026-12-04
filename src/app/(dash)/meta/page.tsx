'use client'
import { useEffect, useMemo, useState } from 'react'
import { usePeriodo } from '@/hooks/periodo'
import { useApi } from '@/hooks/useApi'
import { COR, PainelGrafico, type Rodape, type Serie } from '@/components/Grafico'
import Tabela, { type Coluna } from '@/components/Tabela'
import { Aviso, Kpi, Miniatura, Pilulas, Secao, Selecao, Semaforo, Vazio } from '@/components/ui'
import { brl, brl0, dec, eixoBrl, hora, int, perc, perc2, variacao, vezes } from '@/lib/formato'
import { listaDias, periodoAnterior } from '@/lib/datas'
import type { CampanhaHoje, CampanhaLinha, Criativo, DiaMeta, MetaKpis, RespostaCriativos, RespostaHoje, RespostaLojaDiaria, RespostaMeta, VerbaFatia } from '@/lib/types'

type Visao = 'paga' | 'geral' | 'comparar'
const EIXOS = { esq: { titulo: 'Investimento', fmt: eixoBrl }, dir: { titulo: 'Faturamento', fmt: eixoBrl } }

export default function TelaMeta() {
  const { de, ate, versao, setCarimbo, setDemo } = usePeriodo()
  const [conta, setConta] = useState('')
  const [campanha, setCampanha] = useState('')
  const [versaoHoje, setVersaoHoje] = useState(0)

  const filtro = new URLSearchParams(Object.entries({ conta, campanha }).filter(([, v]) => v)).toString()
  const per = `de=${de}&ate=${ate}${filtro ? `&${filtro}` : ''}`
  const meta = useApi<RespostaMeta>(`/api/meta?${per}`, versao)
  const hoje = useApi<RespostaHoje>(`/api/meta/hoje${filtro ? `?${filtro}` : ''}`, versao + versaoHoje)
  const criativos = useApi<RespostaCriativos>(`/api/meta/criativos?${per}`, versao)
  const loja = useApi<RespostaLojaDiaria>(`/api/nuvemshop/diario?de=${de}&ate=${ate}`, versao)

  const d = meta.dados
  useEffect(() => {
    setCarimbo(d?.atualizadoEm ?? null)
    setDemo(d?.fonte === 'demo')
  }, [d, setCarimbo, setDemo])

  if (meta.erro) return <Aviso erro={meta.erro} fonte="Meta Ads" />
  const a = d?.atual
  const b = d?.anterior
  const c = !d
  const tend = (f: (x: DiaMeta) => number | null) => d?.diario.map(f)

  return (
    <div className={meta.carregando && d ? 'velado' : ''}>
      <div className="filtros">
        {(d?.opcoes.contas.length ?? 0) > 1 && (
          <Selecao rotulo="Conta" valor={conta} onChange={v => { setConta(v); setCampanha('') }} opcoes={[{ v: '', n: 'Todas' }, ...d!.opcoes.contas.map(x => ({ v: x.id, n: x.nome }))]} />
        )}
        <Selecao rotulo="Campanha" valor={campanha} onChange={setCampanha} opcoes={[{ v: '', n: 'Todas' },
          ...(d?.opcoes.campanhas ?? []).filter(x => !conta || x.conta === conta).map(x => ({ v: x.id, n: x.nome }))]} />
      </div>
      {d?.avisos.map(x => <div key={x} className="aviso y"><strong>Atenção</strong><span>{x}</span></div>)}

      <div className="kpi-grid seis">
        <Kpi rotulo="Investimento" tendencia={tend(x => x.investimento)} valor={brl(a?.investimento)} atual={a?.investimento} anterior={b?.investimento} fmt={brl0} sentido="neutro" carregando={c} />
        <Kpi rotulo="Compras" tendencia={tend(x => x.compras)} valor={int(a?.compras)} atual={a?.compras} anterior={b?.compras} fmt={int} carregando={c} />
        <Kpi rotulo="Valor de conversão" tendencia={tend(x => x.valor)} valor={brl(a?.valor)} atual={a?.valor} anterior={b?.valor} fmt={brl0} carregando={c} />
        <Kpi rotulo="ROAS" tendencia={tend(x => (x.investimento ? x.valor / x.investimento : null))} valor={vezes(a?.roas)} atual={a?.roas} anterior={b?.roas} fmt={vezes} carregando={c} extra={d && <Semaforo roas={a?.roas} meta={d.roasMeta} texto={`meta ${vezes(d.roasMeta)}`} />} />
        <Kpi rotulo="CPA" tendencia={tend(x => (x.compras ? x.investimento / x.compras : null))} valor={brl(a?.cpa)} atual={a?.cpa} anterior={b?.cpa} fmt={brl} sentido="desce" carregando={c} />
        <Kpi rotulo="Adições ao carrinho" tendencia={tend(x => x.carrinho)} valor={int(a?.carrinho)} atual={a?.carrinho} anterior={b?.carrinho} fmt={int} carregando={c} />
      </div>
      <div className="kpi-grid nove">
        <Kpi pequeno rotulo="Custo por carrinho" valor={brl(a?.custoCarrinho)} atual={a?.custoCarrinho} anterior={b?.custoCarrinho} sentido="desce" carregando={c} />
        <Kpi pequeno rotulo="Checkouts" valor={int(a?.checkout)} atual={a?.checkout} anterior={b?.checkout} carregando={c} />
        <Kpi pequeno rotulo="CTR (link)" valor={perc2(a?.ctr)} atual={a?.ctr} anterior={b?.ctr} carregando={c} />
        <Kpi pequeno rotulo="CPC (link)" valor={brl(a?.cpc)} atual={a?.cpc} anterior={b?.cpc} sentido="desce" carregando={c} />
        <Kpi pequeno rotulo="CPM" valor={brl(a?.cpm)} atual={a?.cpm} anterior={b?.cpm} sentido="desce" carregando={c} />
        <Kpi pequeno rotulo="Frequência" valor={dec(a?.frequencia)} atual={a?.frequencia} anterior={b?.frequencia} sentido="desce" carregando={c} />
        <Kpi pequeno rotulo="Alcance" valor={int(a?.alcance)} atual={a?.alcance} anterior={b?.alcance} carregando={c} />
        <Kpi pequeno rotulo="LPV" valor={int(a?.lpv)} atual={a?.lpv} anterior={b?.lpv} carregando={c} />
        <Kpi pequeno rotulo="Taxa de conexão" valor={perc(a?.conexao)} atual={a?.conexao} anterior={b?.conexao} carregando={c} />
      </div>
      {d?.alcanceSomado && <p className="nota">Alcance e frequência somam as contas: a mesma pessoa pode contar mais de uma vez.</p>}

      <AtivasHoje {...hoje} atualizar={() => setVersaoHoje(v => v + 1)} />

      <Principal meta={d} loja={loja.dados} erroLoja={loja.erro?.erro ?? null} filtrado={Boolean(filtro)} de={de} ate={ate} />

      <div className="duas">
        <Secao titulo="Funil de conversão" sub="Da impressão à compra. O percentual é a queda em relação à etapa anterior.">{a ? <Funil k={a} /> : <Vazio>Carregando…</Vazio>}</Secao>
        <Secao titulo="Distribuição de verba" sub="Real contra o ideal, pelo nome do conjunto e da campanha.">{d ? <Verba fatias={d.verba} /> : <Vazio>Carregando…</Vazio>}</Secao>
      </div>

      <Secao titulo="Campanhas no período" sub={d && `Semáforo de ROAS: verde a partir de ${vezes(d.roasMeta)}, amarelo a partir de ${vezes(d.roasMeta * 0.7)}, vermelho abaixo.`}>
        {d ? d.campanhas.length ? <Campanhas linhas={d.campanhas} meta={d.roasMeta} /> : <Vazio>Nenhuma campanha com entrega neste período e filtro.</Vazio> : <Vazio>Carregando…</Vazio>}
      </Secao>

      <Secao titulo="Top criativos" sub="Os 12 com maior gasto. Hook = reproduções de 3s ÷ impressões. Hold = ThruPlays ÷ reproduções de 3s." velando={criativos.carregando && !!criativos.dados}>
        {criativos.erro ? <Aviso erro={criativos.erro} fonte="Criativos" /> : !criativos.dados ? <Vazio>Carregando…</Vazio>
          : criativos.dados.criativos.length ? <Criativos lista={criativos.dados.criativos} meta={criativos.dados.roasMeta} /> : <Vazio>Nenhum anúncio com gasto neste período e filtro.</Vazio>}
      </Secao>
    </div>
  )
}

// ---------------------------------------------------------------- campanhas ativas hoje
function AtivasHoje({ dados, erro, carregando, atualizar }: ReturnType<typeof useApi<RespostaHoje>> & { atualizar: () => void }) {
  const colunas = useMemo((): Coluna<CampanhaHoje>[] => [
    { id: 'nome', nome: 'Campanha', texto: true, valor: l => l.nome, celula: l => <div className="cel-nome"><span title={l.nome}>{l.nome}</span></div> },
    { id: 'orc', nome: 'Orçamento/dia', valor: l => l.orcamento, celula: l => l.orcamentoTipo === 'vitalicio' ? <span title="Orçamento vitalício">{brl0(l.orcamento)} total</span> : brl0(l.orcamento) },
    { id: 'gasto', nome: 'Gasto hoje', valor: l => l.investimento, celula: l => brl(l.investimento) },
    { id: 'cons', nome: 'Consumo', valor: l => l.consumo, celula: l => l.consumo === null ? '—' : <span className="cons"><i><b className={l.alertas.some(x => x.tipo === 'orcamento') ? 'y' : ''} style={{ width: `${Math.min(100, l.consumo)}%` }} /></i>{perc(l.consumo)}</span> },
    { id: 'compras', nome: 'Compras', valor: l => l.compras, celula: l => int(l.compras) },
    { id: 'cpa', nome: 'CPA', valor: l => l.cpa, celula: l => brl(l.cpa) },
    { id: 'roas', nome: 'ROAS', valor: l => l.roas, celula: l => <Semaforo roas={l.investimento ? l.roas : null} meta={dados?.roasMeta ?? 0} texto={vezes(l.roas)} /> },
    { id: 'atc', nome: 'Carrinho', valor: l => l.carrinho, celula: l => int(l.carrinho) },
    { id: 'ctr', nome: 'CTR', valor: l => l.ctr, celula: l => perc2(l.ctr) },
    { id: 'freq', nome: 'Freq.', valor: l => l.frequencia, celula: l => dec(l.frequencia) },
    { id: 'al', nome: 'Alertas', texto: true, valor: l => -l.alertas.length, celula: l => l.alertas.length ? <div className="als">{l.alertas.map(x => <span key={x.tipo} className={`al ${x.grave ? 'r' : 'y'}`}>{x.texto}</span>)}</div> : <span className="kc-meta">ok</span> },
  ], [dados?.roasMeta])
  return (
    <Secao titulo="Campanhas ativas hoje" sub="Os números de hoje na Meta chegam com algumas horas de atraso." velando={carregando && !!dados}
      lado={<div className="lado"><span className="kc-meta">{dados ? `Última atualização às ${hora(dados.atualizadoEm)}` : ''}</span><button className="btn-sec" onClick={atualizar} disabled={carregando}>{carregando ? 'Atualizando…' : 'Atualizar agora'}</button></div>}>
      {erro ? <Aviso erro={erro} fonte="Campanhas de hoje" /> : !dados ? <Vazio>Carregando…</Vazio>
        : dados.campanhas.length ? <Tabela rotulo="Campanhas ativas hoje" linhas={dados.campanhas} colunas={colunas} chave={l => l.id} ordem={{ id: 'gasto', desc: true }} limite={12} /> : <Vazio>Nenhuma campanha ativa agora com este filtro.</Vazio>}
    </Secao>
  )
}

// ---------------------------------------------------------------- gráfico principal
function Principal({ meta, loja, erroLoja, filtrado, de, ate }: { meta: RespostaMeta | null; loja: RespostaLojaDiaria | null; erroLoja: string | null; filtrado: boolean; de: string; ate: string }) {
  const [visao, setVisao] = useState<Visao>('paga')
  const dias = useMemo(() => listaDias(de, ate), [de, ate])
  const diasAnt = useMemo(() => { const p = periodoAnterior(de, ate); return listaDias(p.deAnt, p.ateAnt) }, [de, ate])
  const { inv, pago, geral, pagoAnt, geralAnt } = useMemo(() => {
    const m = new Map([...(meta?.diario ?? []), ...(meta?.diarioAnt ?? [])].map(x => [x.dia, x]))
    const l = new Map([...(loja?.diarioLoja ?? []), ...(loja?.diarioLojaAnt ?? [])].map(x => [x.dia, x.faturamento]))
    const v = (d: string) => m.get(d)?.valor ?? 0
    const g = (d: string) => l.get(d) ?? 0
    return { inv: dias.map(x => m.get(x)?.investimento ?? 0), pago: dias.map(v), geral: dias.map(g), pagoAnt: diasAnt.map(v), geralAnt: diasAnt.map(g) }
  }, [dias, diasAnt, meta, loja])
  const temLoja = Boolean(loja)

  const series = useMemo((): Serie[] => {
    const gasto: Serie = { nome: 'Investimento', dados: inv, cor: COR.invest, eixo: 'esq', fmt: brl }
    const linhaMeta: Serie = { nome: 'Faturamento atribuído à Meta', dados: pago, cor: COR.meta, eixo: 'dir', fmt: brl, area: visao === 'paga' }
    const linhaLoja: Serie = { nome: 'Faturamento da loja', dados: geral, cor: COR.loja, eixo: 'dir', fmt: brl, area: visao === 'geral', preencherAte: visao === 'comparar' ? 2 : undefined }
    const ant = (dados: number[]): Serie => ({ nome: 'Período anterior', dados, cor: COR.fantasma, eixo: 'dir', fmt: brl, anterior: diasAnt })
    if (visao === 'paga') return [gasto, linhaMeta, ant(pagoAnt)]
    if (visao === 'geral') return temLoja ? [gasto, linhaLoja, ant(geralAnt)] : [gasto]
    return temLoja ? [gasto, linhaLoja, linhaMeta] : [gasto, linhaMeta]
  }, [visao, inv, pago, geral, pagoAnt, geralAnt, temLoja, diasAnt])

  const rodape = (i: number): Rodape | null => {
    if (visao === 'comparar') return temLoja ? { texto: `Diferença: ${brl(geral[i] - pago[i])}`, tom: pago[i] > geral[i] ? 'dn' : 'nt' } : null
    const v = visao === 'paga' ? variacao(pago[i], pagoAnt[i]) : temLoja ? variacao(geral[i], geralAnt[i]) : null
    return v === null ? null : { texto: `${v >= 0 ? '+' : '−'}${perc(Math.abs(v))} vs. anterior`, tom: v >= 0 ? 'up' : 'dn' }
  }

  const soma = (v: number[]) => v.reduce((x, y) => x + y, 0)
  const tp = soma(pago)
  const tg = soma(geral)
  const acima = dias.filter((_, i) => pago[i] > geral[i]).length
  const destaque = visao === 'paga' ? { valor: brl(tp), atual: tp, anterior: soma(pagoAnt) } : visao === 'geral' && temLoja ? { valor: brl(tg), atual: tg, anterior: soma(geralAnt) } : undefined

  return (
    <PainelGrafico titulo="Investimento × faturamento por dia" sub="Fuso América/São Paulo nas duas fontes. Cada eixo tem a própria escala." destaque={destaque} pronto={Boolean(meta)}
      dias={dias} series={series} eixos={EIXOS} rodape={rodape} altura={320} alt="Linhas de investimento e faturamento por dia"
      antes={<>
        <Pilulas rotulo="Visão do gráfico" valor={visao} onChange={setVisao} opcoes={[{ v: 'paga', n: 'Mídia paga' }, { v: 'geral', n: 'Geral' }, { v: 'comparar', n: 'Comparar' }]} />
        {visao !== 'paga' && !temLoja && <p className="nota y">{erroLoja ?? 'Carregando faturamento da loja…'}</p>}
        {visao === 'comparar' && temLoja && <p className="nota">A área entre as linhas é a diferença. Em vermelho, o dia em que o pixel atribuiu mais do que a loja vendeu.</p>}
        {filtrado && visao !== 'paga' && <p className="nota">O filtro vale só para a Meta. O faturamento da loja é sempre o total.</p>}
      </>}
      depois={visao === 'comparar' && temLoja && (
        <div className="resumo">
          <div><span>Loja (tudo)</span><strong>{brl(tg)}</strong></div>
          <div><span>Atribuído à Meta</span><strong>{brl(tp)}</strong><em>{perc(tg ? (tp / tg) * 100 : null)} da loja</em></div>
          <div><span>Diferença</span><strong>{brl(tg - tp)}</strong><em>{tg >= tp ? 'orgânico e outros canais' : 'o pixel atribui mais do que a loja vendeu'}</em></div>
          <div><span>Dias com pixel acima da loja</span><strong>{acima} de {dias.length}</strong><em>{acima ? 'sinal de superatribuição' : 'nenhum sinal de superatribuição'}</em></div>
        </div>
      )} />
  )
}

// ---------------------------------------------------------------- funil
function Funil({ k }: { k: MetaKpis }) {
  const et: [string, number][] = [['Impressões', k.impressoes], ['Cliques no link', k.cliques], ['LPV', k.lpv], ['Add to cart', k.carrinho], ['Checkout', k.checkout], ['Compra', k.compras]]
  if (!k.impressoes) return <Vazio>Sem impressões neste período e filtro.</Vazio>
  // Impressões são centenas de vezes maiores: a largura é em escala log, só para dar leitura; o número manda.
  const larg = (v: number) => (v > 0 ? Math.max(4, (Math.log10(v + 1) / Math.log10(k.impressoes + 1)) * 100) : 0)
  return (
    <>
      <ol className="funil">
        {et.map(([nome, v], i) => {
          const ant = i ? et[i - 1][1] : 0
          const q = i && ant > 0 ? (1 - v / ant) * 100 : null
          return (
            <li key={nome}>
              <span className="fn-n">{nome}</span>
              <span className="fn-b"><i style={{ width: `${larg(v)}%` }} /></span>
              <span className="fn-v">{int(v)}</span>
              <span className="fn-q">{i === 0 ? '' : q === null ? '—' : q >= 0 ? `queda ${perc2(q)}` : `alta ${perc2(-q)}`}</span>
            </li>
          )
        })}
      </ol>
      <p className="nota">Largura das barras em escala logarítmica.</p>
    </>
  )
}

// ---------------------------------------------------------------- verba
function Verba({ fatias }: { fatias: VerbaFatia[] }) {
  const total = fatias.reduce((s, f) => s + f.valor, 0)
  if (!total) return <Vazio>Sem gasto neste período e filtro.</Vazio>
  return (
    <>
      <ul className="verba">
        {fatias.map(f => {
          const st = !f.ideal ? null : f.pct < f.ideal[0] ? 'abaixo' : f.pct > f.ideal[1] ? 'acima' : 'ok'
          return (
            <li key={f.publico}>
              <div className="vb-t"><strong>{f.publico}</strong><span>{perc(f.pct)} · {brl0(f.valor)}</span></div>
              <div className="vb-b">
                {f.ideal && <i className="vb-i" style={{ left: `${f.ideal[0]}%`, width: `${f.ideal[1] - f.ideal[0]}%` }} />}
                <i className="vb-r" style={{ width: `${Math.min(100, f.pct)}%` }} />
              </div>
              <div className="vb-s">{f.ideal
                ? <><i className={`dot ${st === 'ok' ? 'g' : 'y'}`} />ideal {f.ideal[0]}–{f.ideal[1]}%: {st === 'ok' ? 'dentro da faixa' : st === 'abaixo' ? `faltam ${perc(f.ideal[0] - f.pct).replace('%', ' p.p.')}` : `sobram ${perc(f.pct - f.ideal[1]).replace('%', ' p.p.')}`}</>
                : <>O nome do conjunto e da campanha não diz o público.</>}</div>
            </li>
          )
        })}
      </ul>
      <p className="nota">A faixa clara atrás da barra é o ideal.</p>
    </>
  )
}

// ---------------------------------------------------------------- tabelas
function Campanhas({ linhas, meta }: { linhas: CampanhaLinha[]; meta: number }) {
  const colunas = useMemo((): Coluna<CampanhaLinha>[] => [
    { id: 'nome', nome: 'Campanha', texto: true, valor: l => l.nome, celula: l => <div className="cel-nome"><span title={l.nome}>{l.nome}</span></div> },
    { id: 'gasto', nome: 'Gasto', valor: l => l.investimento, celula: l => brl(l.investimento) },
    { id: 'compras', nome: 'Compras', valor: l => l.compras, celula: l => int(l.compras) },
    { id: 'cpa', nome: 'CPA', valor: l => l.cpa, celula: l => brl(l.cpa) },
    { id: 'roas', nome: 'ROAS', valor: l => l.roas, celula: l => <Semaforo roas={l.roas} meta={meta} texto={vezes(l.roas)} /> },
    { id: 'ctr', nome: 'CTR', valor: l => l.ctr, celula: l => perc2(l.ctr) },
    { id: 'freq', nome: 'Frequência', valor: l => l.frequencia, celula: l => dec(l.frequencia) },
  ], [meta])
  return <Tabela rotulo="Campanhas no período" linhas={linhas} colunas={colunas} chave={l => l.id} ordem={{ id: 'gasto', desc: true }} limite={15} />
}

function Criativos({ lista, meta }: { lista: Criativo[]; meta: number }) {
  return (
    <div className="criativos">
      {lista.map(c => (
        <article key={c.id} className="cri">
          <div className="cri-m">
            <Miniatura src={c.thumb} alt="" />
            {c.link && <a href={c.link} target="_blank" rel="noreferrer">Ver no Instagram</a>}
          </div>
          <div className="cri-c">
            <h3 title={c.nome}>{c.nome}</h3>
            <p title={c.campanha}>{c.campanha}</p>
            <dl>
              <div><dt>Gasto</dt><dd>{brl(c.investimento)}</dd></div>
              <div><dt>Compras</dt><dd>{int(c.compras)}</dd></div>
              <div><dt>CPA</dt><dd>{brl(c.cpa)}</dd></div>
              <div><dt>ROAS</dt><dd><Semaforo roas={c.roas} meta={meta} texto={vezes(c.roas)} /></dd></div>
            </dl>
            <div className="taxas">
              {c.video ? <><Taxa nome="Hook" v={c.hook} max={50} /><Taxa nome="Hold" v={c.hold} max={50} /></> : <span className="kc-meta">Imagem: sem hook e hold</span>}
            </div>
          </div>
        </article>
      ))}
    </div>
  )
}
const Taxa = ({ nome, v, max }: { nome: string; v: number | null; max: number }) => (
  <div className="taxa"><span>{nome}</span><i><b style={{ width: `${Math.min(100, ((v ?? 0) / max) * 100)}%` }} /></i><strong>{perc(v)}</strong></div>
)
