'use client'
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { usePeriodo } from '@/hooks/periodo'
import { useApi } from '@/hooks/useApi'
import { COR, PainelGrafico, type Serie } from '@/components/Grafico'
import Tabela, { type Coluna } from '@/components/Tabela'
import { Aviso, Kpi, Pilulas, Secao, Vazio } from '@/components/ui'
import { brl, brl0, int, perc, perc2, variacao } from '@/lib/formato'
import { CENTRO_UF, MAPA_UF, MAPA_VIEWBOX } from '@/components/mapaBrasil'
import type { DiaGA, EstadoGA, EventoGA, ItemGA, PaginaGA, RespostaGA4, SegGA, VistaGA } from '@/lib/types'

type Aba = 'geo' | 'disp' | 'aq' | 'pag' | 'prod' | 'hora' | 'pub' | 'busca' | 'track'
const ABAS: { v: Aba; n: string }[] = [
  { v: 'geo', n: 'Geografia' }, { v: 'disp', n: 'Dispositivos' }, { v: 'aq', n: 'Aquisição' }, { v: 'pag', n: 'Páginas' },
  { v: 'prod', n: 'Produtos' }, { v: 'hora', n: 'Horários' }, { v: 'pub', n: 'Público' }, { v: 'busca', n: 'Busca e cupons' }, { v: 'track', n: 'Saúde do tracking' },
]
const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null)
function tempo(s: number | null | undefined) {
  if (s === null || s === undefined || !Number.isFinite(s)) return '—'
  const t = Math.round(s)
  return t < 60 ? `${t} s` : `${Math.floor(t / 60)} min ${String(t % 60).padStart(2, '0')} s`
}

