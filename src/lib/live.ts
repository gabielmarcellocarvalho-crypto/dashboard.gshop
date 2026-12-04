import 'server-only'
import { emDemo, env, metaPronta, nuvemPronta } from './env'
import { comCache } from './cache'
import { hojeSP, somarDias } from './datas'
import { FalhaFonte } from './erros'
import { acao, metaTudo } from './meta'
import { catalogo, indexar, nuvemGet, nuvemTudo, texto } from './nuvemshop'
import { ehCampanhaLive } from '@/config/regras'
import type { EstadoLive, LiveCupom, LiveEvento, LiveLoja, LiveMeta, LiveProduto, RespostaLive } from './types'

type Linha = Record<string, unknown>
const n = (v: unknown) => Number(v ?? 0) || 0
const MIN = 60_000
const H = 60 * MIN
// A loja e a conta de anúncios estão em São Paulo (sem horário de verão desde 2019).
const OFFSET_MS = 3 * H
const isoSP = (ms: number) => `${new Date(ms - OFFSET_MS).toISOString().slice(0, 19)}-03:00`
const diaSP = (ms: number) => new Date(ms - OFFSET_MS).toISOString().slice(0, 10)
const lerData = (s: unknown) => Date.parse(String(s ?? '').replace(' ', 'T').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'))
// Ao vivo, a loja muda a cada pedido e a Meta a cada poucos minutos: cache curto, mas o bastante para várias telas abertas não estourarem o limite.
const TTL_META = 60_000
const TTL_LOJA = 20_000

// ---------------- Meta: campanhas de live e janela da sessão ----------------
interface CampLive { id: string; nome: string; conta: string; ligada: boolean; ids: Set<string> }

async function campanhasLive(forcar: boolean): Promise<CampLive[]> {
  const agora = Date.now()
  const r = await Promise.all(env.metaContas.map(async conta => {
    const c = await comCache(`live:camps:${conta}`, () => metaTudo(`${conta}/campaigns`, {
      fields: 'id,name,effective_status,adsets.limit(100){id,effective_status,start_time,end_time}', limit: '200',
    }), forcar, TTL_META)
    return c.dados.filter(x => ehCampanhaLive(String(x.name ?? ''))).map((x): CampLive => {
      const conjs = ((x.adsets as { data?: Linha[] } | undefined)?.data ?? [])
      // Campanha ativa com conjunto ativo dentro das datas: a Meta mantém "ACTIVE" em conjunto que já terminou.
      const ligada = x.effective_status === 'ACTIVE' && conjs.some(a => a.effective_status === 'ACTIVE'
        && (!a.end_time || lerData(a.end_time) > agora) && (!a.start_time || lerData(a.start_time) <= agora))
      return { id: String(x.id), nome: String(x.name), conta, ligada, ids: new Set([String(x.id), ...conjs.map(a => String(a.id))]) }
    })
  }))
  return r.flat()
}

// Entrega por hora dos últimos 30 dias: as horas com impressão desenham as sessões de live.
async function horasLive(conta: string, ids: string[], forcar: boolean) {
  const ate = hojeSP()
  return comCache(`live:horas:${conta}:${ids.join(',')}:${ate}`, () => metaTudo(`${conta}/insights`, {
    level: 'account', fields: 'spend,impressions,inline_link_clicks,actions', limit: '500',
    time_range: JSON.stringify({ since: somarDias(ate, -29), until: ate }), time_increment: '1',
    breakdowns: 'hourly_stats_aggregated_by_advertiser_time_zone', use_unified_attribution_setting: 'true',
    filtering: JSON.stringify([{ field: 'campaign.id', operator: 'IN', value: ids }]),
  }), forcar, TTL_META)
}

// Registro de atividades: dá o minuto exato em que a campanha (ou o conjunto) foi ligada ou desligada.
async function atividades(conta: string, forcar: boolean) {
  return comCache(`live:ativ:${conta}`, () => metaTudo(`${conta}/activities`, {
    fields: 'event_time,event_type,object_id,extra_data', category: 'STATUS', limit: '100',
    since: String(Math.floor((Date.now() - 30 * 86_400_000) / 1000)),
  }, 1), forcar, TTL_META).catch(e => {
    console.warn('[live] registro de atividades indisponível:', e instanceof FalhaFonte ? e.message : 'falha de rede')
    return { dados: [] as Linha[], em: Date.now() }
  })
}

const inicioHora = (l: Linha) => lerData(`${l.date_start}T${String(l.hourly_stats_aggregated_by_advertiser_time_zone ?? '').slice(0, 8)}-03:00`)
const ENGAJ = ['post_engagement', 'page_engagement']
const SITE = ['omni_view_content', 'view_content', 'offsite_conversion.fb_pixel_view_content']

interface Janela { estado: EstadoLive; inicio: number | null; fim: number | null }

export function acharSessao(horas: number[], trocas: { em: number; ligou: boolean }[], ligada: boolean, agora: number): Janela {
  const blocos: { ini: number; fim: number }[] = []
  for (const h of [...new Set(horas)].sort((a, b) => a - b)) {
    const b = blocos[blocos.length - 1]
    if (b && h - b.fim <= 2 * H) b.fim = h // uma hora sem entrega no meio ainda é a mesma live
    else blocos.push({ ini: h, fim: h })
  }
  const ult = blocos[blocos.length - 1]
  const ordem = [...trocas].sort((a, b) => a.em - b.em)
  const ligou = ordem.filter(t => t.ligou)
  const ultLigou = ligou[ligou.length - 1]?.em ?? null
  const ultDesl = ordem.filter(t => !t.ligou).pop()?.em ?? null
  // Minuto exato do início: a ligação registrada logo antes (ou dentro) da primeira hora com entrega.
  const inicioDe = (b: { ini: number }) => ligou.filter(t => t.em >= b.ini - 30 * MIN && t.em < b.ini + H).pop()?.em ?? b.ini
  const entregandoAgora = Boolean(ult && agora - (ult.fim + H) < H) // a Meta leva alguns minutos para registrar a hora atual
  const acabouDeLigar = ultLigou !== null && agora - ultLigou < 3 * H && (ultDesl === null || ultDesl < ultLigou)

  if (ligada && (entregandoAgora || acabouDeLigar)) {
    return { estado: 'ao_vivo', inicio: entregandoAgora && ult ? inicioDe(ult) : ultLigou ?? agora, fim: null }
  }
  if (!ult) return { estado: 'sem_live', inicio: null, fim: null }
  const desligou = ordem.filter(t => !t.ligou && t.em >= ult.fim && t.em <= ult.fim + 2 * H).pop()?.em
  return { estado: 'encerrada', inicio: inicioDe(ult), fim: Math.min(agora, desligou ?? ult.fim + H) }
}

async function metaLive(forcar: boolean) {
  const camps = await campanhasLive(forcar)
  const agora = Date.now()
  const tempos: number[] = []
  if (!camps.length) return { camps, janela: { estado: 'sem_live', inicio: null, fim: null } as Janela, meta: null, tempos }

  const porConta = await Promise.all([...new Set(camps.map(c => c.conta))].map(async conta => {
    const minhas = camps.filter(c => c.conta === conta)
    const ids = new Set(minhas.flatMap(c => [...c.ids]))
    const [h, a] = await Promise.all([horasLive(conta, minhas.map(c => c.id), forcar), atividades(conta, forcar)])
    tempos.push(h.em, a.em)
    const trocas = a.dados.filter(x => ids.has(String(x.object_id)) && /run_status/.test(String(x.event_type))).map(x => {
      let novo = ''
      try { const e = JSON.parse(String(x.extra_data ?? '{}')); novo = String(e.new_value ?? e.run_status?.new_value ?? '') } catch { /* sem detalhe */ }
      return { em: lerData(x.event_time), ligou: /^(ativa|active|1)$/i.test(novo) }
    }).filter(t => Number.isFinite(t.em))
    return { conta, minhas, horas: h.dados, trocas }
  }))

  const janela = acharSessao(
    porConta.flatMap(p => p.horas.filter(l => n(l.impressions) > 0).map(inicioHora)).filter(Number.isFinite),
    porConta.flatMap(p => p.trocas), camps.some(c => c.ligada), agora,
  )
  if (janela.inicio === null) return { camps, janela, meta: null, tempos }

  const ini = janela.inicio
  const fim = janela.fim ?? agora
  const meta: LiveMeta = { impressoes: 0, alcance: 0, cliques: 0, engajamento: 0, visitasPerfil: 0, visitasSite: 0, investimento: 0, videoViews: 0 }
  for (const p of porConta) for (const l of p.horas) {
    const h = inicioHora(l)
    if (h < ini - (ini % H) || h > fim) continue // a hora em que a live começou conta inteira
    meta.impressoes += n(l.impressions); meta.cliques += n(l.inline_link_clicks); meta.investimento += n(l.spend)
    meta.engajamento += acao(l.actions, ...ENGAJ); meta.visitasSite += acao(l.actions, ...SITE); meta.videoViews += acao(l.actions, 'video_view')
  }

  // Alcance e visitas ao perfil não existem por hora: vêm do dia da live. Campanha de live costuma rodar só durante a live.
  const dias = await Promise.all(porConta.map(p => comCache(`live:dia:${p.conta}:${diaSP(ini)}:${diaSP(fim)}:${p.minhas.map(c => c.id).join(',')}`,
    () => metaTudo(`${p.conta}/insights`, {
      level: 'account', fields: 'spend,impressions,reach,inline_link_clicks,actions,instagram_profile_visits',
      time_range: JSON.stringify({ since: diaSP(ini), until: diaSP(fim) }), use_unified_attribution_setting: 'true',
      filtering: JSON.stringify([{ field: 'campaign.id', operator: 'IN', value: p.minhas.map(c => c.id) }]),
    }), forcar, janela.fim ? 10 * MIN : TTL_META)))
  const dia = dias.flatMap(d => { tempos.push(d.em); return d.dados })
  meta.alcance = dia.reduce((s, l) => s + n(l.reach), 0)
  meta.visitasPerfil = dia.reduce((s, l) => s + n(l.instagram_profile_visits), 0)
  if (!meta.impressoes) { // a hora atual ainda não fechou na Meta: o dia já tem o número
    meta.impressoes = dia.reduce((s, l) => s + n(l.impressions), 0)
    meta.cliques = dia.reduce((s, l) => s + n(l.inline_link_clicks), 0)
    meta.investimento = dia.reduce((s, l) => s + n(l.spend), 0)
    meta.engajamento = dia.reduce((s, l) => s + acao(l.actions, ...ENGAJ), 0)
    meta.visitasSite = dia.reduce((s, l) => s + acao(l.actions, ...SITE), 0)
    meta.videoViews = dia.reduce((s, l) => s + acao(l.actions, 'video_view'), 0)
  }
  return { camps, janela, meta, tempos }
}

// ---------------- Nuvemshop: o que aconteceu na loja durante a live ----------------
const UF: Record<string, string> = {
  acre: 'AC', alagoas: 'AL', amapa: 'AP', amazonas: 'AM', bahia: 'BA', ceara: 'CE', 'distrito federal': 'DF', 'espirito santo': 'ES',
  goias: 'GO', maranhao: 'MA', 'mato grosso': 'MT', 'mato grosso do sul': 'MS', 'minas gerais': 'MG', para: 'PA', paraiba: 'PB',
  parana: 'PR', pernambuco: 'PE', piaui: 'PI', 'rio de janeiro': 'RJ', 'rio grande do norte': 'RN', 'rio grande do sul': 'RS',
  rondonia: 'RO', roraima: 'RR', 'santa catarina': 'SC', 'sao paulo': 'SP', sergipe: 'SE', tocantins: 'TO',
}
const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()

// Só o primeiro nome e a inicial do sobrenome, como no aviso da loja.
export function nomeCurto(nome: unknown) {
  const p = String(nome ?? '').trim().split(/\s+/).filter(Boolean)
  if (!p.length) return 'Cliente'
  return p.length > 1 ? `${cap(p[0])} ${p[p.length - 1].charAt(0).toUpperCase()}.` : cap(p[0])
}
function local(o: Linha) {
  const end = (o.shipping_address as Linha | null | undefined) ?? {}
  const cidade = String(end.city ?? o.shipping_city ?? o.billing_city ?? '').trim()
  const prov = String(end.province ?? o.shipping_province ?? o.billing_province ?? '').trim()
  const uf = prov.length === 2 ? prov.toUpperCase() : UF[semAcento(prov)] ?? prov
  return [cidade, uf].filter(Boolean).join('/')
}
const itens = (o: Linha) => ((o.products as Linha[] | undefined) ?? [])

function evento(id: string, tipo: LiveEvento['tipo'], em: unknown, o: Linha): LiveEvento {
  const ps = itens(o)
  return {
    id, tipo, em: new Date(lerData(em)).toISOString(), valor: n(o.total), cliente: nomeCurto(o.contact_name ?? o.billing_name ?? o.shipping_name),
    local: local(o), produto: ps.length ? texto(ps[0].name) : '', mais: Math.max(0, ps.length - 1),
  }
}

async function estoqueAgora(id: string) {
  const r = await comCache(`live:estoque:${id}`, async () => (await nuvemGet(`products/${id}`, { fields: 'id,variants' })).dados as unknown as Linha, false, MIN)
  const vs = ((r.dados.variants as Linha[] | undefined) ?? [])
  const ctrl = vs.filter(v => v.stock_management !== false && v.stock !== null && v.stock !== undefined && v.stock !== '')
  return {
    // Variação sem controle de estoque = ilimitada: o total não faz sentido.
    estoque: ctrl.length === vs.length && vs.length ? ctrl.reduce((s, v) => s + Math.max(0, n(v.stock)), 0) : null,
    acabando: ctrl.map(v => ({ nome: ((v.values as unknown[] | undefined) ?? []).map(texto).join(' / ') || 'Única', estoque: Math.max(0, n(v.stock)) }))
      .filter(v => v.estoque <= env.estoqueCritico).sort((a, b) => a.estoque - b.estoque),
  }
}

async function lojaLive(ini: number, fim: number | null, forcar: boolean): Promise<{ loja: LiveLoja; em: number }> {
  const janela = { created_at_min: isoSP(ini), ...(fim ? { created_at_max: isoSP(fim) } : {}) }
  const chave = `${ini}:${fim ?? 'agora'}`
  const ttl = fim ? env.cacheMs : TTL_LOJA
  let carrinhosOk = true
  const [peds, carts, cat] = await Promise.all([
    comCache(`live:pedidos:${chave}`, () => nuvemTudo('orders', {
      ...janela, status: 'any',
      fields: 'id,created_at,paid_at,payment_status,status,total,coupon,discount_coupon,products,shipping_address,contact_name,billing_city,billing_province',
    }), forcar, ttl),
    // /checkouts lista os carrinhos que chegaram ao checkout e não viraram pedido.
    comCache(`live:carrinhos:${chave}`, () => nuvemTudo('checkouts', janela), forcar, ttl).catch(e => {
      console.warn('[live] carrinhos indisponíveis:', e instanceof FalhaFonte ? e.message : 'falha de rede')
      carrinhosOk = false
      return { dados: [] as Linha[], em: Date.now() }
    }),
    catalogo(false),
  ])
  const achar = indexar(cat.dados)
  const pedidos = peds.dados.filter(o => o.status !== 'cancelled' && o.payment_status !== 'voided')
  const pagos = pedidos.filter(o => o.payment_status === 'paid')

  const eventos: LiveEvento[] = []
  for (const o of pedidos) {
    eventos.push(evento(`p${o.id}`, 'pedido', o.created_at, o))
    if (o.payment_status === 'paid') eventos.push(evento(`v${o.id}`, 'pago', o.paid_at ?? o.created_at, o))
  }
  for (const c of carts.dados) eventos.push(evento(`c${c.id}`, 'carrinho', c.created_at, c))
  eventos.sort((a, b) => b.em.localeCompare(a.em))

  const cupons = new Map<string, LiveCupom>()
  for (const o of pedidos) for (const c of (o.coupon as Linha[] | undefined) ?? []) {
    const codigo = String(c.code ?? '').trim().toUpperCase()
    if (!codigo || codigo.startsWith('EDIT-ORDER')) continue // cupom interno criado ao editar pedido
    const x = cupons.get(codigo) ?? { codigo, usos: 0, pagos: 0, faturamento: 0, desconto: 0 }
    x.usos++; x.desconto += n(o.discount_coupon)
    if (o.payment_status === 'paid') { x.pagos++; x.faturamento += n(o.total) }
    cupons.set(codigo, x)
  }

  const prods = new Map<string, Omit<LiveProduto, 'estoque' | 'acabando'> & { canon: string | null }>()
  const somar = (o: Linha, campo: 'vendidos' | 'aguardando' | 'carrinho') => {
    for (const i of itens(o)) {
      const c = achar(String(i.product_id ?? ''))
      const chave = c?.id ?? texto(i.name_without_variants ?? i.name)
      const x = prods.get(chave) ?? {
        id: chave, canon: c?.id ?? null, nome: c?.nome ?? texto(i.name_without_variants ?? i.name), vendidos: 0, aguardando: 0, carrinho: 0, receita: 0,
        imagem: c?.imagem ?? ((i.image as Linha | null)?.src as string | undefined) ?? null,
      }
      x[campo] += n(i.quantity)
      if (campo === 'vendidos') x.receita += n(i.price) * n(i.quantity)
      prods.set(chave, x)
    }
  }
  for (const o of pedidos) somar(o, o.payment_status === 'paid' ? 'vendidos' : 'aguardando')
  for (const c of carts.dados) somar(c, 'carrinho')
  const top = [...prods.values()].sort((a, b) => (b.vendidos + b.aguardando + b.carrinho) - (a.vendidos + a.aguardando + a.carrinho) || b.vendidos - a.vendidos).slice(0, 8)
  const produtos = await Promise.all(top.map(async ({ canon, ...p }): Promise<LiveProduto> => {
    if (!canon || emDemo()) return { ...p, estoque: null, acabando: [] }
    try { return { ...p, ...(await estoqueAgora(canon)) } } catch (e) {
      console.warn('[live] estoque indisponível:', e instanceof FalhaFonte ? e.message : e)
      return { ...p, estoque: null, acabando: [] }
    }
  }))

  const faturamento = pagos.reduce((s, o) => s + n(o.total), 0)
  return {
    em: Math.min(peds.em, carts.em),
    loja: {
      // Todo pedido passou por um carrinho: carrinhos criados = os que ficaram + os que viraram pedido.
      carrinhos: carts.dados.length + pedidos.length, pedidos: pedidos.length, vendas: pagos.length, faturamento,
      ticket: pagos.length ? faturamento / pagos.length : null, eventos: eventos.slice(0, 60),
      cupons: [...cupons.values()].sort((a, b) => b.usos - a.usos || b.faturamento - a.faturamento), produtos, carrinhosOk,
    },
  }
}

// ---------------- Tela Live ----------------
export async function painelLive(forcar: boolean, simular: boolean): Promise<RespostaLive> {
  if (simular || emDemo()) return simularLive(simular)
  const lojaOk = nuvemPronta()
  if (!metaPronta() && !lojaOk) throw new FalhaFonte('nao_configurado', 'Preencha os tokens da Meta e da Nuvemshop no .env para acompanhar a live.')

  let erroMeta: string | null = null
  let m: Awaited<ReturnType<typeof metaLive>> | null = null
  if (!metaPronta()) erroMeta = 'Meta não conectada: preencha META_ACCESS_TOKEN e META_AD_ACCOUNT_IDS.'
  else {
    try { m = await metaLive(forcar) } catch (e) {
      if (!(e instanceof FalhaFonte) || !lojaOk) throw e
      erroMeta = e.message
    }
  }

  // Sem a Meta não há como saber o horário da live: mostra a loja de hoje, avisando.
  const janelaSemMeta = !m
  const inicio = m ? m.janela.inicio : lerData(`${hojeSP()}T00:00:00-03:00`)
  const fim = m ? m.janela.fim : null
  let loja: LiveLoja | null = null
  let erroLoja: string | null = null
  const tempos = [...(m?.tempos ?? [])]
  if (!lojaOk) erroLoja = 'Nuvemshop não conectada: preencha NUVEMSHOP_ACCESS_TOKEN e NUVEMSHOP_STORE_ID.'
  else if (inicio !== null) {
    try {
      const r = await lojaLive(inicio, fim, forcar)
      loja = r.loja
      tempos.push(r.em)
    } catch (e) {
      if (!(e instanceof FalhaFonte) || !m) throw e
      erroLoja = e.message
    }
  }
  return {
    fonte: 'real', atualizadoEm: new Date(tempos.length ? Math.min(...tempos) : Date.now()).toISOString(),
    estado: m ? m.janela.estado : 'ao_vivo', inicio: inicio === null ? null : new Date(inicio).toISOString(), fim: fim === null ? null : new Date(fim).toISOString(),
    janelaSemMeta, campanhas: (m?.camps ?? []).map(c => ({ id: c.id, nome: c.nome, ligada: c.ligada })),
    meta: m?.meta ?? null, erroMeta, loja, erroLoja, simulado: false, criticoPadrao: env.estoqueCritico,
  }
}

// ---------------- Simulação (?simular=1): ver a tela ao vivo sem live no ar ----------------
const SIM_PRODUTOS = [
  ['Tênis Runner Pro Preto', [38, 39, 40, 41, 42], 289.9], ['Camiseta Básica Off-White', ['P', 'M', 'G', 'GG'], 99.9],
  ['Boné Aba Curva Azul Marinho', ['Único'], 149.9], ['Bermuda Sport Branco/Vermelho', ['P', 'M', 'G'], 199.9],
  ['Calça Jogger Preta', [38, 40, 42, 44], 229.9], ['Polo Piquet Verde', ['P', 'M', 'G'], 259.9],
] as const
const SIM_NOMES = ['Ana Souza', 'Bruno Lima', 'Carla Mendes', 'Diego Rocha', 'Eduarda Alves', 'Felipe Costa', 'Gabriela Nunes', 'Henrique Dias', 'Isabela Freitas', 'João Pereira']
const SIM_LOCAIS = ['São Paulo/SP', 'Osasco/SP', 'Campinas/SP', 'Rio de Janeiro/RJ', 'Belo Horizonte/MG', 'Curitiba/PR', 'Salvador/BA', 'Mogi das Cruzes/SP']

function simularLive(pedida: boolean): RespostaLive {
  const agora = Date.now()
  // A "live" simulada começa 40 min antes da hora cheia: a cada consulta entram os eventos que já "aconteceram".
  const inicio = agora - (agora % H) - 40 * MIN
  let semente = Math.floor(inicio / H)
  const rnd = () => { semente = (semente * 9301 + 49297) % 233280; return semente / 233280 }
  const eventos: LiveEvento[] = []
  const prods = new Map<string, LiveProduto>()
  const cupons = new Map<string, LiveCupom>()
  let carrinhos = 0, pedidos = 0, vendas = 0, faturamento = 0
  for (let t = inicio + 2 * MIN, k = 0; t < agora; t += (1 + rnd() * 3) * MIN, k++) {
    const [nome, tamanhos, preco] = SIM_PRODUTOS[Math.floor(rnd() * rnd() * SIM_PRODUTOS.length)]
    const tam = tamanhos[Math.floor(rnd() * tamanhos.length)]
    const qtd = rnd() < 0.85 ? 1 : 2
    const base = { valor: preco * qtd, cliente: nomeCurto(SIM_NOMES[Math.floor(rnd() * SIM_NOMES.length)]), local: SIM_LOCAIS[Math.floor(rnd() * SIM_LOCAIS.length)], produto: `${nome} (${tam})`, mais: qtd > 1 ? 1 : 0 }
    const p = prods.get(nome) ?? { id: nome, nome, imagem: null, vendidos: 0, aguardando: 0, carrinho: 0, receita: 0, estoque: 6 + Math.floor(rnd() * 30), acabando: [] }
    const destino = rnd()
    const [rCupom, rCodigo] = [rnd(), rnd()] // sorteados sempre: a sequência não muda quando um pagamento "acontece"
    carrinhos++
    if (destino < 0.45) { eventos.push({ id: `c${k}`, tipo: 'carrinho', em: new Date(t).toISOString(), ...base }); p.carrinho += qtd }
    else {
      pedidos++
      eventos.push({ id: `p${k}`, tipo: 'pedido', em: new Date(t).toISOString(), ...base })
      const pagoEm = t + (destino < 0.8 ? 1 : 6) * MIN
      if (destino < 0.9 && pagoEm < agora) {
        vendas++; faturamento += base.valor; p.vendidos += qtd; p.receita += base.valor; p.estoque = Math.max(0, (p.estoque ?? 0) - qtd)
        eventos.push({ id: `v${k}`, tipo: 'pago', em: new Date(pagoEm).toISOString(), ...base })
        if (rCupom < 0.4) {
          const codigo = rCodigo < 0.7 ? 'LIVE10' : 'FRETEGRATIS'
          const c = cupons.get(codigo) ?? { codigo, usos: 0, pagos: 0, faturamento: 0, desconto: 0 }
          c.usos++; c.pagos++; c.faturamento += base.valor; c.desconto += codigo === 'LIVE10' ? base.valor * 0.1 : 0
          cupons.set(codigo, c)
        }
      } else p.aguardando += qtd
    }
    if ((p.estoque ?? 99) <= 5) p.acabando = [{ nome: String(tam), estoque: Math.min(p.estoque ?? 0, 2) }]
    prods.set(nome, p)
  }
  eventos.sort((a, b) => b.em.localeCompare(a.em))
  const min = (agora - inicio) / MIN
  return {
    fonte: 'demo', atualizadoEm: new Date(agora).toISOString(), estado: 'ao_vivo', inicio: new Date(inicio).toISOString(), fim: null, janelaSemMeta: false,
    campanhas: [{ id: 'sim', nome: 'Live | Simulação', ligada: true }],
    meta: {
      impressoes: Math.round(min * 96), alcance: Math.round(min * 71), cliques: Math.round(min * 2.6), engajamento: Math.round(min * 15),
      visitasPerfil: Math.round(min * 4.2), visitasSite: Math.round(min * 1.1), investimento: min * 1.9, videoViews: Math.round(min * 12),
    },
    erroMeta: null,
    loja: {
      carrinhos, pedidos, vendas, faturamento, ticket: vendas ? faturamento / vendas : null, eventos: eventos.slice(0, 60), carrinhosOk: true,
      cupons: [...cupons.values()].sort((a, b) => b.usos - a.usos),
      produtos: [...prods.values()].sort((a, b) => (b.vendidos + b.aguardando + b.carrinho) - (a.vendidos + a.aguardando + a.carrinho)).slice(0, 8),
    },
    erroLoja: null, simulado: pedida, criticoPadrao: env.estoqueCritico,
  }
}
