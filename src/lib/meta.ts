import 'server-only'
import { emDemo, env, metaPronta } from './env'
import { comCache } from './cache'
import { FUSO, hojeSP, listaDias, periodoAnterior, somarDias } from './datas'
import { FalhaFonte } from './erros'
import { ADS, demoAnunciosAtivos, demoCampanhasAtivas, demoConjuntosAtivos, demoInsights } from './demo'
import { VERBA_IDEAL, classificarOrigem, classificarPublico } from '@/config/regras'
import type { CampanhaHoje, CampanhaLinha, Criativo, DiaMeta, MetaBase, MetaKpis, Publico, RespostaCriativos, RespostaHoje, RespostaMeta } from './types'

type Linha = Record<string, unknown>
export interface FiltroMeta { conta?: string; campanha?: string }

export function exigirMeta() {
  if (emDemo() || metaPronta()) return
  throw new FalhaFonte('nao_configurado', 'Preencha META_ACCESS_TOKEN e META_AD_ACCOUNT_IDS no .env para conectar a Meta.')
}
const fonte = () => (emDemo() ? 'demo' as const : 'real' as const)
const carimbo = (tempos: number[]) => new Date(tempos.length ? Math.min(...tempos) : Date.now()).toISOString()

// ---------------- HTTP ----------------
const dormir = (ms: number) => new Promise(r => setTimeout(r, ms))

function falhaMeta(status: number, corpo: string): FalhaFonte {
  let cod = 0
  let msg = ''
  try {
    const e = JSON.parse(corpo).error
    cod = e?.code ?? 0
    msg = e?.error_user_msg ?? e?.message ?? ''
  } catch { /* corpo não é JSON */ }
  if (cod === 190 || cod === 102) return new FalhaFonte('token', 'A Meta recusou o token (expirado ou inválido). Gere um token de usuário do sistema e troque META_ACCESS_TOKEN.')
  if ([4, 17, 32, 613, 80000, 80003, 80004].includes(cod)) return new FalhaFonte('limite', 'Limite de requisições da Meta atingido. Espere alguns minutos e atualize.')
  if ([3, 10, 200, 294].includes(cod)) return new FalhaFonte('permissao', 'O token da Meta não tem permissão para esta conta (precisa de ads_read e da conta atribuída ao usuário do sistema).')
  return new FalhaFonte('api', `Meta respondeu ${status}: ${msg.slice(0, 180) || 'erro sem detalhe'}`)
}

// O token vai no cabeçalho, não na URL, para não aparecer em log.
export async function metaGet(caminho: string, params: Record<string, string>): Promise<Linha> {
  for (let t = 0; ; t++) {
    let res: Response
    try {
      res = await fetch(`https://graph.facebook.com/${env.metaVersao}/${caminho}?${new URLSearchParams(params)}`, {
        headers: { Authorization: `Bearer ${env.metaToken}` }, cache: 'no-store', signal: AbortSignal.timeout(40_000),
      })
    } catch {
      if (t < 1) continue
      throw new FalhaFonte('api', 'Sem resposta da Meta (tempo esgotado ou falha de rede).')
    }
    const corpo = await res.text()
    if (res.ok) return JSON.parse(corpo)
    if (res.status >= 500 && t < 2) { await dormir(600 * (t + 1)); continue }
    throw falhaMeta(res.status, corpo)
  }
}

export async function metaTudo(caminho: string, params: Record<string, string>, maxPaginas = 25): Promise<Linha[]> {
  const out: Linha[] = []
  let after = ''
  for (let p = 0; p < maxPaginas; p++) {
    const r = await metaGet(caminho, after ? { ...params, after } : params)
    out.push(...((r.data as Linha[]) ?? []))
    const pg = r.paging as { next?: string; cursors?: { after?: string } } | undefined
    if (!pg?.next || !pg.cursors?.after) return out
    after = pg.cursors.after
  }
  throw new FalhaFonte('api', 'A conta devolveu dados demais para este período. Escolha um intervalo menor.')
}