export default function TelaGA4() {
  const { de, ate, versao, setCarimbo, setDemo } = usePeriodo()
  const simular = useSearchParams().get('simular') === '1'
  const [aba, setAba] = useState<Aba>('geo')
  const r = useApi<RespostaGA4>(`/api/ga4?de=${de}&ate=${ate}${simular ? '&simular=1' : ''}`, versao)
  const d = r.dados
  useEffect(() => {
    setCarimbo(d?.atualizadoEm ?? null)
    setDemo(false)
  }, [d, setCarimbo, setDemo])

  if (r.erro) return (
    <>
      <Aviso erro={r.erro} fonte="Google Analytics" />
      {r.erro.codigo === 'nao_configurado' && <p className="nota">Quer ver como a tela fica antes de conectar? <Link href="/ga4?simular=1">Abrir com dados fictícios</Link>.</p>}
    </>
  )
  const a = d?.atual
  const b = d?.anterior
  const c = !d
  const tend = (f: (x: DiaGA) => number | null) => d?.diario.map(f)
  const falha = (...ids: string[]) => ids.map(id => d?.falhas[id]).filter(Boolean).map(m => <p key={m} className="nota y">Relatório indisponível: {m}</p>)

  return (
    <div className={r.carregando && d ? 'velado' : ''}>
      {d?.simulado && <div className="aviso y" role="status"><strong>Simulação</strong><span>Dados fictícios para ver o layout. <Link href="/ga4">Voltar aos dados reais</Link>.</span></div>}
      <div className="kpi-grid seis">
        <Kpi rotulo="Sessões" fonte="GA4" tendencia={tend(x => x.sessoes)} valor={int(a?.sessoes)} atual={a?.sessoes} anterior={b?.sessoes} fmt={int} carregando={c} />
        <Kpi rotulo="Usuários" fonte="GA4" valor={int(a?.usuarios)} atual={a?.usuarios} anterior={b?.usuarios} fmt={int} carregando={c} extra={a && `${perc(pct(a.novos, a.usuarios))} novos`} />
        <Kpi rotulo="Compras" fonte="GA4" tendencia={tend(x => x.compras)} valor={int(a?.compras)} atual={a?.compras} anterior={b?.compras} fmt={int} carregando={c} />
        <Kpi rotulo="Receita" fonte="GA4" tendencia={tend(x => x.receita)} valor={brl(a?.receita)} atual={a?.receita} anterior={b?.receita} fmt={brl0} carregando={c} />
        <Kpi rotulo="Conversão" fonte="compras ÷ sessões" tendencia={tend(x => pct(x.compras, x.sessoes))} valor={perc2(a?.conv)} atual={a?.conv} anterior={b?.conv} fmt={perc2} carregando={c} />
        <Kpi rotulo="Engajamento" fonte="GA4" valor={perc(a?.engajamento)} atual={a?.engajamento} anterior={b?.engajamento} fmt={perc} carregando={c} extra={a && `sessão média ${tempo(a.duracao)}`} />
      </div>

      <div className="filtros ga-abas"><Pilulas rotulo="Seção do GA4" opcoes={ABAS} valor={aba} onChange={setAba} /></div>
      {!d ? <Vazio>Carregando o Google Analytics…</Vazio> : <>
        {aba === 'geo' && <Geografia d={d} falha={falha('estados', 'cidades')} />}
        {aba === 'disp' && <>
          {falha('dispositivos', 'sistemas', 'navegadores', 'resolucoes')}
          <Secao titulo="Celular, computador e tablet" sub="Participação nas sessões, conversão e receita de cada tipo de aparelho."><Divisao linhas={d.dispositivos} /></Secao>
          <div className="tres">
            <Secao titulo="Sistema operacional"><SegTabela linhas={d.sistemas} nome="Sistema" limite={8} compacta /></Secao>
            <Secao titulo="Navegador"><SegTabela linhas={d.navegadores} nome="Navegador" limite={8} compacta /></Secao>
            <Secao titulo="Resolução de tela"><SegTabela linhas={d.resolucoes} nome="Resolução" limite={8} compacta /></Secao>
          </div>
        </>}
        {aba === 'aq' && <>
          {falha('canais', 'origens', 'campanhas', 'conteudos')}
          <Secao titulo="Canais" sub="Agrupamento padrão do GA4 pela origem da sessão."><SegTabela linhas={d.canais} nome="Canal" /></Secao>
          <Secao titulo="Origem / mídia" sub="utm_source / utm_medium, ou o que o GA4 identificou sem UTM."><SegTabela linhas={d.origens} nome="Origem / mídia" limite={12} /></Secao>
          <div className="duas">
            <Secao titulo="Campanhas (utm_campaign)"><SegTabela linhas={d.campanhas} nome="Campanha" limite={10} /></Secao>
            <Secao titulo="Conteúdo do anúncio (utm_content)"><SegTabela linhas={d.conteudos} nome="Conteúdo" limite={10} /></Secao>
          </div>
        </>}
        {aba === 'pag' && <>
          {falha('entradas', 'paginas')}
          <Secao titulo="Páginas de entrada" sub="Onde a sessão começou. Rejeição = sessão sem engajamento (o GA4 não informa taxa de saída pela API)."><Entradas linhas={d.entradas} /></Secao>
          <Secao titulo="Páginas mais vistas"><Vistas linhas={d.paginas} /></Secao>
        </>}
        {aba === 'prod' && <Produtos d={d} falha={falha('itens', 'marcas', 'categorias')} />}
        {aba === 'hora' && <Secao titulo="Dia da semana × hora" sub="Quando o público entra e quando compra. Horário da propriedade do GA4.">{falha('horas')}<MapaHoras horas={d.horas} /></Secao>}
        {aba === 'pub' && <Publico d={d} falha={falha('novos', 'idades', 'generos')} />}
        {aba === 'busca' && <div className="duas">
          <Secao titulo="O que as pessoas pesquisam no site" sub="Evento view_search_results.">{falha('buscas')}<Buscas linhas={d.buscas} /></Secao>
          <Secao titulo="Cupons que convertem" sub="Cupom informado no evento purchase.">{falha('cupons')}<Cupons linhas={d.cupons} /></Secao>
        </div>}
        {aba === 'track' && <Tracking d={d} falha={falha('eventos', 'diario')} />}
      </>}
    </div>
  )
}

// ---------------------------------------------------------------- tabelas
function Fatia({ v, total }: { v: number; total: number }) {
  const p = pct(v, total) ?? 0
  return <span className="cons"><i><b style={{ width: `${p}%` }} /></i>{perc(p)}</span>
}

