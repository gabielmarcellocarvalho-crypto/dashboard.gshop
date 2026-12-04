// Confere os tokens do .env sem mostrar nenhum valor. Só leitura.  Uso: npm run check
import { existsSync } from 'node:fs'

if (existsSync('.env')) process.loadEnvFile('.env')
const e = k => (process.env[k] ?? '').trim()
const ok = m => console.log(`  OK     ${m}`)
const ruim = m => { console.log(`  FALHA  ${m}`); process.exitCode = 1 }
const nota = m => console.log(`  AVISO  ${m}`)
const data = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(Date.now() - n * 864e5))

async function json(url, headers) {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(40000) })
  const t = await r.text()
  let c; try { c = JSON.parse(t) } catch { c = {} }
  return { status: r.status, c, h: r.headers }
}

console.log('\nMETA ADS')
const tk = e('META_ACCESS_TOKEN')
const contas = [...new Set(e('META_AD_ACCOUNT_IDS').match(/\d{5,}/g) ?? [])].map(id => `act_${id}`)
if (!tk) ruim('META_ACCESS_TOKEN vazio')
if (!contas.length) ruim('META_AD_ACCOUNT_IDS vazio')
if (tk && contas.length) {
  const base = `https://graph.facebook.com/${e('META_API_VERSION') || 'v26.0'}`
  const H = { Authorization: `Bearer ${tk}` }
  try {
    const d = await json(`${base}/debug_token?input_token=${encodeURIComponent(tk)}`, H)
    const i = d.c.data
    if (i) {
      if (i.type === 'SYSTEM_USER') ok('token de usuário do sistema')
      else nota(`token do tipo ${i.type}: o recomendado é usuário do sistema`)
      if (i.expires_at) nota(`o token expira em ${new Date(i.expires_at * 1000).toLocaleDateString('pt-BR')}`)
      else ok('token sem data para expirar')
      if (i.scopes?.includes('ads_read')) ok('permissão ads_read')
      else ruim('falta a permissão ads_read')
    }
    for (const c of contas) {
      const r = await json(`${base}/${c}?fields=name,timezone_name,currency`, H)
      if (r.status !== 200) { ruim(`${c}: ${r.c.error?.message ?? r.status}`); continue }
      ok(`${c}: ${r.c.name}`)
      if (r.c.timezone_name === 'America/Sao_Paulo') ok('fuso America/Sao_Paulo')
      else nota(`fuso ${r.c.timezone_name}: os dias podem deslocar em relação à loja`)
      const s = await json(`${base}/${c}/insights?fields=spend&date_preset=last_7d`, H)
      if (s.status === 200) ok(`insights liberado (7 dias: R$ ${s.c.data?.[0]?.spend ?? '0'})`)
      else ruim(`insights: ${s.c.error?.message ?? s.status}`)
    }
  } catch (x) { ruim(`sem resposta da Meta (${x.name})`) }
}

console.log('\nNUVEMSHOP')
const nt = e('NUVEMSHOP_ACCESS_TOKEN'), loja = e('NUVEMSHOP_STORE_ID')
if (!nt) ruim('NUVEMSHOP_ACCESS_TOKEN vazio')
if (!loja) ruim('NUVEMSHOP_STORE_ID vazio')
if (nt && loja) {
  const base = `https://api.nuvemshop.com.br/${e('NUVEMSHOP_API_VERSION') || 'v1'}/${loja}`
  const H = { Authentication: `bearer ${nt}`, Authorization: `Bearer ${nt}`, 'User-Agent': e('NUVEMSHOP_USER_AGENT') || 'Dashboard G Shop (https://www.gshopcompany.com.br)' }
  try {
    const p = await json(`${base}/products?per_page=1&fields=id`, H)
    if (p.status === 200) ok(`read_products (${p.h.get('x-total-count') ?? '?'} produtos)`)
    else ruim(`produtos: HTTP ${p.status}`)
    const o = await json(`${base}/orders?per_page=50&payment_status=paid&created_at_min=${data(60)}T00:00:00-03:00&fields=id,landing_url,storefront`, H)
    if (o.status === 200) {
      ok(`read_orders (${o.h.get('x-total-count') ?? o.c.length} pedidos pagos em 60 dias)`)
      const com = o.c.filter(x => x.landing_url).length, utm = o.c.filter(x => /utm_source=/.test(x.landing_url ?? '')).length
      if (o.c.length && !com) ruim('nenhum pedido trouxe landing_url: orgânico x pago não funciona. Troque NUVEMSHOP_API_VERSION.')
      else ok(`landing_url em ${com} de ${o.c.length} pedidos recentes; ${utm} com UTM`)
    } else if (o.status === 404) nota('nenhum pedido pago nos últimos 60 dias')
    else ruim(`pedidos: HTTP ${o.status}`)
  } catch (x) { ruim(`sem resposta da Nuvemshop (${x.name})`) }
}

