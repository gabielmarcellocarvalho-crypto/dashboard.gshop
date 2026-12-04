import 'server-only'
import { emDemo, env, metaPronta, nuvemPronta } from './env'
import { comCache } from './cache'
import { diaSP, diasEntre, hojeSP, listaDias, periodoAnterior, somarDias } from './datas'
import { FalhaFonte } from './erros'
import { demoPedidos, demoProdutos } from './demo'
import { SUFIXO_GEMEO, classificarMarca, classificarOrigem, limpar, type OrigemPedido } from '@/config/regras'
import { anunciosAtivos, exigirMeta, gastoCatalogo7d, diarioMeta, totalMeta } from './meta'
import type { Cruzamento, DiaLoja, EstoqueProduto, LojaKpis, Origem, RespostaCruzamento, RespostaEstoque, RespostaLoja } from './types'

export function exigirLoja() {
  if (emDemo() || nuvemPronta()) return
  throw new FalhaFonte('nao_configurado', 'Preencha NUVEMSHOP_ACCESS_TOKEN e NUVEMSHOP_STORE_ID no .env para conectar a loja.')
}
const fonte = () => (emDemo() ? 'demo' as const : 'real' as const)

// ---------------- HTTP ----------------
const dormir = (ms: number) => new Promise(r => setTimeout(r, ms))
type Bruto = Record<string, unknown>

export async function nuvemGet(caminho: string, params: Record<string, string>): Promise<{ dados: Bruto[]; total: number }> {
  for (let t = 0; ; t++) {
    let res: Response
    try {
      res = await fetch(`https://api.nuvemshop.com.br/${env.nuvemVersao}/${env.nuvemLoja}/${caminho}?${new URLSearchParams(params)}`, {
        cache: 'no-store', signal: AbortSignal.timeout(40_000),
        // v1 usa "Authentication"; as versões novas, "Authorization".
        headers: { Authentication: `bearer ${env.nuvemToken}`, Authorization: `Bearer ${env.nuvemToken}`, 'User-Agent': env.nuvemAgent },
      })
    } catch {
      if (t < 1) continue
      throw new FalhaFonte('api', 'Sem resposta da Nuvemshop (tempo esgotado ou falha de rede).')
    }
    if (res.ok) return { dados: await res.json() as Bruto[], total: Number(res.headers.get('x-total-count') ?? -1) }
    if (res.status === 404) {
      // 404 com "Last page is N" = não há registros nessa página (ou nenhum no período).
      if (Number(params.page) > 1 || /last page/i.test(await res.text())) return { dados: [], total: 0 }
      throw new FalhaFonte('api', 'A Nuvemshop não encontrou a loja. Confira NUVEMSHOP_STORE_ID.')
    }
    if ((res.status === 429 || res.status >= 500) && t < 4) {
      await dormir(Math.min(Number(res.headers.get('x-rate-limit-reset')) || 800 * (t + 1), 5000))
      continue
    }
    if (res.status === 401 || res.status === 403) throw new FalhaFonte('token', 'A Nuvemshop recusou o token. Confira NUVEMSHOP_ACCESS_TOKEN e os escopos read_orders e read_products.')
    if (res.status === 429) throw new FalhaFonte('limite', 'Limite de requisições da Nuvemshop atingido. Espere um minuto e atualize.')
    throw new FalhaFonte('api', `Nuvemshop respondeu ${res.status} em ${caminho}.`)
  }
}

export async function nuvemTudo(caminho: string, params: Record<string, string>) {
  const pagina = (p: number) => nuvemGet(caminho, { ...params, per_page: '200', page: String(p) })
  const primeira = await pagina(1)
  const out = [...primeira.dados]
  if (primeira.dados.length < 200) return out
  if (primeira.total > 10_000) throw new FalhaFonte('api', 'Mais de 10.000 registros no período. Escolha um intervalo menor.')
  if (primeira.total > 0) {
    const ultima = Math.ceil(primeira.total / 200)
    for (let p = 2; p <= ultima; p += 3) {
      const lote = await Promise.all([p, p + 1, p + 2].filter(x => x <= ultima).map(pagina))
      lote.forEach(l => out.push(...l.dados))
    }
    return out
  }
  for (let p = 2; p <= 50; p++) { // sem x-total-count: segue até a página vir incompleta
    const r = await pagina(p)
    out.push(...r.dados)
    if (r.dados.length < 200) break
  }
  return out
}