function SegTabela({ linhas, nome, limite = 15, compacta }: { linhas: SegGA[]; nome: string; limite?: number; compacta?: boolean }) {
  if (!linhas.length) return <Vazio>Sem dados no período.</Vazio>
  const total = linhas.reduce((s, l) => s + l.sessoes, 0)
  // Em coluna estreita: a participação vai junto das sessões e as compras saem (a conversão já diz).
  const cols: Coluna<SegGA>[] = compacta ? [
    { id: 'nome', nome, texto: true, valor: l => l.nome, celula: l => <span className="ga-nome" title={l.nome}>{l.nome}</span> },
    { id: 's', nome: 'Sessões', valor: l => l.sessoes, celula: l => <>{int(l.sessoes)} <small className="ga-pc">{perc(pct(l.sessoes, total))}</small></> },
    { id: 'cv', nome: 'Conv.', valor: l => l.conv, celula: l => perc2(l.conv) },
    { id: 'r', nome: 'Receita', valor: l => l.receita, celula: l => brl0(l.receita) },
  ] : [
    { id: 'nome', nome, texto: true, valor: l => l.nome, celula: l => <span className="ga-nome" title={l.nome}>{l.nome}</span> },
    { id: 's', nome: 'Sessões', valor: l => l.sessoes, celula: l => int(l.sessoes) },
    { id: 'p', nome: '% das sessões', valor: l => l.sessoes, celula: l => <Fatia v={l.sessoes} total={total} /> },
    { id: 'c', nome: 'Compras', valor: l => l.compras, celula: l => int(l.compras) },
    { id: 'cv', nome: 'Conversão', valor: l => l.conv, celula: l => perc2(l.conv) },
    { id: 'r', nome: 'Receita', valor: l => l.receita, celula: l => brl(l.receita) },
  ]
  return <Tabela rotulo={nome} linhas={linhas} colunas={cols} chave={l => l.nome} ordem={{ id: 's', desc: true }} limite={limite} />
}

function Divisao({ linhas }: { linhas: SegGA[] }) {
  if (!linhas.length) return <Vazio>Sem dados no período.</Vazio>
  const s = linhas.reduce((a, l) => a + l.sessoes, 0)
  const r = linhas.reduce((a, l) => a + l.receita, 0)
  return (
    <ul className="ga-div">
      {linhas.map(l => (
        <li key={l.nome}>
          <strong>{l.nome}</strong>
          <div><span>Sessões</span><em>{perc(pct(l.sessoes, s))}</em><i><b style={{ width: `${pct(l.sessoes, s) ?? 0}%` }} /></i><small>{int(l.sessoes)}</small></div>
          <div><span>Receita</span><em>{perc(pct(l.receita, r))}</em><i><b style={{ width: `${pct(l.receita, r) ?? 0}%` }} /></i><small>{brl0(l.receita)}</small></div>
          <p>Conversão <strong>{perc2(l.conv)}</strong> · {int(l.compras)} compras</p>
        </li>
      ))}
    </ul>
  )
}

function Entradas({ linhas }: { linhas: PaginaGA[] }) {
  if (!linhas.length) return <Vazio>Sem dados no período.</Vazio>
  const cols: Coluna<PaginaGA>[] = [
    { id: 'c', nome: 'Página', texto: true, valor: l => l.caminho, celula: l => <span className="ga-nome ga-url" title={l.caminho}>{l.caminho}</span> },
    { id: 's', nome: 'Sessões', valor: l => l.sessoes, celula: l => int(l.sessoes) },
    { id: 'e', nome: 'Engajamento', valor: l => l.engajamento, celula: l => perc(l.engajamento) },
    { id: 'rj', nome: 'Rejeição', valor: l => l.rejeicao, celula: l => perc(l.rejeicao) },
    { id: 'd', nome: 'Duração média', valor: l => l.duracao, celula: l => tempo(l.duracao) },
    { id: 'cp', nome: 'Compras', valor: l => l.compras, celula: l => int(l.compras) },
    { id: 'cv', nome: 'Conversão', valor: l => pct(l.compras, l.sessoes), celula: l => perc2(pct(l.compras, l.sessoes)) },
  ]
  return <Tabela rotulo="Páginas de entrada" linhas={linhas} colunas={cols} chave={l => l.caminho} ordem={{ id: 's', desc: true }} limite={12} />
}