// Batch API: a v26 removeu o GET /?ids=, então os detalhes por id vão em lote.
async function metaLote(urls: string[]): Promise<(Linha | null)[]> {
  const out: (Linha | null)[] = []
  for (let i = 0; i < urls.length; i += 50) {
    const lote = urls.slice(i, i + 50)
    const res = await fetch(`https://graph.facebook.com/${env.metaVersao}/`, {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(40_000),
      headers: { Authorization: `Bearer ${env.metaToken}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ include_headers: 'false', batch: JSON.stringify(lote.map(relative_url => ({ method: 'GET', relative_url }))) }),
    })
    const corpo = await res.text()
    if (!res.ok) throw falhaMeta(res.status, corpo)
    for (const r of JSON.parse(corpo) as ({ code: number; body: string } | null)[]) {
      try { out.push(r?.code === 200 ? JSON.parse(r.body) : null) } catch { out.push(null) }
    }
  }
  return out
}

// ---------------- Insights ----------------
const CAMPOS_BASE = 'spend,impressions,reach,inline_link_clicks,actions,action_values'
interface PedidoInsights {
  conta: string; level: 'account' | 'campaign' | 'adset' | 'ad'; de: string; ate: string
  porDia?: boolean; hoje?: boolean; campanhas?: string[]; campos?: string; breakdowns?: string
}

async function insights(p: PedidoInsights, forcar: boolean) {
  const nomes = {
    account: '', campaign: 'campaign_id,campaign_name,', adset: 'campaign_id,campaign_name,adset_id,adset_name,', ad: 'campaign_id,campaign_name,ad_id,ad_name,',
  }[p.level]
  return comCache(`meta:ins:${JSON.stringify(p)}`, async () => {
    if (emDemo()) return demoInsights(p) as Linha[]
    const params: Record<string, string> = {
      level: p.level, fields: nomes + (p.campos ?? CAMPOS_BASE), limit: p.level === 'ad' ? '200' : '500',
      use_unified_attribution_setting: 'true', // mesma janela de atribuição do Gerenciador
    }
    if (p.hoje) params.date_preset = 'today'
    else params.time_range = JSON.stringify({ since: p.de, until: p.ate })
    if (p.porDia) params.time_increment = '1'
    if (p.breakdowns) params.breakdowns = p.breakdowns
    if (p.campanhas) params.filtering = JSON.stringify([{ field: 'campaign.id', operator: 'IN', value: p.campanhas }])
    return metaTudo(`${p.conta}/insights`, params)
  }, forcar)
}

const n = (v: unknown) => Number(v ?? 0) || 0
type Acao = { action_type?: string; value?: string }
// "purchase" já é o total deduplicado; os demais nomes são plano B. Nunca somar entre eles.
export function acao(lista: unknown, ...tipos: string[]) {
  for (const t of tipos) {
    const a = (lista as Acao[] | undefined)?.find(x => x.action_type === t)
    if (a) return n(a.value)
  }
  return 0
}
const somaAcoes = (l: unknown) => ((l as Acao[] | undefined) ?? []).reduce((s, a) => s + n(a.value), 0)

const VAZIO: MetaBase = { investimento: 0, impressoes: 0, alcance: 0, cliques: 0, lpv: 0, carrinho: 0, checkout: 0, compras: 0, valor: 0 }
const ler = (l: Linha): MetaBase => ({
  investimento: n(l.spend), impressoes: n(l.impressions), alcance: n(l.reach), cliques: n(l.inline_link_clicks),
  lpv: acao(l.actions, 'landing_page_view', 'omni_landing_page_view'),
  carrinho: acao(l.actions, 'add_to_cart', 'omni_add_to_cart', 'offsite_conversion.fb_pixel_add_to_cart'),
  checkout: acao(l.actions, 'initiate_checkout', 'omni_initiated_checkout', 'offsite_conversion.fb_pixel_initiate_checkout'),
  compras: acao(l.actions, 'purchase', 'omni_purchase', 'offsite_conversion.fb_pixel_purchase'),
  valor: acao(l.action_values, 'purchase', 'omni_purchase', 'offsite_conversion.fb_pixel_purchase'),
})
const somar = (ls: MetaBase[]) => ls.reduce<MetaBase>((s, l) => {
  for (const k of Object.keys(VAZIO) as (keyof MetaBase)[]) s[k] += l[k]
  return s
}, { ...VAZIO })
const div = (a: number, b: number) => (b > 0 ? a / b : null)
const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null)

const derivar = (b: MetaBase): MetaKpis => ({
  ...b,
  roas: div(b.valor, b.investimento), cpa: div(b.investimento, b.compras), custoCarrinho: div(b.investimento, b.carrinho),
  ctr: pct(b.cliques, b.impressoes), cpc: div(b.investimento, b.cliques), cpm: div(b.investimento * 1000, b.impressoes),
  frequencia: div(b.impressoes, b.alcance), conexao: pct(b.lpv, b.cliques),
})

const contasDe = (f?: FiltroMeta) => {
  const todas = emDemo() ? ['act_demo'] : env.metaContas
  return f?.conta && todas.includes(f.conta) ? [f.conta] : todas
}

async function infoConta(conta: string) {
  const r = await comCache(`meta:conta:${conta}`, async () => (emDemo()
    ? { name: 'G Shop (demo)', timezone_name: FUSO } as Linha
    : metaGet(conta, { fields: 'name,timezone_name,currency' })), false, 6 * 3600_000)
  return r.dados
}

// Total do período sem filtro de campanha: base do cruzamento com a loja.
export async function totalMeta(de: string, ate: string, forcar: boolean) {
  const r = await Promise.all(contasDe().map(conta => insights({ conta, level: 'account', de, ate }, forcar)))
  return { base: somar(r.flatMap(x => x.dados.map(ler))), em: Math.min(...r.map(x => x.em)) }
}

const porDiaMeta = (linhas: Linha[], de: string, ate: string): DiaMeta[] => {
  const m = new Map<string, DiaMeta>(listaDias(de, ate).map(dia => [dia, { dia, investimento: 0, valor: 0, compras: 0, carrinho: 0 }]))
  for (const l of linhas) {
    const x = m.get(String(l.date_start))
    if (!x) continue
    const v = ler(l)
    x.investimento += v.investimento; x.valor += v.valor; x.compras += v.compras; x.carrinho += v.carrinho
  }
  return [...m.values()]
}

// Mesma consulta (e mesma chave de cache) da série diária sem filtro do painel.
export async function diarioMeta(de: string, ate: string, forcar: boolean) {
  const r = await Promise.all(contasDe().map(conta => insights({ conta, level: 'account', de, ate, porDia: true }, forcar)))
  return porDiaMeta(r.flatMap(x => x.dados), de, ate)
}

// ---------------- Tela 1 ----------------
export async function painelMeta(de: string, ate: string, f: FiltroMeta, forcar: boolean): Promise<RespostaMeta> {
  exigirMeta()
  const { deAnt, ateAnt } = periodoAnterior(de, ate)
  const contas = contasDe(f)
  const todas = contasDe()
  const tempos: number[] = []
  const marcar = <T,>(c: { dados: T; em: number }) => { tempos.push(c.em); return c.dados }

  const infos = await Promise.all(todas.map(async id => ({ id, info: await infoConta(id) })))
  const avisos: string[] = []
  for (const { info } of infos) {
    if (info.timezone_name !== FUSO) avisos.push(`A conta "${info.name}" está no fuso ${info.timezone_name}. Os dias da Meta podem aparecer deslocados em relação à loja (${FUSO}).`)
    if (info.currency && info.currency !== 'BRL') avisos.push(`A conta "${info.name}" está em ${info.currency}, não em BRL.`)
  }

  const porConta = await Promise.all(todas.map(async conta => {
    const [campAt, campAnt] = await Promise.all([
      insights({ conta, level: 'campaign', de, ate }, forcar).then(marcar),
      insights({ conta, level: 'campaign', de: deAnt, ate: ateAnt }, forcar).then(marcar),
    ])
    return { conta, campAt, campAnt }
  }))

  // Opções do filtro: toda campanha com entrega no período atual ou no anterior.
  const opc = new Map<string, { id: string; nome: string; conta: string }>()
  for (const { conta, campAt, campAnt } of porConta) for (const l of [...campAnt, ...campAt]) {
    const nome = String(l.campaign_name ?? '')
    opc.set(String(l.campaign_id), { id: String(l.campaign_id), nome, conta })
  }
  const filtrado = Boolean(f.campanha)
  const passa = (id: string) => {
    const c = opc.get(id)
    return Boolean(c && (!f.campanha || c.id === f.campanha))
  }

  const blocos = await Promise.all(contas.map(async conta => {
    const campanhas = filtrado ? [...opc.values()].filter(c => c.conta === conta && passa(c.id)).map(c => c.id) : undefined
    if (campanhas && !campanhas.length) return { at: [], ant: [], dia: [], diaAnt: [], conj: [] }
    const [at, ant, dia, diaAnt, conj] = await Promise.all([
      // Alcance não soma entre campanhas: por isso o total vem do nível conta, já filtrado.
      insights({ conta, level: 'account', de, ate, campanhas }, forcar).then(marcar),
      insights({ conta, level: 'account', de: deAnt, ate: ateAnt, campanhas }, forcar).then(marcar),
      insights({ conta, level: 'account', de, ate, porDia: true, campanhas }, forcar).then(marcar),
      insights({ conta, level: 'account', de: deAnt, ate: ateAnt, porDia: true, campanhas }, forcar).then(marcar),
      insights({ conta, level: 'adset', de, ate, campanhas, campos: 'spend' }, forcar).then(marcar),
    ])
    return { at, ant, dia, diaAnt, conj }
  }))

  const verba = new Map<Publico, number>()
  for (const l of blocos.flatMap(b => b.conj)) {
    const p = classificarPublico(String(l.adset_name ?? ''), String(l.campaign_name ?? ''))
    verba.set(p, (verba.get(p) ?? 0) + n(l.spend))
  }
  const totalVerba = [...verba.values()].reduce((a, b) => a + b, 0)
  const fatias = (['Remarketing', 'Lookalike', 'Frio', 'Não classificado'] as Publico[])
    .map(p => ({ publico: p, valor: verba.get(p) ?? 0, pct: pct(verba.get(p) ?? 0, totalVerba) ?? 0, ideal: p === 'Não classificado' ? null : VERBA_IDEAL[p] }))
    .filter(x => x.ideal || x.valor > 0)

  const campanhas: CampanhaLinha[] = porConta.filter(p => contas.includes(p.conta)).flatMap(p => p.campAt
    .filter(l => !filtrado || passa(String(l.campaign_id)))
    .map(l => {
      const nome = String(l.campaign_name ?? '(sem nome)')
      return { id: String(l.campaign_id), nome, conta: p.conta, ...derivar(ler(l)) }
    }))
    .filter(c => c.investimento > 0 || c.impressoes > 0)

  return {
    fonte: fonte(), atualizadoEm: carimbo(tempos), periodo: { de, ate, deAnt, ateAnt },
    atual: derivar(somar(blocos.flatMap(b => b.at.map(ler)))),
    anterior: derivar(somar(blocos.flatMap(b => b.ant.map(ler)))),
    diario: porDiaMeta(blocos.flatMap(b => b.dia), de, ate), diarioAnt: porDiaMeta(blocos.flatMap(b => b.diaAnt), deAnt, ateAnt),
    verba: fatias, campanhas,
    opcoes: {
      contas: infos.map(i => ({ id: i.id, nome: String(i.info.name ?? i.id) })),
      campanhas: [...opc.values()].sort((a, b) => a.nome.localeCompare(b.nome)),
    },
    avisos, roasMeta: env.roasMeta, alcanceSomado: contas.length > 1,
  }
}

// ---------------- Campanhas ativas hoje ----------------
export async function campanhasHoje(f: FiltroMeta, forcar: boolean): Promise<RespostaHoje> {
  exigirMeta()
  const hoje = hojeSP()
  const ATIVA = JSON.stringify(['ACTIVE'])
  const tempos: number[] = []
  const linhas = (await Promise.all(contasDe(f).map(async conta => {
    const [camps, ins] = await Promise.all([
      comCache(`meta:ativas:${conta}`, async () => (emDemo() ? demoCampanhasAtivas() as Linha[]
        : metaTudo(`${conta}/campaigns`, { fields: 'id,name,daily_budget,lifetime_budget', effective_status: ATIVA, limit: '200' })), forcar),
      insights({ conta, level: 'campaign', de: hoje, ate: hoje, hoje: true }, forcar),
    ])
    // Só busca conjuntos se alguma campanha não tiver orçamento próprio: é a chamada que mais esbarra no limite da Meta.
    const semOrcamento = camps.dados.some(c => !n(c.daily_budget) && !n(c.lifetime_budget))
    const conjs = semOrcamento ? await comCache(`meta:conjativos:${conta}`, async () => (emDemo() ? demoConjuntosAtivos() as Linha[]
      : metaTudo(`${conta}/adsets`, { fields: 'campaign_id,daily_budget,lifetime_budget', effective_status: ATIVA, limit: '200' })), forcar).catch(e => {
        if (e instanceof FalhaFonte && e.codigo === 'limite') return null // sem orçamento é melhor que sem a tabela
        throw e
      }) : null
    tempos.push(camps.em, ins.em, ...(conjs ? [conjs.em] : []))
    const porCamp = new Map(ins.dados.map(l => [String(l.campaign_id), l]))
    return camps.dados.map((c): CampanhaHoje => {
      const id = String(c.id)
      const nome = String(c.name ?? '')
      const k = derivar(ler(porCamp.get(id) ?? {}))
      // Orçamento na campanha (CBO) ou somado dos conjuntos ativos (ABO). A API devolve em centavos.
      let orcamento = n(c.daily_budget) / 100
      let tipo: CampanhaHoje['orcamentoTipo'] = orcamento ? 'diario' : 'indefinido'
      if (!orcamento) {
        const meus = (conjs?.dados ?? []).filter(a => String(a.campaign_id) === id)
        const soma = (k2: string) => meus.reduce((s, a) => s + n(a[k2]), 0) / 100
        if (n(c.lifetime_budget)) { orcamento = n(c.lifetime_budget) / 100; tipo = 'vitalicio' }
        else if (soma('daily_budget')) { orcamento = soma('daily_budget'); tipo = 'diario' }
        else if (soma('lifetime_budget')) { orcamento = soma('lifetime_budget'); tipo = 'vitalicio' }
      }
      const consumo = tipo === 'diario' ? pct(k.investimento, orcamento) : null
      const alertas: CampanhaHoje['alertas'] = []
      if (k.compras === 0 && k.investimento >= env.gastoSemCompra) alertas.push({ tipo: 'sem_compra', texto: 'Gasto sem compra', grave: true })
      if (k.compras > 0 && k.roas !== null && k.roas < env.roasMeta) alertas.push({ tipo: 'roas', texto: 'ROAS abaixo da meta', grave: k.roas < env.roasMeta * 0.7 })
      if (k.frequencia !== null && k.frequencia >= env.frequenciaAlta) alertas.push({ tipo: 'frequencia', texto: 'Frequência alta', grave: false })
      if (consumo !== null && consumo >= env.orcamentoAlerta) alertas.push({ tipo: 'orcamento', texto: consumo >= 100 ? 'Orçamento esgotado' : 'Orçamento acabando', grave: false })
      return { id, nome, conta, ...k, orcamento: orcamento || null, orcamentoTipo: tipo, consumo, alertas }
    })
  }))).flat()
    .filter(c => (!f.campanha || c.id === f.campanha))
    .sort((a, b) => b.investimento - a.investimento)
  return { fonte: fonte(), atualizadoEm: carimbo(tempos), campanhas: linhas, roasMeta: env.roasMeta, dia: hoje }
}

// ---------------- Top criativos ----------------
export async function topCriativos(de: string, ate: string, f: FiltroMeta, forcar: boolean): Promise<RespostaCriativos> {
  exigirMeta()
  const tempos: number[] = []
  const linhas = (await Promise.all(contasDe(f).map(async conta => {
    const r = await insights({ conta, level: 'ad', de, ate, campos: `${CAMPOS_BASE},video_thruplay_watched_actions` }, forcar)
    tempos.push(r.em)
    return r.dados
  }))).flat()
    .filter(l => (!f.campanha || String(l.campaign_id) === f.campanha))
    .sort((a, b) => n(b.spend) - n(a.spend)).slice(0, 12)

  const ids = linhas.map(l => String(l.ad_id))
  const det = new Map<string, Linha>()
  if (!emDemo() && ids.length) {
    try {
      const r = await comCache(`meta:criativos:${ids.join(',')}`, () => metaLote(ids.map(id =>
        `${id}/adcreatives?thumbnail_width=320&thumbnail_height=400&fields=thumbnail_url,image_url,video_id,instagram_permalink_url`)), forcar)
      r.dados.forEach((x, i) => {
        const c = (x?.data as Linha[] | undefined)?.[0]
        if (c) det.set(ids[i], c)
      })
    } catch (e) { console.warn('[meta] miniaturas indisponíveis:', e instanceof FalhaFonte ? e.message : 'falha de rede') }
  }

  const criativos = linhas.map((l): Criativo => {
    const b = ler(l)
    const id = String(l.ad_id)
    const d = det.get(id)
    const v3 = acao(l.actions, 'video_view')
    const thru = somaAcoes(l.video_thruplay_watched_actions)
    const video = emDemo() ? Boolean(ADS.find(a => a.id === id)?.video) : Boolean(d?.video_id) || v3 > 0
    return {
      id, nome: String(l.ad_name ?? id), campanha: String(l.campaign_name ?? ''), video,
      thumb: (d?.thumbnail_url ?? d?.image_url ?? null) as string | null, link: (d?.instagram_permalink_url ?? null) as string | null,
      investimento: b.investimento, compras: b.compras, valor: b.valor, cpa: div(b.investimento, b.compras), roas: div(b.valor, b.investimento),
      impressoes: b.impressoes, hook: video ? pct(v3, b.impressoes) : null, hold: video ? pct(thru, v3) : null,
    }
  })
  return { fonte: fonte(), atualizadoEm: carimbo(tempos), criativos, roasMeta: env.roasMeta }
}

// ---------------- Anúncios ativos: UTM e produto anunciado ----------------
export interface AnuncioAtivo { id: string; nome: string; campanha: string; handles: string[]; gasto7d: number; utmMotivo: string | null }

function decodificar(s: string) {
  try { return decodeURIComponent(s.replace(/\+/g, ' ')) } catch { return s }
}

export function lerCriativo(creative: unknown): { handles: string[]; utmMotivo: string | null } {
  const txt = JSON.stringify(creative ?? {}).replace(/\\u0026|&amp;/g, '&')
  const pegar = (k: string) => decodificar(txt.match(new RegExp(`${k}=([^&"\\s\\\\]+)`))?.[1] ?? '')
  const src = pegar('utm_source')
  const med = pegar('utm_medium')
  const camp = pegar('utm_campaign')
  let utmMotivo: string | null = null
  const catalogo = /"product_set_id"/.test(txt)
  const hosts = [...txt.matchAll(/https?:[/]+([a-z0-9.-]+)/gi)].map(x => x[1].toLowerCase()).filter(h => !/fbcdn|scontent/.test(h))
  // Anúncio que leva só a perfil, live ou conversa não passa pela loja: UTM não se aplica.
  const foraDaLoja = !catalogo && hosts.length > 0 && hosts.every(h => /(^|[.])(instagram|facebook|fb|whatsapp|wa)[.](com|me)$/.test(h))
  if (!src) utmMotivo = foraDaLoja ? null : catalogo ? 'anúncio de catálogo sem UTM' : 'sem UTM'
  else {
    // Parâmetros dinâmicos: {{site_source_name}} vira fb/ig e {{placement}} vira Instagram_Reels na entrega.
    const s = /^\{\{/.test(src) ? 'fb' : src
    const m = /^\{\{/.test(med) ? 'paid' : med
    const q = new URLSearchParams({ utm_source: s, utm_medium: m, utm_campaign: camp })
    const { origem } = classificarOrigem(`https://x/?${q}`)
    if (origem !== 'Meta pago') utmMotivo = `utm_source=${src}, utm_medium=${med || '(vazio)'}: conta como "${origem}"`
  }
  return { utmMotivo, handles: [...new Set([...txt.matchAll(/\/produtos\/([a-z0-9-]+)/gi)].map(x => x[1].toLowerCase()))] }
}

export async function anunciosAtivos(forcar: boolean): Promise<AnuncioAtivo[]> {
  exigirMeta()
  const hoje = hojeSP()
  return (await Promise.all(contasDe().map(async conta => {
    const [ads, gasto] = await Promise.all([
      comCache(`meta:anuncios:${conta}`, async () => (emDemo() ? demoAnunciosAtivos() as Linha[]
        : metaTudo(`${conta}/ads`, {
          fields: 'id,name,campaign{name},creative{url_tags,object_story_spec,asset_feed_spec,link_url,template_url_spec,product_set_id}',
          effective_status: JSON.stringify(['ACTIVE']), limit: '100',
        })), forcar),
      insights({ conta, level: 'ad', de: somarDias(hoje, -6), ate: hoje, campos: 'spend' }, forcar),
    ])
    const g = new Map(gasto.dados.map(l => [String(l.ad_id), n(l.spend)]))
    return ads.dados.map((a): AnuncioAtivo => ({
      id: String(a.id), nome: String(a.name ?? a.id), campanha: String((a.campaign as Linha | undefined)?.name ?? ''),
      gasto7d: g.get(String(a.id)) ?? 0, ...lerCriativo(a.creative),
    }))
  }))).flat()
}

// Anúncio de catálogo não tem link fixo: a Meta informa o gasto por product_id ("id, nome").
export async function gastoCatalogo7d(forcar: boolean): Promise<{ id: string; nome: string; gasto: number }[]> {
  if (emDemo()) return []
  const hoje = hojeSP()
  const r = await Promise.all(contasDe().map(conta => insights({ conta, level: 'account', de: somarDias(hoje, -6), ate: hoje, campos: 'spend', breakdowns: 'product_id' }, forcar)))
  return r.flatMap(x => x.dados).map(l => {
    const [id, ...nome] = String(l.product_id ?? '').split(',')
    return { id: id.trim(), nome: nome.join(',').trim(), gasto: n(l.spend) }
  }).filter(x => x.id && x.gasto > 0)
}
