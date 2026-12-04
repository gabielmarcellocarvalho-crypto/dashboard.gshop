// ============================================================
// REGRAS DE NEGÓCIO — único lugar para ajustar nomenclatura, UTM, marcas e metas de verba.
// Tudo aqui trabalha sobre texto sem acento e em minúsculas (ver `limpar`).
// ============================================================
import type { Origem, Publico } from '@/lib/types'

export const limpar = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

// "_" conta como letra no \b do regex; nomes usam RMKT_x, LAL-x, Aberto | x…
const tokens = (s: string) => ` ${limpar(s).replace(/[^a-z0-9]+/g, ' ').trim()} `
const temToken = (s: string, lista: string[]) => {
  const t = tokens(s)
  return lista.some(p => t.includes(` ${p} `))
}

// ---- Tipo de público (distribuição de verba) -------------------------------
// Lê o nome do conjunto primeiro; se não disser nada, o da campanha.
// A ordem importa: "LAL compradores" é lookalike e "Aberto (exclui visitantes)" é frio.
const PUBLICO_TERMOS: [Exclude<Publico, 'Não classificado'>, string[]][] = [
  ['Lookalike', ['lookalike', 'lal', 'lkl', 'lka', 'semelhante', 'semelhantes', 'similar']],
  ['Remarketing', ['remarketing', 'rmkt', 'rmk', 'retargeting', 'rtg', 'quente']],
  ['Frio', ['frio', 'aberto', 'broad', 'interesse', 'interesses', 'prospeccao', 'cold', 'advantage', 'adv']],
  ['Remarketing', ['visitantes', 'carrinho', 'atc', 'engajados', 'envolvidos', 'compradores', 'clientes']],
]

export function classificarPublico(conjunto: string, campanha: string): Publico {
  for (const nome of [conjunto, campanha])
    for (const [pub, termos] of PUBLICO_TERMOS) if (temToken(nome, termos)) return pub
  return 'Não classificado'
}

// Meta de distribuição de verba (% mínimo e máximo).
export const VERBA_IDEAL: Record<Exclude<Publico, 'Não classificado'>, [number, number]> = {
  Remarketing: [50, 60],
  Lookalike: [25, 30],
  Frio: [15, 20],
}

// ---- Origem do pedido, pela UTM da landing_url -----------------------------
const SRC_META = ['facebook', 'fb', 'instagram', 'ig', 'meta', 'metaads', 'meta ads', 'facebookads', 'facebook ads', 'an', 'msg', 'audience network', 'messenger', 'th', 'threads']
const SRC_INSTAGRAM = ['instagram', 'ig', 'insta', 'l instagram com', 'instagram com']
const MEIO_PAGO = ['paid', 'cpc', 'cpm', 'ppc', 'ads', 'ad', 'anuncio', 'anuncios', 'pago', 'paidsocial', 'paid social', 'social paid', 'trafego pago', 'midia paga']
const MEIO_ORGANICO = ['organic', 'organico', 'bio', 'link in bio', 'linkinbio', 'linktree', 'social', 'post', 'direct', 'dm', 'perfil', 'profile']

export interface OrigemPedido {
  origem: Origem
  pagaOutra: boolean   // mídia paga que não é Meta (ex.: Google Ads) — não entra em orgânico
  fbclidSemUtm: boolean // clique vindo do Meta sem UTM: pode ser anúncio sem UTM
}

export function classificarOrigem(landingUrl: string | null | undefined, canal?: string): OrigemPedido {
  const r = (origem: Origem, extra: Partial<OrigemPedido> = {}): OrigemPedido =>
    ({ origem, pagaOutra: false, fbclidSemUtm: false, ...extra })

  // Pedido que não nasceu na loja virtual (PDV, Mercado Livre, rascunho, API).
  if (canal && canal !== 'store' && canal !== 'mobile') return r('Outros')
  if (!landingUrl) return r('Orgânico/direto')

  let q: URLSearchParams
  try { q = new URL(landingUrl, 'https://loja.local').searchParams } catch { return r('Orgânico/direto') }
  const src = limpar(q.get('utm_source') ?? '').trim()
  const med = limpar(q.get('utm_medium') ?? '').trim()
  const camp = q.get('utm_campaign') ?? q.get('utm_id') ?? ''

  if (src) {
    if (temToken(src, SRC_META) || src.startsWith('facebook') || src.startsWith('instagram')) {
      if (temToken(med, MEIO_ORGANICO) && !temToken(med, MEIO_PAGO)) {
        return r(temToken(src, SRC_INSTAGRAM) || src.startsWith('instagram') ? 'Instagram orgânico' : 'Outros')
      }
      if (temToken(med, MEIO_PAGO) || med.startsWith('instagram') || med.startsWith('facebook') || camp) return r('Meta pago')
      return r(temToken(src, SRC_INSTAGRAM) ? 'Instagram orgânico' : 'Outros')
    }
    const paga = temToken(med, ['cpc', 'ppc', 'cpm', 'paid', 'ads', 'pmax', 'display', 'shopping', 'pago']) || q.has('gclid')
    return r('Outros', { pagaOutra: paga })
  }
  if (q.has('gclid') || q.has('gbraid') || q.has('wbraid') || q.has('ttclid')) return r('Outros', { pagaOutra: true })
  // fbclid aparece em clique orgânico e em anúncio. Sem UTM não dá para afirmar que é pago.
  if (q.has('fbclid')) return r('Instagram orgânico', { fbclidSemUtm: true })
  if (q.has('srsltid')) return r('Outros')
  return r('Orgânico/direto')
}

// ---- Marcas ----------------------------------------------------------------
// Usa o campo "marca" do produto; se vazio, procura no nome.
const MARCAS: [string, string[]][] = [
  ['Jordan', ['jordan']],
  ['Nike', ['nike']],
  ['Puma', ['puma']],
  ['Lacoste', ['lacoste']],
  ['Tommy', ['tommy', 'tommy hilfiger', 'tommy jeans', 'hilfiger']],
  ['Adidas', ['adidas']],
  ['Brooksfield', ['brooksfield', 'brooks field', 'brooks']],
  ['Armani', ['armani', 'ax', 'emporio armani', 'armani exchange']],
]
export const MARCA_OUTRAS = 'Outras'

export function classificarMarca(marca: string | null | undefined, nome: string): string {
  for (const txt of [marca ?? '', nome])
    for (const [m, termos] of MARCAS) if (temToken(txt, termos)) return m
  return MARCA_OUTRAS
}

// Produtos gêmeos da LP de Black Friday (mesmo estoque físico, handle com "-lp").
export const SUFIXO_GEMEO = '-lp'

// ---- Live ------------------------------------------------------------------
// Campanha de live = nome com um destes termos (ex.: "Gshop | Live | Black").
// A aba Live acompanha só essas campanhas; renomeie a campanha para entrar ou sair.
const LIVE_TERMOS = ['live', 'lives', 'ao vivo', 'aovivo']
export const ehCampanhaLive = (nome: string) => temToken(nome, LIVE_TERMOS)