function Vistas({ linhas }: { linhas: VistaGA[] }) {
  if (!linhas.length) return <Vazio>Sem dados no período.</Vazio>
  const total = linhas.reduce((s, l) => s + l.views, 0)
  const cols: Coluna<VistaGA>[] = [
    { id: 'c', nome: 'Página', texto: true, valor: l => l.caminho, celula: l => <span className="ga-nome ga-url" title={l.caminho}>{l.caminho}</span> },
    { id: 'v', nome: 'Visualizações', valor: l => l.views, celula: l => int(l.views) },
    { id: 'p', nome: '% das visualizações', valor: l => l.views, celula: l => <Fatia v={l.views} total={total} /> },
    { id: 'u', nome: 'Usuários', valor: l => l.usuarios, celula: l => int(l.usuarios) },
    { id: 't', nome: 'Tempo por usuário', valor: l => l.tempo, celula: l => tempo(l.tempo) },
  ]
  return <Tabela rotulo="Páginas mais vistas" linhas={linhas} colunas={cols} chave={l => l.caminho} ordem={{ id: 'v', desc: true }} limite={12} />
}

// ---------------------------------------------------------------- geografia
// Estados pequenos: sigla menor (DF fica sem sigla, está dentro de GO e aparece ao passar o mouse).
const SIGLA_PEQ = new Set(['SE', 'AL', 'PB', 'RN', 'ES', 'RJ', 'SC'])
type MetGeo = 'sessoes' | 'compras' | 'receita' | 'conv'
const MET_GEO: { v: MetGeo; n: string }[] = [{ v: 'sessoes', n: 'Sessões' }, { v: 'compras', n: 'Compras' }, { v: 'receita', n: 'Receita' }, { v: 'conv', n: 'Conversão' }]
const fmtGeo = (m: MetGeo, v: number | null) => (m === 'receita' ? brl0(v) : m === 'conv' ? perc2(v) : int(v))
const tom = (t: number) => `rgba(242,157,56,${(0.1 + 0.9 * t).toFixed(3)})`