// ---------------- Modelos ----------------
interface Item { produto: string; nome: string; qtd: number; valor: number; imagem: string | null }
interface Pedido { id: string; dia: string; total: number; itens: Item[]; origem: OrigemPedido; temLanding: boolean; doSite: boolean }
interface Produto {
  id: string; nome: string; handle: string; marca: string; publicado: boolean; imagem: string | null
  variantes: { id: string; sku: string; estoque: number | null }[]; gemeoDe: string | null
}
const num = (v: unknown) => Number(v ?? 0) || 0
export const texto = (v: unknown): string => {
  if (typeof v === 'string') return v
  if (!v || typeof v !== 'object') return ''
  const o = v as Record<string, string>
  return String(o.pt ?? Object.values(o)[0] ?? '')
}

async function pedidosPagos(de: string, ate: string, forcar: boolean) {
  return comCache(`nuvem:pedidos:${de}:${ate}`, async () => {
    const brutos = emDemo() ? demoPedidos(de, ate) : await nuvemTudo('orders', {
      payment_status: 'paid', status: 'any',
      // Dia no fuso de São Paulo, o mesmo usado nos dias da Meta.
      created_at_min: `${de}T00:00:00-03:00`, created_at_max: `${ate}T23:59:59-03:00`,
      fields: 'id,status,payment_status,created_at,total,landing_url,storefront,products',
    })
    const vistos = new Set<string>()
    const out: Pedido[] = []
    for (const o of brutos) {
      const id = String(o.id)
      if (vistos.has(id) || o.status === 'cancelled' || o.payment_status !== 'paid') continue
      vistos.add(id)
      const dia = diaSP(String(o.created_at))
      if (dia < de || dia > ate) continue
      const canal = texto(o.storefront) || 'store'
      const landing = (o.landing_url as string | null | undefined) || null
      out.push({
        id, dia, total: num(o.total), origem: classificarOrigem(landing, canal), temLanding: Boolean(landing),
        doSite: canal === 'store' || canal === 'mobile',
        itens: ((o.products as Bruto[] | undefined) ?? []).map(p => ({
          produto: String(p.product_id ?? ''), nome: texto(p.name).replace(/\s*\([^)]*\)\s*$/, ''), qtd: num(p.quantity),
          valor: num(p.price) * num(p.quantity), imagem: ((p.image as Bruto | null)?.src as string | undefined) ?? null,
        })),
      })
    }
    return out
  }, forcar)
}

export async function catalogo(forcar: boolean) {
  return comCache('nuvem:produtos', async () => {
    const brutos = emDemo() ? demoProdutos() as unknown as Bruto[]
      : await nuvemTudo('products', { fields: 'id,name,handle,brand,published,images,variants' })
    const lista = brutos.map((p): Produto => ({
      id: String(p.id), nome: texto(p.name), handle: texto(p.handle).toLowerCase(),
      marca: classificarMarca(p.brand as string | null, texto(p.name)), publicado: p.published !== false, gemeoDe: null,
      imagem: ((p.images as Bruto[] | undefined)?.[0]?.src as string | undefined) ?? null,
      variantes: ((p.variants as Bruto[] | undefined) ?? []).map(v => ({
        id: String(v.id), sku: String(v.sku ?? ''),
        // stock nulo (ou sem controle) = estoque ilimitado, não é zero.
        estoque: v.stock_management === false || v.stock === null || v.stock === undefined || v.stock === '' ? null : Math.max(0, num(v.stock)),
      })),
    }))
    const porHandle = new Map(lista.map(p => [p.handle, p]))
    for (const p of lista) {
      if (p.handle.endsWith(SUFIXO_GEMEO)) p.gemeoDe = porHandle.get(p.handle.slice(0, -SUFIXO_GEMEO.length))?.id ?? null
    }
    return lista
  }, forcar)
}

// Produto canônico: venda do gêmeo "-lp" conta no original.
export function indexar(lista: Produto[]) {
  const porId = new Map(lista.map(p => [p.id, p]))
  return (id: string) => {
    const p = porId.get(id)
    return p?.gemeoDe ? porId.get(p.gemeoDe) ?? p : p
  }
}

// Rateia o total do pedido (com desconto e frete) entre os itens, para marca e produto
// somarem exatamente o faturamento.
function rateio(p: Pedido) {
  const soma = p.itens.reduce((s, i) => s + i.valor, 0)
  const qtd = p.itens.reduce((s, i) => s + i.qtd, 0)
  return p.itens.map(i => ({ ...i, receita: soma > 0 ? p.total * (i.valor / soma) : qtd > 0 ? p.total * (i.qtd / qtd) : 0 }))
}
const div = (a: number, b: number) => (b > 0 ? a / b : null)
const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null)

