import 'server-only'
import { createSign } from 'node:crypto'
import { env, gaPronto, nuvemPronta } from './env'
import { comCache } from './cache'
import { periodoAnterior } from './datas'
import { FalhaFonte } from './erros'
import { lojaDiaria } from './nuvemshop'
import type { DiaGA, EstadoGA, EventoGA, ItemGA, KpisGA, PaginaGA, RespostaGA4, RespostaGA4Agora, SegGA, VistaGA } from './types'

export function exigirGA() {
  if (gaPronto()) return
  throw new FalhaFonte('nao_configurado', 'Preencha GA4_PROPERTY_ID, GA4_CLIENT_EMAIL e GA4_PRIVATE_KEY no .env para conectar o Google Analytics.')
}

// ---------------- Autenticação: conta de serviço (JWT assinado aqui, sem SDK) ----------------
const g = globalThis as unknown as { __gaToken?: { valor: string; ate: number } }
const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64url')

async function tokenGA(): Promise<string> {
  if (g.__gaToken && g.__gaToken.ate > Date.now() + 60_000) return g.__gaToken.valor
  const agora = Math.floor(Date.now() / 1000)
  const corpo = `${b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64(JSON.stringify({
    iss: env.gaEmail, scope: 'https://www.googleapis.com/auth/analytics.readonly',
    aud: 'https://oauth2.googleapis.com/token', iat: agora, exp: agora + 3600,
  }))}`
  let assinatura: string
  try { assinatura = createSign('RSA-SHA256').update(corpo).sign(env.gaChave, 'base64url') } catch {
    throw new FalhaFonte('token', 'GA4_PRIVATE_KEY inválida. Cole a private_key do JSON entre aspas, com os \\n.')
  }
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(20_000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${corpo}.${assinatura}` }),
  }).catch(() => { throw new FalhaFonte('api', 'Sem resposta do Google (falha de rede).') })
  const j = await res.json().catch(() => ({})) as { access_token?: string; expires_in?: number; error_description?: string }
  if (!res.ok || !j.access_token) throw new FalhaFonte('token', `O Google recusou a conta de serviço: ${j.error_description ?? res.status}. Confira GA4_CLIENT_EMAIL e GA4_PRIVATE_KEY.`)
  g.__gaToken = { valor: j.access_token, ate: Date.now() + (j.expires_in ?? 3600) * 1000 }
  return j.access_token
}

async function gaPost(metodo: string, corpo: object): Promise<Record<string, unknown>> {
  const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${env.gaPropriedade}:${metodo}`, {
    method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(40_000),
    headers: { Authorization: `Bearer ${await tokenGA()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  }).catch(() => { throw new FalhaFonte('api', 'Sem resposta do Google Analytics (tempo esgotado ou falha de rede).') })
  const j = await res.json().catch(() => ({})) as Record<string, unknown> & { error?: { message?: string } }
  if (res.ok) return j
  const msg = j.error?.message ?? ''
  // API desligada no projeto do Google Cloud: o erro traz o número do projeto e o link exato para ligar.
  const desligada = JSON.stringify(j.error ?? '').includes('SERVICE_DISABLED')
  if (desligada) {
    const projeto = (msg.match(/project (\d+)/) ?? [])[1] ?? ''
    throw new FalhaFonte('permissao', `A Google Analytics Data API está desativada no projeto do Google Cloud da conta de serviço. Ative em https://console.cloud.google.com/apis/library/analyticsdata.googleapis.com${projeto ? `?project=${projeto}` : ''} e atualize em alguns minutos.`)
  }
  if (res.status === 403 || res.status === 401) throw new FalhaFonte('permissao', `Sem acesso à propriedade ${env.gaPropriedade}. Adicione ${env.gaEmail} como Leitor no GA4 e ative a Google Analytics Data API no projeto. ${msg.slice(0, 140)}`)
  if (res.status === 429) throw new FalhaFonte('limite', 'Cota do Google Analytics atingida. Espere alguns minutos e atualize.')
  throw new FalhaFonte('api', `Google Analytics respondeu ${res.status}: ${msg.slice(0, 200) || 'erro sem detalhe'}`)
}

// ---------------- Relatórios ----------------
type Linha = Record<string, string | number>
interface Rel { id: string; dims: string[]; mets: string[]; limite?: number; ordem?: string; filtro?: object; comparar?: boolean }
const BR = { filter: { fieldName: 'countryId', stringFilter: { value: 'BR' } } }
export const EVENTOS_ECOM = ['page_view', 'view_item', 'add_to_cart', 'begin_checkout', 'add_shipping_info', 'add_payment_info', 'purchase']
const SEG = ['sessions', 'ecommercePurchases', 'purchaseRevenue']

function pedido(r: Rel, de: string, ate: string) {
  const { deAnt, ateAnt } = periodoAnterior(de, ate)
  return {
    dateRanges: [{ startDate: de, endDate: ate, name: 'atual' }, ...(r.comparar ? [{ startDate: deAnt, endDate: ateAnt, name: 'anterior' }] : [])],
    dimensions: r.dims.map(name => ({ name })), metrics: r.mets.map(name => ({ name })),
    limit: String(r.limite ?? 10_000), ...(r.ordem ? { orderBys: [{ metric: { metricName: r.ordem }, desc: true }] } : {}),
    ...(r.filtro ? { dimensionFilter: r.filtro } : {}),
  }
}

function ler(rel: Record<string, unknown>): Linha[] {
  const dh = ((rel.dimensionHeaders as { name: string }[] | undefined) ?? []).map(h => h.name)
  const mh = ((rel.metricHeaders as { name: string }[] | undefined) ?? []).map(h => h.name)
  return ((rel.rows as { dimensionValues?: { value: string }[]; metricValues?: { value: string }[] }[] | undefined) ?? []).map(row => {
    const l: Linha = {}
    dh.forEach((h, i) => { l[h] = row.dimensionValues?.[i]?.value ?? '' })
    mh.forEach((h, i) => { l[h] = Number(row.metricValues?.[i]?.value ?? 0) || 0 })
    return l
  })
}

// Até 5 relatórios por chamada. Se o lote for recusado (uma combinação inválida derruba o lote inteiro),
// refaz um por um para isolar o culpado: as outras seções continuam aparecendo.
async function rodar(rels: Rel[], de: string, ate: string, forcar: boolean) {
  const r = await comCache(`ga4:${env.gaPropriedade}:${de}:${ate}:${rels.map(x => x.id).join(',')}`, async () => {
    const out: Record<string, Linha[]> = {}
    const falhas: Record<string, string> = {}
    for (let i = 0; i < rels.length; i += 5) {
      const lote = rels.slice(i, i + 5)
      try {
        const j = await gaPost('batchRunReports', { requests: lote.map(x => pedido(x, de, ate)) })
        ;((j.reports as Record<string, unknown>[] | undefined) ?? []).forEach((rep, k) => { out[lote[k].id] = ler(rep) })
      } catch (e) {
        if (!(e instanceof FalhaFonte) || e.codigo !== 'api') throw e
        await Promise.all(lote.map(async x => {
          try { out[x.id] = ler(await gaPost('runReport', pedido(x, de, ate))) } catch (e2) {
            if (!(e2 instanceof FalhaFonte) || e2.codigo !== 'api') throw e2
            falhas[x.id] = e2.message
            out[x.id] = []
          }
        }))
      }
    }
    return { out, falhas }
  }, forcar)
  return { ...r.dados, em: r.em }
}

const RELS: Rel[] = [
  { id: 'kpis', dims: [], mets: ['sessions', 'totalUsers', 'newUsers', 'ecommercePurchases', 'purchaseRevenue', 'engagementRate', 'averageSessionDuration'], comparar: true },
  { id: 'diario', dims: ['date'], mets: SEG },
  { id: 'estados', dims: ['region'], mets: SEG, filtro: BR, ordem: 'sessions', limite: 40 },
  { id: 'cidades', dims: ['city', 'region'], mets: SEG, filtro: BR, ordem: 'sessions', limite: 100 },
  { id: 'dispositivos', dims: ['deviceCategory'], mets: SEG, ordem: 'sessions' },
  { id: 'sistemas', dims: ['operatingSystem'], mets: SEG, ordem: 'sessions', limite: 25 },
  { id: 'navegadores', dims: ['browser'], mets: SEG, ordem: 'sessions', limite: 25 },
  { id: 'resolucoes', dims: ['screenResolution'], mets: SEG, ordem: 'sessions', limite: 25 },
  { id: 'canais', dims: ['sessionDefaultChannelGroup'], mets: SEG, ordem: 'sessions', limite: 30 },
  { id: 'origens', dims: ['sessionSourceMedium'], mets: SEG, ordem: 'sessions', limite: 100 },
  { id: 'campanhas', dims: ['sessionCampaignName'], mets: SEG, ordem: 'sessions', limite: 100 },
  { id: 'conteudos', dims: ['sessionManualAdContent'], mets: SEG, ordem: 'sessions', limite: 100 },
  { id: 'entradas', dims: ['landingPage'], mets: ['sessions', 'engagementRate', 'bounceRate', 'averageSessionDuration', 'ecommercePurchases'], ordem: 'sessions', limite: 150 },
  { id: 'paginas', dims: ['pagePath'], mets: ['screenPageViews', 'activeUsers', 'userEngagementDuration'], ordem: 'screenPageViews', limite: 150 },
  { id: 'itens', dims: ['itemName'], mets: ['itemsViewed', 'itemsAddedToCart', 'itemsPurchased', 'itemRevenue'], ordem: 'itemsViewed', limite: 500 },
  { id: 'marcas', dims: ['itemBrand'], mets: ['itemsViewed', 'itemsAddedToCart', 'itemsPurchased', 'itemRevenue'], ordem: 'itemRevenue', limite: 100 },
  { id: 'categorias', dims: ['itemCategory'], mets: ['itemsViewed', 'itemsAddedToCart', 'itemsPurchased', 'itemRevenue'], ordem: 'itemRevenue', limite: 100 },
  { id: 'horas', dims: ['dayOfWeek', 'hour'], mets: ['sessions', 'ecommercePurchases'] },
  { id: 'novos', dims: ['newVsReturning'], mets: SEG },
  { id: 'idades', dims: ['userAgeBracket'], mets: SEG },
  { id: 'generos', dims: ['userGender'], mets: SEG },
  { id: 'cupons', dims: ['orderCoupon'], mets: ['ecommercePurchases', 'purchaseRevenue'], ordem: 'purchaseRevenue', limite: 100 },
  { id: 'buscas', dims: ['searchTerm'], mets: ['eventCount'], ordem: 'eventCount', limite: 100, filtro: { filter: { fieldName: 'eventName', stringFilter: { value: 'view_search_results' } } } },
  { id: 'eventos', dims: ['eventName'], mets: ['eventCount'], comparar: true, filtro: { filter: { fieldName: 'eventName', inListFilter: { values: EVENTOS_ECOM } } } },
]

const VAZIOS = new Set(['(not set)', '(other)', '', '(data not available)'])
const conv = (c: number, s: number) => (s > 0 ? (c / s) * 100 : null)
const seg = (ls: Linha[], dim: string, nomear: (v: string) => string = v => v): SegGA[] => ls.map(l => {
  const s = Number(l.sessions), c = Number(l.ecommercePurchases)
  return { nome: nomear(String(l[dim])), sessoes: s, compras: c, receita: Number(l.purchaseRevenue), conv: conv(c, s) }
})
const NOMES: Record<string, string> = {
  mobile: 'Celular', desktop: 'Computador', tablet: 'Tablet', smart_tv: 'TV',
  new: 'Novos', returning: 'Recorrentes', male: 'Masculino', female: 'Feminino', unknown: 'Não informado',
  Direct: 'Direto', 'Organic Search': 'Busca orgânica', 'Paid Search': 'Busca paga', 'Organic Social': 'Social orgânico',
  'Paid Social': 'Social pago', Referral: 'Referência', Email: 'E-mail', 'Organic Shopping': 'Shopping orgânico',
  'Paid Shopping': 'Shopping pago', Display: 'Display', 'Cross-network': 'Várias redes', Unassigned: 'Não atribuído',
  'Organic Video': 'Vídeo orgânico', 'Paid Video': 'Vídeo pago', SMS: 'SMS', Affiliates: 'Afiliados', 'Mobile Push Notifications': 'Push',
}
const pt = (v: string) => NOMES[v] ?? (VAZIOS.has(v) ? 'Não definido' : v)
// O GA4 devolve o estado em inglês ("State of Sao Paulo", "Federal District", às vezes só "Ceara"): vira sigla e nome em português.
const ESTADOS: [string, string][] = [
  ['AC', 'Acre'], ['AL', 'Alagoas'], ['AP', 'Amapá'], ['AM', 'Amazonas'], ['BA', 'Bahia'], ['CE', 'Ceará'], ['DF', 'Distrito Federal'],
  ['ES', 'Espírito Santo'], ['GO', 'Goiás'], ['MA', 'Maranhão'], ['MT', 'Mato Grosso'], ['MS', 'Mato Grosso do Sul'], ['MG', 'Minas Gerais'],
  ['PA', 'Pará'], ['PB', 'Paraíba'], ['PR', 'Paraná'], ['PE', 'Pernambuco'], ['PI', 'Piauí'], ['RJ', 'Rio de Janeiro'], ['RN', 'Rio Grande do Norte'],
  ['RS', 'Rio Grande do Sul'], ['RO', 'Rondônia'], ['RR', 'Roraima'], ['SC', 'Santa Catarina'], ['SP', 'São Paulo'], ['SE', 'Sergipe'], ['TO', 'Tocantins'],
]
const chave = (t: unknown) => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/^state of /, '').trim()
const POR_NOME = new Map<string, [string, string]>([...ESTADOS.map(([uf, nome]) => [chave(nome), [uf, nome]] as [string, [string, string]]), ['federal district', ['DF', 'Distrito Federal']]])
const ufDe = (region: unknown) => POR_NOME.get(chave(region))?.[0] ?? ''
const nomeUf = (region: unknown) => POR_NOME.get(chave(region))?.[1] ?? String(region ?? '')

function kpis(l: Linha | undefined): KpisGA {
  const n = (k: string) => Number(l?.[k] ?? 0)
  return {
    sessoes: n('sessions'), usuarios: n('totalUsers'), novos: n('newUsers'), compras: n('ecommercePurchases'), receita: n('purchaseRevenue'),
    conv: conv(n('ecommercePurchases'), n('sessions')), engajamento: l ? n('engagementRate') * 100 : null, duracao: l ? n('averageSessionDuration') : null,
  }
}
const item = (ls: Linha[], dim: string): ItemGA[] => ls.filter(l => !VAZIOS.has(String(l[dim]))).map(l => ({
  nome: String(l[dim]), vistos: Number(l.itemsViewed), carrinho: Number(l.itemsAddedToCart), comprados: Number(l.itemsPurchased), receita: Number(l.itemRevenue),
}))
const dataISO = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`

export async function painelGA4(de: string, ate: string, forcar: boolean): Promise<RespostaGA4> {
  const { deAnt, ateAnt } = periodoAnterior(de, ate)
  exigirGA()
  const [r, loja] = await Promise.all([
    rodar(RELS, de, ate, forcar),
    // Saúde do tracking: as compras do GA4 contra os pedidos pagos da Nuvemshop no mesmo período.
    nuvemPronta() ? lojaDiaria(de, ate, forcar).then(x => ({ x, erro: null as string | null })).catch(e => ({ x: null, erro: e instanceof FalhaFonte ? e.message : 'Falha ao consultar a Nuvemshop.' }))
      : Promise.resolve({ x: null, erro: 'Nuvemshop não conectada.' }),
  ])
  const o = r.out
  const k = o.kpis ?? []
  const evAt = new Map((o.eventos ?? []).filter(l => l.dateRange !== 'anterior').map(l => [String(l.eventName), Number(l.eventCount)]))
  const evAnt = new Map((o.eventos ?? []).filter(l => l.dateRange === 'anterior').map(l => [String(l.eventName), Number(l.eventCount)]))
  const eventos: EventoGA[] = EVENTOS_ECOM.map(evento => ({ evento, atual: evAt.get(evento) ?? 0, anterior: evAnt.get(evento) ?? 0 }))
  const diario: DiaGA[] = (o.diario ?? []).map(l => ({ dia: dataISO(String(l.date)), sessoes: Number(l.sessions), compras: Number(l.ecommercePurchases), receita: Number(l.purchaseRevenue) }))
    .sort((a, b) => a.dia.localeCompare(b.dia))
  const ld = loja.x?.diarioLoja ?? null
  return {
    fonte: 'real', atualizadoEm: new Date(r.em).toISOString(), periodo: { de, ate, deAnt, ateAnt },
    atual: kpis(k.find(l => l.dateRange !== 'anterior')), anterior: kpis(k.find(l => l.dateRange === 'anterior')), diario,
    estados: seg(o.estados ?? [], 'region').map((s, i) => ({ ...s, nome: nomeUf(o.estados[i].region), uf: ufDe(o.estados[i].region) })).filter(s => /^[A-Z]{2}$/.test(s.uf)),
    cidades: seg(o.cidades ?? [], 'city').map((s, i) => ({ ...s, uf: ufDe(o.cidades[i].region) })).filter(s => !VAZIOS.has(s.nome) && s.nome !== 'Não definido'),
    dispositivos: seg(o.dispositivos ?? [], 'deviceCategory', pt), sistemas: seg(o.sistemas ?? [], 'operatingSystem', pt),
    navegadores: seg(o.navegadores ?? [], 'browser', pt), resolucoes: seg(o.resolucoes ?? [], 'screenResolution', pt),
    canais: seg(o.canais ?? [], 'sessionDefaultChannelGroup', pt), origens: seg(o.origens ?? [], 'sessionSourceMedium', pt),
    campanhas: seg(o.campanhas ?? [], 'sessionCampaignName', pt), conteudos: seg(o.conteudos ?? [], 'sessionManualAdContent', pt),
    entradas: (o.entradas ?? []).map((l): PaginaGA => ({
      caminho: String(l.landingPage) || '/', sessoes: Number(l.sessions), engajamento: Number(l.engagementRate) * 100, rejeicao: Number(l.bounceRate) * 100,
      duracao: Number(l.averageSessionDuration), compras: Number(l.ecommercePurchases),
    })).filter(p => !VAZIOS.has(p.caminho)),
    paginas: (o.paginas ?? []).map((l): VistaGA => ({
      caminho: String(l.pagePath) || '/', views: Number(l.screenPageViews), usuarios: Number(l.activeUsers),
      tempo: Number(l.activeUsers) ? Number(l.userEngagementDuration) / Number(l.activeUsers) : null,
    })),
    itens: item(o.itens ?? [], 'itemName'), marcas: item(o.marcas ?? [], 'itemBrand'), categorias: item(o.categorias ?? [], 'itemCategory'),
    horas: (o.horas ?? []).map(l => ({ dia: Number(l.dayOfWeek), hora: Number(l.hour), sessoes: Number(l.sessions), compras: Number(l.ecommercePurchases) })),
    novos: seg(o.novos ?? [], 'newVsReturning', pt).filter(s => s.nome !== 'Não definido'),
    idades: seg(o.idades ?? [], 'userAgeBracket', pt).sort((a, b) => a.nome.localeCompare(b.nome)), generos: seg(o.generos ?? [], 'userGender', pt),
    buscas: (o.buscas ?? []).filter(l => !VAZIOS.has(String(l.searchTerm))).map(l => ({ termo: String(l.searchTerm), buscas: Number(l.eventCount) })),
    cupons: (o.cupons ?? []).filter(l => !VAZIOS.has(String(l.orderCoupon))).map(l => ({ cupom: String(l.orderCoupon), compras: Number(l.ecommercePurchases), receita: Number(l.purchaseRevenue) })),
    eventos,
    loja: ld ? { pedidos: ld.reduce((s, d) => s + d.pedidos, 0), receita: ld.reduce((s, d) => s + d.faturamento, 0), diario: ld.map(d => ({ dia: d.dia, pedidos: d.pedidos, receita: d.faturamento })) } : null,
    erroLoja: loja.erro, falhas: r.falhas,
  }
}

// ---------------- Tempo real (aba Live) ----------------
export async function gaAgora(forcar: boolean): Promise<RespostaGA4Agora> {
  exigirGA()
  const r = await comCache(`ga4:agora:${env.gaPropriedade}`, async () => {
    const rt = (dims: string[]) => gaPost('runRealtimeReport', { dimensions: dims.map(name => ({ name })), metrics: [{ name: 'activeUsers' }], limit: '50' }).then(ler)
    const [total, cidades, disp] = await Promise.all([rt([]), rt(['city']), rt(['deviceCategory'])])
    return {
      ativos: Number(total[0]?.activeUsers ?? 0),
      cidades: cidades.filter(l => !VAZIOS.has(String(l.city))).map(l => ({ nome: String(l.city), ativos: Number(l.activeUsers) })).sort((a, b) => b.ativos - a.ativos).slice(0, 8),
      dispositivos: disp.map(l => ({ nome: pt(String(l.deviceCategory)), ativos: Number(l.activeUsers) })).sort((a, b) => b.ativos - a.ativos),
    }
  }, forcar, 30_000)
  return { fonte: 'real', atualizadoEm: new Date(r.em).toISOString(), ...r.dados }
}