function Geografia({ d, falha }: { d: RespostaGA4; falha: React.ReactNode }) {
  const [met, setMet] = useState<MetGeo>('sessoes')
  const [uf, setUf] = useState('')
  const [foco, setFoco] = useState('')
  const por = useMemo(() => new Map(d.estados.map(e => [e.uf, e])), [d.estados])
  const val = (e: EstadoGA | undefined) => (e ? (met === 'conv' ? e.conv : e[met]) : null)
  const max = Math.max(...d.estados.map(e => val(e) ?? 0), 0)
  // São Paulo costuma ter várias vezes o volume do 2º estado: raiz quadrada para os outros não sumirem. Conversão é taxa, fica linear.
  const escala = (x: number) => (met === 'conv' ? x : Math.sqrt(x))
  const ativo = por.get(foco || uf)
  const cidades = uf ? d.cidades.filter(c => c.uf === uf) : d.cidades
  return (
    <>
      {falha}
      <div className="ga-geo">
        <Secao titulo="Brasil por estado" sub="Clique num estado para ver as cidades dele. Contorno oficial do IBGE." lado={<Pilulas rotulo="Métrica do mapa" opcoes={MET_GEO} valor={met} onChange={setMet} />}>
          {!d.estados.length ? <Vazio>Sem sessões no Brasil no período.</Vazio> : <>
            <div className="ga-mapa">
              <svg className="ga-br" viewBox={MAPA_VIEWBOX} role="group" aria-label="Mapa do Brasil por estado">
                {Object.entries(MAPA_UF).map(([u, d]) => {
                  const e = por.get(u)
                  const v = val(e)
                  const t = max > 0 && v ? escala(v / max) : 0
                  const sel = () => setUf(uf === u ? '' : u)
                  return (
                    <path key={u} d={d} tabIndex={0} role="button" aria-pressed={uf === u} aria-label={`${u}: ${fmtGeo(met, v)}`}
                      className="ga-est" style={{ fill: e && v ? tom(t) : undefined }}
                      onClick={sel} onKeyDown={k => { if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); sel() } }}
                      onMouseEnter={() => setFoco(u)} onMouseLeave={() => setFoco('')} onFocus={() => setFoco(u)} onBlur={() => setFoco('')} />
                  )
                })}
                {/* Borda do estado escolhido e do que está sob o mouse, por cima de todos (sem reordenar os estados, o que perderia o clique) */}
                {[...new Set([uf, foco])].filter(Boolean).map(u => <path key={`d-${u}`} d={MAPA_UF[u]} className={`ga-dest${u === uf ? ' on' : ''}`} aria-hidden />)}
                {Object.entries(CENTRO_UF).filter(([u]) => u !== 'DF').map(([u, [x, y]]) => {
                  const v = val(por.get(u))
                  const t = max > 0 && v ? escala(v / max) : 0
                  return <text key={u} x={x} y={y} className={`ga-sg${SIGLA_PEQ.has(u) ? ' peq' : ''}${t > 0.55 ? ' esc' : ''}`} aria-hidden>{u}</text>
                })}
              </svg>
              <div className="ga-info">
                {ativo ? <>
                  <strong>{ativo.uf}</strong>
                  <dl>
                    <div><dt>Sessões</dt><dd>{int(ativo.sessoes)}</dd></div>
                    <div><dt>Compras</dt><dd>{int(ativo.compras)}</dd></div>
                    <div><dt>Receita</dt><dd>{brl0(ativo.receita)}</dd></div>
                    <div><dt>Conversão</dt><dd>{perc2(ativo.conv)}</dd></div>
                  </dl>
                </> : <p>Passe o mouse num estado para ver os números.</p>}
                <div className="ga-esc"><span>{fmtGeo(met, 0)}</span><i style={{ background: `linear-gradient(90deg, ${tom(0)}, ${tom(1)})` }} /><span>{fmtGeo(met, max)}</span></div>
                <p className="nota">Cinza: sem sessões.{met !== 'conv' && ' Cor em escala de raiz quadrada.'}</p>
              </div>
            </div>
            <ol className="ga-rank">{[...d.estados].sort((x, y) => (val(y) ?? 0) - (val(x) ?? 0)).slice(0, 5).map((e, i) => <li key={e.uf}><span>{i + 1}. {e.uf}</span><strong>{fmtGeo(met, val(e))}</strong></li>)}</ol>
          </>}
        </Secao>
        <Secao titulo={uf ? `Cidades de ${uf}` : 'Ranking de cidades'} sub="Sessões, compras e receita por cidade." lado={uf ? <button className="btn-sec" onClick={() => setUf('')}>Ver todas</button> : undefined}>
          <SegTabela linhas={cidades} nome="Cidade" limite={15} />
        </Secao>
      </div>
    </>
  )
}

// ---------------------------------------------------------------- produtos
type OrdemItem = 'vistos' | 'carrinho' | 'comprados' | 'receita'
function TabItens({ linhas, nome, ordem, limite }: { linhas: ItemGA[]; nome: string; ordem: OrdemItem; limite: number }) {
  if (!linhas.length) return <Vazio>Sem dados de item no período. O site precisa enviar os itens nos eventos de e-commerce.</Vazio>
  const cols: Coluna<ItemGA>[] = [
    { id: 'nome', nome, texto: true, valor: l => l.nome, celula: l => <span className="ga-nome" title={l.nome}>{l.nome}</span> },
    { id: 'vistos', nome: 'Vistos', valor: l => l.vistos, celula: l => int(l.vistos) },
    { id: 'carrinho', nome: 'No carrinho', valor: l => l.carrinho, celula: l => int(l.carrinho) },
    { id: 'tc', nome: 'Visto → carrinho', valor: l => pct(l.carrinho, l.vistos), celula: l => perc(pct(l.carrinho, l.vistos)) },
    { id: 'comprados', nome: 'Comprados', valor: l => l.comprados, celula: l => int(l.comprados) },
    { id: 'tp', nome: 'Visto → compra', valor: l => pct(l.comprados, l.vistos), celula: l => perc2(pct(l.comprados, l.vistos)) },
    { id: 'receita', nome: 'Receita', valor: l => l.receita, celula: l => brl(l.receita) },
  ]
  return <Tabela key={ordem} rotulo={nome} linhas={linhas} colunas={cols} chave={l => l.nome} ordem={{ id: ordem, desc: true }} limite={limite} />
}