interface Vista { p: Pedido; itens: ReturnType<typeof rateio>; valor: number }
function kpis(vs: Vista[]): LojaKpis {
  const soma = (f: (v: Vista) => boolean) => vs.filter(f).reduce((s, v) => s + v.valor, 0)
  const faturamento = soma(() => true)
  const itens = vs.reduce((s, v) => s + v.itens.reduce((a, i) => a + i.qtd, 0), 0)
  const pago = soma(v => v.p.origem.origem === 'Meta pago')
  const outraPaga = soma(v => v.p.origem.pagaOutra)
  const organico = faturamento - pago - outraPaga
  return {
    faturamento, pedidos: vs.length, itens, ticket: div(faturamento, vs.length), itensPorPedido: div(itens, vs.length),
    organico, organicoPct: pct(organico, faturamento), pago, pagoPct: pct(pago, faturamento), outraPaga,
  }
}

function porDiaVista(vs: Vista[], de: string, ate: string): DiaLoja[] {
  const m = new Map<string, Vista[]>(listaDias(de, ate).map(d => [d, []]))
  for (const v of vs) m.get(v.p.dia)?.push(v)
  return [...m].map(([dia, l]) => {
    const k = kpis(l)
    return { dia, faturamento: k.faturamento, pedidos: k.pedidos, itens: k.itens, organico: k.organico, pago: k.pago, ticket: k.ticket }
  })
}

// ---------------- Tela 2 ----------------
export async function painelLoja(de: string, ate: string, marca: string | undefined, forcar: boolean): Promise<RespostaLoja> {
  exigirLoja()
  const { deAnt, ateAnt } = periodoAnterior(de, ate)
  const [at, ant, cat] = await Promise.all([pedidosPagos(de, ate, forcar), pedidosPagos(deAnt, ateAnt, forcar), catalogo(forcar)])
  const achar = indexar(cat.dados)
  const marcaDe = (i: Item) => achar(i.produto)?.marca ?? classificarMarca(null, i.nome)
  const ver = (ps: Pedido[]): Vista[] => ps.map(p => {
    const itens = rateio(p).filter(i => !marca || marcaDe(i) === marca)
    return { p, itens, valor: marca ? itens.reduce((s, i) => s + i.receita, 0) : p.total }
  }).filter(v => !marca || v.itens.length)
  const vs = ver(at.dados)
  const vsAnt = ver(ant.dados)
  const atual = kpis(vs)

  const origens = new Map<Origem, { v: number; n: number }>()
  const prods = new Map<string, { nome: string; marca: string; receita: number; unidades: number; imagem: string | null }>()
  const marcas = new Map<string, { receita: number; unidades: number }>()
  for (const v of vs) {
    const o = origens.get(v.p.origem.origem) ?? { v: 0, n: 0 }
    o.v += v.valor; o.n++
    origens.set(v.p.origem.origem, o)
    for (const i of v.itens) {
      const c = achar(i.produto)
      const m = marcaDe(i)
      const chave = c?.id ?? i.nome
      const x = prods.get(chave) ?? { nome: c?.nome ?? i.nome, marca: m, receita: 0, unidades: 0, imagem: c?.imagem ?? i.imagem }
      x.receita += i.receita; x.unidades += i.qtd
      prods.set(chave, x)
      const y = marcas.get(m) ?? { receita: 0, unidades: 0 }
      y.receita += i.receita; y.unidades += i.qtd
      marcas.set(m, y)
    }
  }
  const doSite = at.dados.filter(p => p.doSite)
  const fb = vs.filter(v => v.p.origem.fbclidSemUtm)
  return {
    fonte: fonte(), atualizadoEm: new Date(Math.min(at.em, ant.em, cat.em)).toISOString(),
    periodo: { de, ate, deAnt, ateAnt }, atual, anterior: kpis(vsAnt),
    diario: porDiaVista(vs, de, ate), diarioAnt: porDiaVista(vsAnt, deAnt, ateAnt),
    origens: (['Meta pago', 'Orgânico/direto', 'Instagram orgânico', 'Outros'] as Origem[]).map(origem => {
      const x = origens.get(origem) ?? { v: 0, n: 0 }
      return { origem, valor: x.v, pedidos: x.n, pct: pct(x.v, atual.faturamento) ?? 0 }
    }),
    produtos: [...prods].map(([id, x]) => ({ id, ...x })).sort((a, b) => b.receita - a.receita),
    marcas: [...marcas].map(([m, x]) => ({ marca: m, ...x, pct: pct(x.receita, atual.faturamento) ?? 0 })).sort((a, b) => b.receita - a.receita),
    opcoesMarca: [...new Set(cat.dados.map(p => p.marca))].sort((a, b) => (a === 'Outras' ? 1 : b === 'Outras' ? -1 : a.localeCompare(b))),
    rastreio: {
      // Se nenhum pedido do site trouxe landing_url, o campo não veio da API: não dá para separar origem.
      disponivel: !doSite.length || doSite.some(p => p.temLanding),
      fbclidSemUtm: fb.length, fbclidSemUtmValor: fb.reduce((s, v) => s + v.valor, 0), semLanding: doSite.filter(p => !p.temLanding).length,
    },
  }
}

