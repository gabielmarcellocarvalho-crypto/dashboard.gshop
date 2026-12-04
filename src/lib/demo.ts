import 'server-only'
import { hojeSP, listaDias } from './datas'

// DADOS FICTÍCIOS, só para ver o layout antes dos tokens. Imita o formato cru das APIs,
// então passa pelo mesmo código de cálculo dos dados reais.
const hash = (s: string) => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13
  return (h >>> 0) / 4294967296
}

interface Ad { id: string; nome: string; conj: string; conjId: string; camp: string; campId: string; gasto: number; roas: number; video: boolean; handle: string; utm: boolean }
const CAMP: [string, number, number, [string, number][]][] = [
  ['Vendas | Remarketing Catálogo', 130, 7.2, [['RMKT Visitantes 30D', 0.6], ['RMKT Carrinho 14D', 0.4]]],
  ['Vendas | Remarketing Reels', 70, 5.6, [['RMKT Engajados IG 90D', 1]]],
  ['Vendas | Lookalike Tommy', 85, 4.1, [['LAL 1% Compradores', 0.7], ['LAL 3% ATC', 0.3]]],
  ['Vendas | Lacoste Aberto', 60, 2.9, [['Aberto 18-35', 1]]],
  ['Vendas | Nike Interesses', 45, 1.9, [['Interesses Streetwear', 1]]],
  ['Tráfego | Puma Drop', 25, 0.8, [['Broad BR', 1]]],
]
const HANDLES = ['camiseta-tommy-classic', 'polo-lacoste-l1212', 'tenis-nike-court', 'moletom-puma-essentials', 'chinelo-lacoste-slide', 'bone-tommy-flag']
export const ADS: Ad[] = CAMP.flatMap(([camp, gasto, roas, conjs], i) => conjs.flatMap(([conj, p], j) =>
  [0, 1].map(k => ({
    id: `9${i}${j}${k}`,
    nome: `Reels ${['Provador', 'Unboxing', 'Look do dia', 'Detalhe do tecido'][(i + j + k) % 4]} ${String(i * 2 + k + 1).padStart(2, '0')}`,
    conj, conjId: `8${i}${j}`, camp, campId: `7${i}`, gasto: gasto * p * (k ? 0.38 : 0.62), roas: roas * (k ? 0.75 : 1.12),
    video: !(i === 0 && k === 1), handle: HANDLES[(i + k) % HANDLES.length], utm: i !== 5,
  }))))

function linhaAd(a: Ad, dia: string) {
  const r = (k: string) => hash(`${a.id}|${dia}|${k}`)
  const sem = [1.12, 0.92, 0.9, 0.95, 1, 1.08, 1.15][new Date(`${dia}T12:00:00Z`).getUTCDay()]
  const spend = a.gasto * (0.75 + r('s') * 0.5) * sem * (dia === hojeSP() ? 0.55 : 1)
  const impressions = Math.round(spend / (14 + r('cpm') * 8) * 1000)
  const reach = Math.round(impressions / (1.15 + r('f') * (a.camp.includes('Remarketing') ? 1.9 : 0.5)))
  const clicks = Math.round(impressions * (0.009 + r('ctr') * 0.011))
  const lpv = Math.round(clicks * (0.68 + r('lpv') * 0.2))
  const atc = Math.round(lpv * (0.07 + r('atc') * 0.06))
  const ic = Math.round(atc * (0.42 + r('ic') * 0.2))
  const compras = Math.min(ic, Math.max(0, Math.round(spend * a.roas * (0.6 + r('p') * 0.8) / 289)))
  const v3 = a.video ? Math.round(impressions * (0.2 + hash(`${a.id}hook`) * 0.22)) : 0
  return { spend, impressions, reach, clicks, lpv, atc, ic, compras, valor: compras * (240 + r('t') * 110), v3, thru: Math.round(v3 * (0.16 + hash(`${a.id}hold`) * 0.28)) }
}