function Produtos({ d, falha }: { d: RespostaGA4; falha: React.ReactNode }) {
  const [ordem, setOrdem] = useState<OrdemItem>('vistos')
  return (
    <>
      {falha}
      <Secao titulo="Produtos" sub="Do produto visto à compra, pelos eventos view_item, add_to_cart e purchase."
        lado={<Pilulas rotulo="Ordenar produtos" valor={ordem} onChange={setOrdem} opcoes={[{ v: 'vistos', n: 'Mais vistos' }, { v: 'carrinho', n: 'Mais no carrinho' }, { v: 'comprados', n: 'Mais vendidos' }, { v: 'receita', n: 'Mais receita' }]} />}>
        <TabItens linhas={d.itens} nome="Produto" ordem={ordem} limite={15} />
      </Secao>
      <div className="duas">
        <Secao titulo="Por marca"><TabItens linhas={d.marcas} nome="Marca" ordem="receita" limite={10} /></Secao>
        <Secao titulo="Por categoria"><TabItens linhas={d.categorias} nome="Categoria" ordem="receita" limite={10} /></Secao>
      </div>
    </>
  )
}

// ---------------------------------------------------------------- horários
const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const ORDEM_DIAS = [1, 2, 3, 4, 5, 6, 0]
function MapaHoras({ horas }: { horas: RespostaGA4['horas'] }) {
  const [met, setMet] = useState<'sessoes' | 'compras'>('sessoes')
  if (!horas.length) return <Vazio>Sem dados no período.</Vazio>
  const m = new Map(horas.map(h => [`${h.dia}-${h.hora}`, h]))
  const max = Math.max(...horas.map(h => h[met]), 0)
  const pico = [...horas].sort((a, b) => b[met] - a[met])[0]
  return (
    <>
      <div className="ga-hm-top">
        <Pilulas rotulo="Métrica do mapa de calor" valor={met} onChange={setMet} opcoes={[{ v: 'sessoes', n: 'Sessões' }, { v: 'compras', n: 'Compras' }]} />
        {pico && pico[met] > 0 && <p className="kc-meta">Pico: <strong>{DIAS[pico.dia]} às {pico.hora}h</strong> ({int(pico[met])} {met === 'sessoes' ? 'sessões' : 'compras'})</p>}
      </div>
      <div className="rolagem ga-hm-rol">
        <table className="ga-hm" aria-label={`Mapa de calor de ${met === 'sessoes' ? 'sessões' : 'compras'} por dia e hora`}>
          <thead><tr><th />{Array.from({ length: 24 }, (_, h) => <th key={h} scope="col">{h % 3 === 0 ? `${h}h` : ''}</th>)}</tr></thead>
          <tbody>{ORDEM_DIAS.map(dia => (
            <tr key={dia}><th scope="row">{DIAS[dia]}</th>{Array.from({ length: 24 }, (_, h) => {
              const v = m.get(`${dia}-${h}`)?.[met] ?? 0
              const t = max ? v / max : 0
              return <td key={h} title={`${DIAS[dia]} ${h}h: ${int(v)} ${met === 'sessoes' ? 'sessões' : 'compras'}`} style={{ background: v ? tom(t) : undefined }}><span className="sr">{int(v)}</span></td>
            })}</tr>
          ))}</tbody>
        </table>
      </div>
      <div className="ga-esc"><span>0</span><i style={{ background: `linear-gradient(90deg, ${tom(0)}, ${tom(1)})` }} /><span>{int(max)}</span></div>
    </>
  )
}

