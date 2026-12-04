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
  { id: 'estados', dims: ['region', 'regionId'], mets: SEG, filtro: BR, ordem: 'sessions', limite: 40 },
  { id: 'cidades', dims: ['city', 'regionId'], mets: SEG, filtro: BR, ordem: 'sessions', limite: 100 },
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
const ufDe = (regionId: unknown) => String(regionId ?? '').replace(/^BR-/, '').toUpperCase()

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

export async function painelGA4(de: string, ate: string, forcar: boolean, simular: boolean): Promise<RespostaGA4> {
  const { deAnt, ateAnt } = periodoAnterior(de, ate)
  if (simular) return simularGA4(de, ate)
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
    estados: seg(o.estados ?? [], 'region').map((s, i) => ({ ...s, uf: ufDe(o.estados[i].regionId) })).filter(s => /^[A-Z]{2}$/.test(s.uf)),
    cidades: seg(o.cidades ?? [], 'city').map((s, i) => ({ ...s, uf: ufDe(o.cidades[i].regionId) })).filter(s => !VAZIOS.has(s.nome) && s.nome !== 'Não definido'),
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
    erroLoja: loja.erro, falhas: r.falhas, simulado: false,
  }
}

// ---------------- Tempo real (aba Live) ----------------
export async function gaAgora(forcar: boolean, simular: boolean): Promise<RespostaGA4Agora> {
  if (simular) {
    const ativos = 40 + Math.round(Math.sin(Date.now() / 90_000) * 12 + 12)
    return {
      fonte: 'demo', atualizadoEm: new Date().toISOString(), ativos,
      cidades: [['São Paulo', 0.38], ['Rio de Janeiro', 0.12], ['Osasco', 0.07], ['Belo Horizonte', 0.06], ['Campinas', 0.05]].map(([nome, p]) => ({ nome: String(nome), ativos: Math.round(ativos * Number(p)) })),
      dispositivos: [{ nome: 'Celular', ativos: Math.round(ativos * 0.82) }, { nome: 'Computador', ativos: Math.round(ativos * 0.16) }, { nome: 'Tablet', ativos: Math.round(ativos * 0.02) }],
    }
  }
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

// ---------------- Simulação (?simular=1): ver a tela antes de conectar o GA4 ----------------
function simularGA4(de: string, ate: string): RespostaGA4 {
  const { deAnt, ateAnt } = periodoAnterior(de, ate)
  let s = 7
  const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280 }
  const mk = (nome: string, sessoes: number, cv: number, ticket = 230): SegGA => {
    const compras = Math.round(sessoes * cv)
    return { nome, sessoes, compras, receita: compras * ticket * (0.85 + rnd() * 0.3), conv: conv(compras, sessoes) }
  }
  const UFS: [string, number][] = [['SP', 9800], ['RJ', 2600], ['MG', 2100], ['PR', 1100], ['RS', 900], ['BA', 850], ['SC', 700], ['PE', 520], ['GO', 480], ['DF', 460], ['CE', 400], ['ES', 330], ['PA', 260], ['MT', 200], ['MS', 180], ['PB', 150], ['RN', 140], ['AM', 130], ['AL', 110], ['MA', 100], ['SE', 80], ['PI', 70], ['TO', 50], ['RO', 45], ['AP', 20], ['AC', 18], ['RR', 12]]
  const estados = UFS.map(([uf, n]) => ({ ...mk(uf, n, 0.008 + rnd() * 0.012), uf }))
  const cid: [string, string, number][] = [['São Paulo', 'SP', 4300], ['Rio de Janeiro', 'RJ', 1500], ['Osasco', 'SP', 620], ['Guarulhos', 'SP', 560], ['Belo Horizonte', 'MG', 540], ['Campinas', 'SP', 480], ['Santo André', 'SP', 410], ['Curitiba', 'PR', 400], ['São Bernardo do Campo', 'SP', 380], ['Mogi das Cruzes', 'SP', 300], ['Salvador', 'BA', 290], ['Porto Alegre', 'RS', 280], ['Brasília', 'DF', 270], ['Recife', 'PE', 220], ['Goiânia', 'GO', 200]]
  const sessoes = estados.reduce((a, b) => a + b.sessoes, 0)
  const compras = estados.reduce((a, b) => a + b.compras, 0)
  const receita = estados.reduce((a, b) => a + b.receita, 0)
  const dias: string[] = []
  for (let d = new Date(`${de}T12:00:00Z`); d.toISOString().slice(0, 10) <= ate; d = new Date(d.getTime() + 86_400_000)) dias.push(d.toISOString().slice(0, 10))
  const diario = dias.map(dia => { const f = (0.7 + rnd() * 0.6) / dias.length; return { dia, sessoes: Math.round(sessoes * f), compras: Math.round(compras * f), receita: receita * f } })
  const PROD = ['Tênis Runner Pro Preto', 'Camiseta Básica Off-White', 'Boné Aba Curva Azul Marinho', 'Bermuda Sport Branco/Vermelho', 'Calça Jogger Preta', 'Polo Piquet Verde', 'Jaqueta Corta-Vento Preta', 'Meia Cano Alto Kit 3']
  const itens = PROD.map((nome, i) => { const v = Math.round(3000 / (i + 1.3)); const c = Math.round(v * (0.06 + rnd() * 0.06)); const p = Math.round(c * (0.2 + rnd() * 0.25)); return { nome, vistos: v, carrinho: c, comprados: p, receita: p * (120 + rnd() * 200) } })
  const horas = Array.from({ length: 7 * 24 }, (_, i) => {
    const dia = Math.floor(i / 24), hora = i % 24
    const f = Math.max(0.05, Math.sin(((hora - 6) / 24) * Math.PI * 2 - 0.6) + 1) * (dia === 0 || dia === 6 ? 0.8 : 1) * (hora === 20 || hora === 21 ? 1.6 : 1)
    const ss = Math.round(f * 60 * (0.8 + rnd() * 0.4))
    return { dia, hora, sessoes: ss, compras: Math.round(ss * 0.013 * (0.5 + rnd())) }
  })
  const k = (f: number): KpisGA => ({ sessoes: Math.round(sessoes * f), usuarios: Math.round(sessoes * 0.78 * f), novos: Math.round(sessoes * 0.55 * f), compras: Math.round(compras * f), receita: receita * f, conv: conv(compras, sessoes), engajamento: 58.4 * (f > 0.95 ? 1 : 0.96), duracao: 104 * f })
  const lojaDia = diario.map(d => ({ dia: d.dia, pedidos: Math.round(d.compras * 1.18), receita: d.receita * 1.15 }))
  return {
    fonte: 'demo', atualizadoEm: new Date().toISOString(), periodo: { de, ate, deAnt, ateAnt }, atual: k(1), anterior: k(0.9), diario,
    estados, cidades: cid.map(([nome, uf, n]) => ({ ...mk(nome, n, 0.008 + rnd() * 0.012), uf })),
    dispositivos: [mk('Celular', Math.round(sessoes * 0.81), 0.009), mk('Computador', Math.round(sessoes * 0.17), 0.018, 280), mk('Tablet', Math.round(sessoes * 0.02), 0.01)],
    sistemas: [mk('Android', Math.round(sessoes * 0.5), 0.008), mk('iOS', Math.round(sessoes * 0.31), 0.013), mk('Windows', Math.round(sessoes * 0.14), 0.017), mk('Macintosh', Math.round(sessoes * 0.04), 0.02)],
    navegadores: [mk('Chrome', Math.round(sessoes * 0.55), 0.01), mk('Safari', Math.round(sessoes * 0.27), 0.013), mk('Instagram', Math.round(sessoes * 0.11), 0.006), mk('Edge', Math.round(sessoes * 0.04), 0.015)],
    resolucoes: [mk('390x844', Math.round(sessoes * 0.18), 0.012), mk('360x800', Math.round(sessoes * 0.16), 0.008), mk('1920x1080', Math.round(sessoes * 0.07), 0.018), mk('414x896', Math.round(sessoes * 0.06), 0.011)],
    canais: [mk('Social pago', Math.round(sessoes * 0.46), 0.009), mk('Direto', Math.round(sessoes * 0.2), 0.016), mk('Social orgânico', Math.round(sessoes * 0.15), 0.007), mk('Busca orgânica', Math.round(sessoes * 0.12), 0.02), mk('Referência', Math.round(sessoes * 0.04), 0.01), mk('Não atribuído', Math.round(sessoes * 0.03), 0.004)],
    origens: [mk('ig / paid', Math.round(sessoes * 0.3), 0.009), mk('fb / paid', Math.round(sessoes * 0.16), 0.008), mk('(direct) / (none)', Math.round(sessoes * 0.2), 0.016), mk('google / organic', Math.round(sessoes * 0.12), 0.02), mk('l.instagram.com / referral', Math.round(sessoes * 0.1), 0.007)],
    campanhas: [mk('vendas_ecommerce_outubro', Math.round(sessoes * 0.28), 0.01), mk('vendas_catalogo_outubro_ecom', Math.round(sessoes * 0.15), 0.008), mk('Gshop | Live | Black', Math.round(sessoes * 0.03), 0.012), mk('Não definido', Math.round(sessoes * 0.5), 0.012)],
    conteudos: [mk('video_tenis_runner', Math.round(sessoes * 0.12), 0.011), mk('carrossel_bones', Math.round(sessoes * 0.09), 0.009), mk('estatico_black', Math.round(sessoes * 0.06), 0.008)],
    entradas: [['/', 0.34], ['/produtos/tenis-runner-pro-preto', 0.11], ['/bones', 0.08], ['/black-friday', 0.07], ['/produtos/camiseta-basica-off-white', 0.05], ['/search?q=jordan', 0.02]].map(([c, f]) => ({ caminho: String(c), sessoes: Math.round(sessoes * Number(f)), engajamento: 45 + rnd() * 30, rejeicao: 25 + rnd() * 30, duracao: 40 + rnd() * 120, compras: Math.round(compras * Number(f)) })),
    paginas: [['/', 0.3], ['/produtos/tenis-runner-pro-preto', 0.12], ['/checkout/v3/next', 0.06], ['/bones', 0.08], ['/carrinho', 0.05]].map(([c, f]) => ({ caminho: String(c), views: Math.round(sessoes * 2.6 * Number(f)), usuarios: Math.round(sessoes * 0.7 * Number(f)), tempo: 20 + rnd() * 90 })),
    itens, marcas: ['Nike', 'Jordan', 'Lacoste', 'Tommy', 'Adidas'].map((nome, i) => ({ nome, vistos: Math.round(5000 / (i + 1)), carrinho: Math.round(400 / (i + 1)), comprados: Math.round(90 / (i + 1)), receita: 21000 / (i + 1) })),
    categorias: ['Tênis', 'Camisetas', 'Bonés', 'Bermudas', 'Calças'].map((nome, i) => ({ nome, vistos: Math.round(4500 / (i + 1)), carrinho: Math.round(380 / (i + 1)), comprados: Math.round(80 / (i + 1)), receita: 19000 / (i + 1) })),
    horas, novos: [mk('Novos', Math.round(sessoes * 0.62), 0.007), mk('Recorrentes', Math.round(sessoes * 0.38), 0.019)],
    idades: [mk('18-24', Math.round(sessoes * 0.24), 0.007), mk('25-34', Math.round(sessoes * 0.38), 0.012), mk('35-44', Math.round(sessoes * 0.21), 0.014), mk('45-54', Math.round(sessoes * 0.1), 0.012), mk('55-64', Math.round(sessoes * 0.05), 0.009), mk('65+', Math.round(sessoes * 0.02), 0.006)],
    generos: [mk('Masculino', Math.round(sessoes * 0.71), 0.012), mk('Feminino', Math.round(sessoes * 0.27), 0.01), mk('Não informado', Math.round(sessoes * 0.02), 0.005)],
    buscas: [['jordan', 320], ['nike', 280], ['bone', 210], ['lacoste', 150], ['meia', 90], ['tommy', 80], ['air max', 60]].map(([termo, b]) => ({ termo: String(termo), buscas: Number(b) })),
    cupons: [{ cupom: 'BLACK10', compras: 42, receita: 9800 }, { cupom: 'FRETEGRATIS', compras: 18, receita: 4100 }, { cupom: 'LIVE10', compras: 9, receita: 2200 }],
    eventos: EVENTOS_ECOM.map((evento, i) => { const v = Math.round(sessoes * [3.1, 1.6, 0.14, 0.05, 0.035, 0.03, 0.011][i]); return { evento, atual: evento === 'add_payment_info' ? 0 : v, anterior: Math.round(v * 0.92) } }),
    loja: { pedidos: lojaDia.reduce((a, b) => a + b.pedidos, 0), receita: lojaDia.reduce((a, b) => a + b.receita, 0), diario: lojaDia },
    erroLoja: null, falhas: {}, simulado: true,
  }
}