export function demoInsights(p: { level: string; de: string; ate: string; porDia?: boolean; campanhas?: string[] }) {
  const grupos = new Map<string, Record<string, unknown>>()
  const soma = new Map<string, ReturnType<typeof linhaAd>>()
  for (const a of ADS) {
    if (p.campanhas && !p.campanhas.includes(a.campId)) continue
    const ent = { ad: a.id, adset: a.conjId, campaign: a.campId }[p.level] ?? 'conta'
    for (const dia of listaDias(p.de, p.ate)) {
      const chave = `${ent}|${p.porDia ? dia : ''}`
      const l = linhaAd(a, dia)
      const t = soma.get(chave)
      if (t) for (const k of Object.keys(l) as (keyof typeof l)[]) t[k] += l[k]
      else {
        soma.set(chave, { ...l })
        grupos.set(chave, { campaign_id: a.campId, campaign_name: a.camp, adset_id: a.conjId, adset_name: a.conj, ad_id: a.id, ad_name: a.nome, date_start: p.porDia ? dia : p.de })
      }
    }
  }
  const dias = listaDias(p.de, p.ate).length
  return [...grupos].map(([k, id]) => {
    const t = soma.get(k)!
    const reach = p.porDia ? t.reach : Math.max(1, Math.round(t.reach / Math.pow(dias, 0.42)))
    return {
      ...id, spend: t.spend.toFixed(2), impressions: String(t.impressions), reach: String(reach), inline_link_clicks: String(t.clicks),
      actions: ([['landing_page_view', t.lpv], ['add_to_cart', t.atc], ['initiate_checkout', t.ic], ['purchase', t.compras], ['video_view', t.v3]] as [string, number][])
        .map(([action_type, v]) => ({ action_type, value: String(v) })),
      action_values: [{ action_type: 'purchase', value: t.valor.toFixed(2) }],
      video_thruplay_watched_actions: [{ action_type: 'video_view', value: String(t.thru) }],
    }
  })
}

export const demoCampanhasAtivas = () => CAMP.map(([name, gasto], i) => ({
  id: `7${i}`, name, daily_budget: i === 2 ? undefined : String(Math.round(gasto * (i === 0 ? 0.6 : 1.05)) * 100), lifetime_budget: undefined,
}))
export const demoConjuntosAtivos = () => [{ campaign_id: '72', daily_budget: '6000' }, { campaign_id: '72', daily_budget: '3000' }]
export const demoAnunciosAtivos = () => ADS.map(a => ({
  id: a.id, name: a.nome, campaign: { name: a.camp },
  creative: {
    url_tags: a.utm ? 'utm_source=facebook&utm_medium=paid_social&utm_campaign={{campaign.name}}' : undefined,
    object_story_spec: { link: `https://www.gshopcompany.com.br/produtos/${a.handle}/` },
  },
}))