// ---------------------------------------------------------------- público
function Publico({ d, falha }: { d: RespostaGA4; falha: React.ReactNode }) {
  const tot = d.novos.reduce((s, l) => s + l.sessoes, 0)
  const semDemo = !d.idades.some(l => l.nome !== 'Não informado' && l.nome !== 'Não definido')
  return (
    <>
      {falha}
      <Secao titulo="Novos e recorrentes" sub="Quem volta compra mais? Cada sessão conta como de usuário novo ou recorrente.">
        {!d.novos.length ? <Vazio>Sem dados no período.</Vazio> : (
          <div className="ga-nvr">{d.novos.map(l => (
            <div key={l.nome}>
              <span>{l.nome}</span><strong>{perc(pct(l.sessoes, tot))}</strong><em>das sessões ({int(l.sessoes)})</em>
              <dl>
                <div><dt>Conversão</dt><dd>{perc2(l.conv)}</dd></div>
                <div><dt>Compras</dt><dd>{int(l.compras)}</dd></div>
                <div><dt>Receita</dt><dd>{brl0(l.receita)}</dd></div>
                <div><dt>Ticket</dt><dd>{brl(l.compras ? l.receita / l.compras : null)}</dd></div>
              </dl>
            </div>
          ))}</div>
        )}
      </Secao>
      {semDemo && <p className="nota y">Sem idade e gênero: ative os Indicadores do Google (Administrador &gt; Coleta de dados) e espere alguns dias. Com pouco volume, o GA4 esconde esses dados por privacidade.</p>}
      <div className="duas">
        <Secao titulo="Idade"><SegTabela linhas={d.idades} nome="Faixa" /></Secao>
        <Secao titulo="Gênero"><SegTabela linhas={d.generos} nome="Gênero" /></Secao>
      </div>
    </>
  )
}

// ---------------------------------------------------------------- busca e cupons
function Buscas({ linhas }: { linhas: RespostaGA4['buscas'] }) {
  if (!linhas.length) return <Vazio>Nenhuma busca registrada. Se o site tem busca, ele não está enviando o evento view_search_results ao GA4.</Vazio>
  const total = linhas.reduce((s, l) => s + l.buscas, 0)
  const cols: Coluna<RespostaGA4['buscas'][number]>[] = [
    { id: 't', nome: 'Termo', texto: true, valor: l => l.termo, celula: l => <span className="ga-nome">{l.termo}</span> },
    { id: 'b', nome: 'Buscas', valor: l => l.buscas, celula: l => int(l.buscas) },
    { id: 'p', nome: '% das buscas', valor: l => l.buscas, celula: l => <Fatia v={l.buscas} total={total} /> },
  ]
  return <Tabela rotulo="Termos buscados" linhas={linhas} colunas={cols} chave={l => l.termo} ordem={{ id: 'b', desc: true }} limite={15} />
}

function Cupons({ linhas }: { linhas: RespostaGA4['cupons'] }) {
  if (!linhas.length) return <Vazio>Nenhuma compra com cupom no GA4 neste período.</Vazio>
  const cols: Coluna<RespostaGA4['cupons'][number]>[] = [
    { id: 'c', nome: 'Cupom', texto: true, valor: l => l.cupom, celula: l => <code className="cupom">{l.cupom}</code> },
    { id: 'n', nome: 'Compras', valor: l => l.compras, celula: l => int(l.compras) },
    { id: 'r', nome: 'Receita', valor: l => l.receita, celula: l => brl(l.receita) },
    { id: 't', nome: 'Ticket', valor: l => (l.compras ? l.receita / l.compras : null), celula: l => brl(l.compras ? l.receita / l.compras : null) },
  ]
  return <Tabela rotulo="Cupons" linhas={linhas} colunas={cols} chave={l => l.cupom} ordem={{ id: 'r', desc: true }} limite={15} />
}

// ---------------------------------------------------------------- tracking
const NOME_EVENTO: Record<string, string> = {
  page_view: 'Viu página', view_item: 'Viu produto', add_to_cart: 'Adicionou ao carrinho', begin_checkout: 'Iniciou checkout',
  add_shipping_info: 'Informou frete', add_payment_info: 'Informou pagamento', purchase: 'Comprou',
}
function statusEvento(e: EventoGA): { cls: string; txt: string } {
  if (e.atual === 0) return { cls: 'r', txt: 'Parado' }
  const v = variacao(e.atual, e.anterior)
  if (v !== null && v <= -50) return { cls: 'y', txt: 'Caiu pela metade' }
  return { cls: 'g', txt: 'Disparando' }
}