// ---------------- Cruzamento ----------------
const porDia = (ps: Pedido[], de: string, ate: string) => {
  const m = new Map(listaDias(de, ate).map(d => [d, { faturamento: 0, pedidos: 0 }]))
  for (const p of ps) {
    const d = m.get(p.dia)
    if (d) { d.faturamento += p.total; d.pedidos++ }
  }
  return [...m].map(([dia, v]) => ({ dia, ...v }))
}

export async function lojaDiaria(de: string, ate: string, forcar: boolean) {
  exigirLoja()
  const { deAnt, ateAnt } = periodoAnterior(de, ate)
  const [r, rAnt] = await Promise.all([pedidosPagos(de, ate, forcar), pedidosPagos(deAnt, ateAnt, forcar)])
  return { fonte: fonte(), atualizadoEm: new Date(Math.min(r.em, rAnt.em)).toISOString(), diarioLoja: porDia(r.dados, de, ate), diarioLojaAnt: porDia(rAnt.dados, deAnt, ateAnt) }
}

export async function cruzamento(de: string, ate: string, forcar: boolean): Promise<RespostaCruzamento> {
  exigirLoja()
  exigirMeta()
  const { deAnt, ateAnt } = periodoAnterior(de, ate)
  const [m, mAnt, l, lAnt, dm] = await Promise.all([
    totalMeta(de, ate, forcar), totalMeta(deAnt, ateAnt, forcar), pedidosPagos(de, ate, forcar), pedidosPagos(deAnt, ateAnt, forcar), diarioMeta(de, ate, forcar),
  ])
  const montar = (b: typeof m.base, ps: Pedido[]): Cruzamento => {
    const faturamento = ps.reduce((s, p) => s + p.total, 0)
    return {
      investimento: b.investimento, valorMeta: b.valor, faturamento, pedidos: ps.length, fatiaMeta: pct(b.valor, faturamento),
      roasMeta: div(b.valor, b.investimento), roasReal: div(faturamento, b.investimento), cac: div(b.investimento, ps.length),
    }
  }
  return {
    fonte: fonte(), atualizadoEm: new Date(Math.min(m.em, mAnt.em, l.em, lAnt.em)).toISOString(),
    atual: montar(m.base, l.dados), anterior: montar(mAnt.base, lAnt.dados), diarioLoja: porDia(l.dados, de, ate), diarioMeta: dm,
  }
}

// ---------------- Estoque ----------------
const JANELA = 30