// ---- Nuvemshop: handle, nome, marca, preço, peso de venda, estoque médio por variação
const PROD: [string, string, string, number, number, number][] = [
  ['camiseta-tommy-classic', 'Camiseta Tommy Hilfiger Classic Logo', 'Tommy Hilfiger', 229.9, 14, 9],
  ['polo-lacoste-l1212', 'Polo Lacoste L.12.12 Classic Fit', 'Lacoste', 449.9, 11, 1],
  ['tenis-nike-court', 'Tênis Nike Court Vision Low', 'Nike', 499.9, 8, 4],
  ['moletom-puma-essentials', 'Moletom Puma Essentials Big Logo', 'Puma', 299.9, 6, 26],
  ['chinelo-lacoste-slide', 'Chinelo Lacoste Croco Slide', 'Lacoste', 259.9, 12, 1],
  ['bone-tommy-flag', 'Boné Tommy Hilfiger Flag', 'Tommy Hilfiger', 179.9, 9, 12],
  ['camiseta-nike-sportswear', 'Camiseta Nike Sportswear Club', 'Nike', 149.9, 10, 17],
  ['bermuda-puma-ess', 'Bermuda Puma Essentials', 'Puma', 169.9, 5, 15],
  ['tenis-jordan-1-low', 'Tênis Air Jordan 1 Low', 'Jordan', 899.9, 3, 1],
  ['camiseta-adidas-trefoil', 'Camiseta Adidas Trefoil', 'Adidas', 199.9, 5, 18],
  ['camiseta-oversized-basica', 'Camiseta Oversized Básica', '', 89.9, 9, 25],
  ['cueca-tommy-kit3', 'Kit 3 Cuecas Tommy', 'Tommy Hilfiger', 219.9, 6, 0],
  ['polo-armani-ax', 'Polo Armani Exchange Piquet', 'Armani Exchange', 389.9, 2, 6],
  ['sueter-lacoste-tricot', 'Suéter Lacoste Tricot', 'Lacoste', 699.9, 1, 0],
]
const TAM = ['P', 'M', 'G', 'GG']
export const demoProdutos = () => [...PROD.map((p, i) => ({ p, i, lp: false })), { p: PROD[1], i: 1, lp: true }].map(({ p, i, lp }) => {
  const id = (lp ? 2000 : 1000) + i
  return {
    id, name: { pt: p[1] }, handle: { pt: p[0] + (lp ? '-lp' : '') }, brand: p[2] || null, published: true, images: [],
    variants: TAM.map((t, k) => ({
      id: id * 10 + k, sku: `${p[0].slice(0, 6).toUpperCase()}${i}-${t}`, price: String(p[3]), stock_management: true,
      stock: Math.max(0, Math.round(p[5] * (0.4 + hash(p[0] + t) * 1.2)) - (k === 3 ? 1 : 0)),
    })),
  }
})

const LAND = 'https://www.gshopcompany.com.br/'
const landing = (o: number) =>
  o < 0.46 ? `${LAND}?utm_source=facebook&utm_medium=paid_social&utm_campaign=x&fbclid=a`
  : o < 0.7 ? LAND
  : o < 0.84 ? `${LAND}?utm_source=ig&utm_medium=social&utm_content=link_in_bio`
  : o < 0.89 ? `${LAND}?fbclid=abc`
  : o < 0.96 ? `${LAND}?gclid=abc`
  : `${LAND}?utm_source=whatsapp&utm_medium=crm`

export function demoPedidos(de: string, ate: string) {
  const total = PROD.reduce((s, p) => s + p[4], 0)
  const out: Record<string, unknown>[] = []
  for (const dia of listaDias(de, ate)) {
    const sem = [1.15, 0.9, 0.88, 0.95, 1, 1.1, 1.2][new Date(`${dia}T12:00:00Z`).getUTCDay()]
    const qtd = Math.round((9 + hash(`${dia}n`) * 9) * sem * (dia === hojeSP() ? 0.5 : 1))
    for (let k = 0; k < qtd; k++) {
      const r = (s: string) => hash(`${dia}|${k}|${s}`)
      const products = Array.from({ length: 1 + (r('q') > 0.62 ? 1 : 0) + (r('q') > 0.9 ? 1 : 0) }, (_, j) => {
        let x = r(`p${j}`) * total
        let i = 0
        while ((x -= PROD[i][4]) > 0 && i < PROD.length - 1) i++
        const lp = i === 1 && r(`lp${j}`) > 0.7
        return { product_id: (lp ? 2000 : 1000) + i, variant_id: 0, name: PROD[i][1], quantity: r(`u${j}`) > 0.93 ? 2 : 1, price: PROD[i][3].toFixed(2), image: null }
      })
      const subtotal = products.reduce((s, p) => s + p.quantity * Number(p.price), 0)
      const desconto = r('d') > 0.6 ? subtotal * 0.08 : 0
      out.push({
        id: `${dia}-${k}`, status: 'closed', payment_status: 'paid', storefront: r('c') > 0.985 ? 'pos' : 'store',
        created_at: `${dia}T${String(9 + Math.floor(r('h') * 14)).padStart(2, '0')}:10:00-03:00`,
        total: (subtotal - desconto + (subtotal > 399 ? 0 : 19.9)).toFixed(2), products, landing_url: landing(r('o')),
      })
    }
  }
  return out
}