function Tracking({ d, falha }: { d: RespostaGA4; falha: React.ReactNode }) {
  const l = d.loja
  const comprasGA = d.atual.compras
  const dias = useMemo(() => d.diario.map(x => x.dia), [d.diario])
  const series = useMemo((): Serie[] => {
    const porDia = new Map(l?.diario.map(x => [x.dia, x.pedidos]) ?? [])
    return [
      { nome: 'Pedidos pagos (Nuvemshop)', dados: dias.map(x => porDia.get(x) ?? 0), cor: COR.loja, eixo: 'esq', fmt: int, area: true },
      { nome: 'Compras (GA4)', dados: d.diario.map(x => x.compras), cor: COR.ga4, eixo: 'esq', fmt: int },
    ]
  }, [d.diario, dias, l])
  const captura = l ? pct(comprasGA, l.pedidos) : null
  return (
    <>
      {falha}
      <div className="kpi-grid quatro ga-track">
        <Kpi rotulo="Compras no GA4" valor={int(comprasGA)} extra="evento purchase" />
        <Kpi rotulo="Pedidos pagos na Nuvemshop" valor={l ? int(l.pedidos) : '—'} extra={d.erroLoja ?? 'mesmo período'} />
        <Kpi rotulo="GA4 registrou" valor={perc(captura)} extra={captura === null ? 'sem base' : captura < 85 ? 'dos pedidos: há compra sem tracking' : captura > 115 ? 'dos pedidos: purchase duplicado?' : 'dos pedidos: tracking saudável'} />
        <Kpi rotulo="Receita GA4 ÷ Nuvemshop" valor={perc(l ? pct(d.atual.receita, l.receita) : null)} extra={l ? `${brl0(d.atual.receita)} de ${brl0(l.receita)}` : '—'} />
      </div>
      <p className="nota">Abaixo de 85%: compras sem o evento purchase (bloqueador de anúncio, checkout fora do domínio, tag faltando). Acima de 115%: purchase disparando mais de uma vez.</p>
      {l && <PainelGrafico titulo="Compras do GA4 × pedidos da Nuvemshop" sub="Por dia. As linhas devem andar juntas." pronto dias={dias} series={series}
        eixos={{ esq: { titulo: 'Compras', fmt: v => (Number.isInteger(v) ? int(v) : '') } }} alt="Compras registradas no GA4 e pedidos pagos na Nuvemshop por dia" />}
      <Secao titulo="Eventos de e-commerce" sub="Contagem no período contra o período anterior. Etapa parada costuma ser tag quebrada.">
        <div className="rolagem">
          <table className="ctable">
            <thead><tr><th className="tx" scope="col">Evento</th><th scope="col">Período</th><th scope="col">Anterior</th><th scope="col">Variação</th><th scope="col">Da etapa anterior</th><th className="tx" scope="col">Situação</th></tr></thead>
            <tbody>{d.eventos.map((e, i) => {
              const st = statusEvento(e)
              const v = variacao(e.atual, e.anterior)
              const ant = i > 1 ? d.eventos[i - 1].atual : null // page_view → view_item não é etapa de funil
              return (
                <tr key={e.evento}>
                  <th className="tx" scope="row">{NOME_EVENTO[e.evento] ?? e.evento} <code className="ga-ev">{e.evento}</code></th>
                  <td>{int(e.atual)}</td><td>{int(e.anterior)}</td>
                  <td>{v === null ? '—' : `${v >= 0 ? '+' : '−'}${perc(Math.abs(v))}`}</td>
                  <td>{ant ? perc(pct(e.atual, ant)) : '—'}</td>
                  <td className="tx"><span className="sem"><i className={`dot ${st.cls}`} />{st.txt}</span></td>
                </tr>
              )
            })}</tbody>
          </table>
        </div>
      </Secao>
    </>
  )
}