export async function painelEstoque(forcar: boolean): Promise<RespostaEstoque> {
  exigirLoja()
  const ate = somarDias(hojeSP(), -1)
  const de = somarDias(ate, -(JANELA - 1))
  const [cat, ped] = await Promise.all([catalogo(forcar), pedidosPagos(de, ate, forcar)])
  const achar = indexar(cat.dados)
  const vendidos = new Map<string, number>()
  for (const p of ped.dados) for (const i of p.itens) {
    const id = achar(i.produto)?.id
    if (id) vendidos.set(id, (vendidos.get(id) ?? 0) + i.qtd)
  }

  const ativos = cat.dados.filter(p => p.publicado && !p.gemeoDe)
  const dias = diasEntre(de, ate)
  let skusIlimitados = 0
  const marcas = new Map<string, { unidades: number; skus: number }>()
  const produtos: EstoqueProduto[] = []
  for (const p of ativos) {
    const ctrl = p.variantes.filter(v => v.estoque !== null)
    skusIlimitados += p.variantes.length - ctrl.length
    const estoque = ctrl.reduce((s, v) => s + (v.estoque ?? 0), 0)
    const m = marcas.get(p.marca) ?? { unidades: 0, skus: 0 }
    m.unidades += estoque; m.skus += p.variantes.length
    marcas.set(p.marca, m)
    if (ctrl.length < p.variantes.length || !ctrl.length) continue // variação sem controle: não zera nem tem cobertura
    const v30 = vendidos.get(p.id) ?? 0
    produtos.push({
      id: p.id, nome: p.nome, marca: p.marca, imagem: p.imagem, estoque, variantes: ctrl.length, zeradas: ctrl.filter(v => v.estoque === 0).length,
      vendidos30: v30, mediaDia: v30 / dias, cobertura: v30 ? estoque / (v30 / dias) : null,
    })
  }
  const media = produtos.reduce((s, p) => s + p.mediaDia, 0)
  const comControle = produtos.reduce((s, p) => s + p.estoque, 0)

  // Cruza com a Meta: gasto nos últimos 7 dias em anúncio ativo de produto que está acabando.
  let risco: RespostaEstoque['risco'] = []
  let riscoStatus: RespostaEstoque['riscoStatus'] = 'ok'
  let riscoErro: string | undefined
  let utm: RespostaEstoque['utm'] = null
  if (!emDemo() && !metaPronta()) riscoStatus = 'sem_meta'
  else {
    try {
      const [ads, dpa] = await Promise.all([
        anunciosAtivos(forcar),
        gastoCatalogo7d(forcar).catch(e => { console.warn('[meta] gasto por produto indisponível:', e instanceof FalhaFonte ? e.message : 'falha de rede'); return [] }),
      ])
      utm = {
        total: ads.length,
        problemas: ads.filter(a => a.utmMotivo).map(a => ({ nome: a.nome, campanha: a.campanha, motivo: a.utmMotivo!, gasto7d: a.gasto7d })).sort((a, b) => b.gasto7d - a.gasto7d),
      }
      const anunciado = new Map<string, { gasto: number; nomes: Set<string> }>()
      const add = (id: string | undefined, gasto: number, nome: string) => {
        if (!id) return
        const x = anunciado.get(id) ?? { gasto: 0, nomes: new Set<string>() }
        x.gasto += gasto; x.nomes.add(nome)
        anunciado.set(id, x)
      }
      const porHandle = new Map(cat.dados.map(p => [p.handle, p]))
      const porNome = new Map(cat.dados.map(p => [limpar(p.nome), p]))
      const porCodigo = new Map<string, Produto>()
      for (const p of cat.dados) {
        porCodigo.set(p.id, p)
        for (const v of p.variantes) { porCodigo.set(v.id, p); if (v.sku) porCodigo.set(v.sku, p) }
      }
      for (const a of ads) {
        const alvos = a.handles.map(h => porHandle.get(h)).filter((p): p is Produto => Boolean(p))
        for (const p of alvos) add(achar(p.id)?.id, a.gasto7d / alvos.length, a.nome) // carrossel divide o gasto
      }
      for (const d of dpa) {
        const p = porCodigo.get(d.id) ?? porNome.get(limpar(d.nome))
        if (p) add(achar(p.id)?.id, d.gasto, 'Anúncio de catálogo')
      }
      risco = produtos
        .filter(p => anunciado.has(p.id) && (p.estoque === 0 || (p.cobertura !== null && p.cobertura < env.coberturaAlerta)))
        .map(p => ({ ...p, gasto7d: anunciado.get(p.id)!.gasto, anuncios: [...anunciado.get(p.id)!.nomes] }))
        .sort((a, b) => b.gasto7d - a.gasto7d)
    } catch (e) {
      riscoStatus = 'erro'
      riscoErro = e instanceof FalhaFonte ? e.message : 'Falha ao consultar a Meta.'
    }
  }
  return {
    fonte: fonte(), atualizadoEm: new Date(Math.min(cat.em, ped.em)).toISOString(),
    unidades: [...marcas.values()].reduce((s, m) => s + m.unidades, 0), skus: ativos.reduce((s, p) => s + p.variantes.length, 0),
    skusIlimitados, gemeosIgnorados: cat.dados.filter(p => p.gemeoDe).length, coberturaGeral: media ? comControle / media : null, produtos,
    marcas: [...marcas].map(([marca, m]) => ({ marca, ...m })).sort((a, b) => b.unidades - a.unidades),
    risco, riscoStatus, riscoErro, utm, criticoPadrao: env.estoqueCritico, coberturaAlerta: env.coberturaAlerta,
  }
}
