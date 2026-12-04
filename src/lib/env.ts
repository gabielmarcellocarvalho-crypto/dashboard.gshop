import 'server-only'

const num = (v: string | undefined, padrao: number) => {
  const n = Number(String(v ?? '').replace(',', '.'))
  return v && Number.isFinite(n) && n > 0 ? n : padrao
}
const txt = (v: string | undefined) => (v ?? '').trim()

export const env = {
  get metaToken() { return txt(process.env.META_ACCESS_TOKEN) },
  get metaContas() {
    // Aceita 123, act_123 ou act=123: só os números importam.
    return [...new Set(txt(process.env.META_AD_ACCOUNT_IDS).match(/\d{5,}/g) ?? [])].map(id => `act_${id}`)
  },
  get metaVersao() { return txt(process.env.META_API_VERSION) || 'v26.0' },
  get nuvemToken() { return txt(process.env.NUVEMSHOP_ACCESS_TOKEN) },
  get nuvemLoja() { return txt(process.env.NUVEMSHOP_STORE_ID) },
  get nuvemVersao() { return txt(process.env.NUVEMSHOP_API_VERSION) || 'v1' },
  get nuvemAgent() { return txt(process.env.NUVEMSHOP_USER_AGENT) || 'Dashboard G Shop (https://www.gshopcompany.com.br)' },
  get gaPropriedade() { return (txt(process.env.GA4_PROPERTY_ID).match(/\d{6,}/) ?? [''])[0] },
  get gaEmail() { return txt(process.env.GA4_CLIENT_EMAIL) },
  // A chave chega com "\n" literal quando colada numa linha só.
  get gaChave() { return txt(process.env.GA4_PRIVATE_KEY).replace(/^"|"$/g, '').replace(/\\n/g, '\n') },
  get senha() { return txt(process.env.DASHBOARD_PASSWORD) },
  get segredo() { return txt(process.env.AUTH_SECRET) },
  get roasMeta() { return num(process.env.ROAS_META, 4) },
  get frequenciaAlta() { return num(process.env.FREQUENCIA_ALTA, 2.5) },
  get gastoSemCompra() { return num(process.env.GASTO_SEM_COMPRA, 50) },
  get orcamentoAlerta() { return num(process.env.ORCAMENTO_ALERTA_PCT, 90) },
  get estoqueCritico() { return num(process.env.ESTOQUE_CRITICO, 5) },
  get coberturaAlerta() { return num(process.env.COBERTURA_ALERTA_DIAS, 7) },
  get cacheMs() { return Math.min(15, Math.max(1, num(process.env.CACHE_TTL_MINUTES, 10))) * 60_000 },
}

export const metaPronta = () => Boolean(env.metaToken && env.metaContas.length)
export const gaPronto = () => Boolean(env.gaPropriedade && env.gaEmail && env.gaChave.includes('PRIVATE KEY'))
export const nuvemPronta = () => Boolean(env.nuvemToken && env.nuvemLoja)
// Dado fictício nunca se mistura com real: basta um token preenchido para desligar a demo.
export const emDemo = () => txt(process.env.DEMO_MODE) === 'true' && !env.metaToken && !env.nuvemToken