console.log('\nGOOGLE ANALYTICS 4 (opcional)')
const gaId = e('GA4_PROPERTY_ID'), gaEmail = e('GA4_CLIENT_EMAIL'), gaChave = e('GA4_PRIVATE_KEY').replace(/^"|"$/g, '').replace(/\n/g, '\n')
if (!gaId && !gaEmail && !gaChave) nota('GA4 não preenchido: a tela Google Analytics fica desligada')
else {
  if (!/^\d{6,}$/.test(gaId)) ruim(/^G-/i.test(gaId) ? 'GA4_PROPERTY_ID é o ID numérico da propriedade, não o G-XXXX' : 'GA4_PROPERTY_ID precisa ser só números')
  if (!/gserviceaccount\.com$/.test(gaEmail)) ruim('GA4_CLIENT_EMAIL deve ser o client_email da conta de serviço (...iam.gserviceaccount.com)')
  if (/^[0-9a-f]{40}$/.test(gaChave)) ruim('GA4_PRIVATE_KEY recebeu o private_key_id. Use o campo "private_key" do JSON (começa com -----BEGIN PRIVATE KEY-----)')
  else if (!gaChave.includes('BEGIN PRIVATE KEY')) ruim('GA4_PRIVATE_KEY inválida: cole o "private_key" entre aspas duplas, numa linha só, com os \n')
  else if (/^\d{6,}$/.test(gaId) && gaEmail) {
    try {
      const { createSign } = await import('node:crypto')
      const b = x => Buffer.from(x).toString('base64url')
      const t = Math.floor(Date.now() / 1000)
      const corpo = `${b(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b(JSON.stringify({ iss: gaEmail, scope: 'https://www.googleapis.com/auth/analytics.readonly', aud: 'https://oauth2.googleapis.com/token', iat: t, exp: t + 600 }))}`
      const ass = createSign('RSA-SHA256').update(corpo).sign(gaChave, 'base64url')
      const tk = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${corpo}.${ass}` }) }).then(r => r.json())
      if (!tk.access_token) ruim(`o Google recusou a conta de serviço: ${tk.error_description ?? tk.error ?? 'sem detalhe'}`)
      else {
        ok('conta de serviço autenticada')
        const H = { Authorization: `Bearer ${tk.access_token}`, 'Content-Type': 'application/json' }
        const rel = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${gaId}:runReport`, { method: 'POST', headers: H, body: JSON.stringify({ dateRanges: [{ startDate: '7daysAgo', endDate: 'yesterday' }], metrics: [{ name: 'sessions' }, { name: 'ecommercePurchases' }] }) })
        const j = await rel.json()
        if (rel.ok) ok(`propriedade ${gaId} liberada (7 dias: ${j.rows?.[0]?.metricValues?.[0]?.value ?? 0} sessões, ${j.rows?.[0]?.metricValues?.[1]?.value ?? 0} compras)`)
        else if (JSON.stringify(j.error ?? '').includes('SERVICE_DISABLED')) ruim(`Google Analytics Data API desativada no projeto. Ative em https://console.cloud.google.com/apis/library/analyticsdata.googleapis.com?project=${(j.error.message.match(/project (\d+)/) ?? [])[1] ?? ''}`)
        else ruim(rel.status === 403 ? `sem acesso à propriedade: adicione ${gaEmail} como Leitor no GA4 e ative a Google Analytics Data API` : `relatório: ${j.error?.message ?? rel.status}`)
      }
    } catch (x) { ruim(`chave inválida ou sem resposta do Google (${x.code ?? x.name})`) }
  }
}

console.log('\nACESSO')
if (e('DASHBOARD_PASSWORD')) ok('senha definida')
else nota('DASHBOARD_PASSWORD vazio: em produção o dash fica bloqueado')
if (e('AUTH_SECRET').length >= 16) ok('AUTH_SECRET definido')
else ruim('AUTH_SECRET precisa de 16 caracteres ou mais')
console.log('')
