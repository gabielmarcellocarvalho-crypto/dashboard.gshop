export type Publico = 'Remarketing' | 'Lookalike' | 'Frio' | 'Não classificado'
export type Origem = 'Meta pago' | 'Orgânico/direto' | 'Instagram orgânico' | 'Outros'
export type Fonte = 'real' | 'demo'

export interface Envelope { fonte: Fonte; atualizadoEm: string }
export interface ErroApi { erro: string; codigo: 'nao_configurado' | 'token' | 'permissao' | 'limite' | 'api' }

export interface MetaBase {
  investimento: number; impressoes: number; alcance: number; cliques: number; lpv: number
  carrinho: number; checkout: number; compras: number; valor: number
}
export interface MetaKpis extends MetaBase {
  roas: number | null; cpa: number | null; custoCarrinho: number | null; ctr: number | null
  cpc: number | null; cpm: number | null; frequencia: number | null; conexao: number | null
}
export interface CampanhaLinha extends MetaKpis { id: string; nome: string; conta: string }
export interface DiaMeta { dia: string; investimento: number; valor: number; compras: number; carrinho: number }
export interface DiaLoja { dia: string; faturamento: number; pedidos: number; itens: number; organico: number; pago: number; ticket: number | null }
export interface DiaTotal { dia: string; faturamento: number; pedidos: number }
export interface VerbaFatia { publico: Publico; valor: number; pct: number; ideal: [number, number] | null }

export interface RespostaMeta extends Envelope {
  periodo: { de: string; ate: string; deAnt: string; ateAnt: string }
  atual: MetaKpis; anterior: MetaKpis
  diario: DiaMeta[]; diarioAnt: DiaMeta[]; verba: VerbaFatia[]; campanhas: CampanhaLinha[]
  opcoes: { contas: { id: string; nome: string }[]; campanhas: { id: string; nome: string; conta: string }[] }
  avisos: string[]; roasMeta: number; alcanceSomado: boolean
}
export type AlertaTipo = 'frequencia' | 'roas' | 'sem_compra' | 'orcamento'
export interface CampanhaHoje extends CampanhaLinha {
  orcamento: number | null; orcamentoTipo: 'diario' | 'vitalicio' | 'indefinido'
  consumo: number | null; alertas: { tipo: AlertaTipo; texto: string; grave: boolean }[]
}
export interface RespostaHoje extends Envelope { campanhas: CampanhaHoje[]; roasMeta: number; dia: string }
export interface Criativo {
  id: string; nome: string; campanha: string; thumb: string | null; link: string | null; video: boolean
  investimento: number; compras: number; valor: number; cpa: number | null; roas: number | null
  impressoes: number; hook: number | null; hold: number | null
}
export interface RespostaCriativos extends Envelope { criativos: Criativo[]; roasMeta: number }

export interface LojaKpis {
  faturamento: number; pedidos: number; itens: number; ticket: number | null; itensPorPedido: number | null
  organico: number; organicoPct: number | null; pago: number; pagoPct: number | null; outraPaga: number
}
export interface OrigemFatia { origem: Origem; valor: number; pedidos: number; pct: number }
export interface ProdutoLinha { id: string; nome: string; marca: string; receita: number; unidades: number; imagem: string | null }
export interface MarcaLinha { marca: string; receita: number; unidades: number; pct: number }
export interface RespostaLoja extends Envelope {
  periodo: { de: string; ate: string; deAnt: string; ateAnt: string }
  atual: LojaKpis; anterior: LojaKpis
  diario: DiaLoja[]; diarioAnt: DiaLoja[]
  origens: OrigemFatia[]; produtos: ProdutoLinha[]; marcas: MarcaLinha[]; opcoesMarca: string[]
  rastreio: { disponivel: boolean; fbclidSemUtm: number; fbclidSemUtmValor: number; semLanding: number }
}
export interface Cruzamento {
  investimento: number; valorMeta: number; faturamento: number; pedidos: number
  roasMeta: number | null; roasReal: number | null; cac: number | null; fatiaMeta: number | null
}
export interface RespostaCruzamento extends Envelope {
  atual: Cruzamento; anterior: Cruzamento; diarioLoja: DiaTotal[]; diarioMeta: DiaMeta[]
}
export interface EstoqueProduto {
  id: string; nome: string; marca: string; imagem: string | null; estoque: number
  variantes: number; zeradas: number; vendidos30: number; mediaDia: number; cobertura: number | null
}
export interface AnuncioRisco extends EstoqueProduto { gasto7d: number; anuncios: string[] }
export interface RespostaEstoque extends Envelope {
  unidades: number; skus: number; skusIlimitados: number; gemeosIgnorados: number
  coberturaGeral: number | null; produtos: EstoqueProduto[]; marcas: { marca: string; unidades: number; skus: number }[]
  risco: AnuncioRisco[]; riscoStatus: 'ok' | 'sem_meta' | 'erro'; riscoErro?: string
  utm: { total: number; problemas: { nome: string; campanha: string; motivo: string; gasto7d: number }[] } | null
  criticoPadrao: number; coberturaAlerta: number
}
export interface RespostaLojaDiaria extends Envelope { diarioLoja: DiaTotal[]; diarioLojaAnt: DiaTotal[] }

// ---------------- Live ----------------
export type EstadoLive = 'ao_vivo' | 'encerrada' | 'sem_live'
export type TipoEvento = 'carrinho' | 'pedido' | 'pago'
export interface LiveEvento { id: string; tipo: TipoEvento; em: string; valor: number; cliente: string; local: string; produto: string; mais: number }
export interface LiveProduto {
  id: string; nome: string; imagem: string | null; vendidos: number; aguardando: number; carrinho: number; receita: number
  estoque: number | null; acabando: { nome: string; estoque: number }[]
}
export interface LiveCupom { codigo: string; usos: number; pagos: number; faturamento: number; desconto: number }
export interface LiveMeta {
  impressoes: number; alcance: number; cliques: number; engajamento: number; visitasPerfil: number
  visitasSite: number; investimento: number; videoViews: number
}
export interface LiveLoja {
  carrinhos: number; pedidos: number; vendas: number; faturamento: number; ticket: number | null
  eventos: LiveEvento[]; cupons: LiveCupom[]; produtos: LiveProduto[]; carrinhosOk: boolean
}
export interface RespostaLive extends Envelope {
  estado: EstadoLive; inicio: string | null; fim: string | null; janelaSemMeta: boolean
  campanhas: { id: string; nome: string; ligada: boolean }[]
  meta: LiveMeta | null; erroMeta: string | null
  loja: LiveLoja | null; erroLoja: string | null
  simulado: boolean; criticoPadrao: number
}

// ---------------- GA4 ----------------
export interface SegGA { nome: string; sessoes: number; compras: number; receita: number; conv: number | null }
export interface EstadoGA extends SegGA { uf: string }
export interface PaginaGA { caminho: string; sessoes: number; engajamento: number | null; rejeicao: number | null; duracao: number | null; compras: number }
export interface VistaGA { caminho: string; views: number; usuarios: number; tempo: number | null }
export interface ItemGA { nome: string; vistos: number; carrinho: number; comprados: number; receita: number }
export interface KpisGA {
  sessoes: number; usuarios: number; novos: number; compras: number; receita: number
  conv: number | null; engajamento: number | null; duracao: number | null
}
export interface EventoGA { evento: string; atual: number; anterior: number }
export interface DiaGA { dia: string; sessoes: number; compras: number; receita: number }
export interface RespostaGA4 extends Envelope {
  periodo: { de: string; ate: string; deAnt: string; ateAnt: string }
  atual: KpisGA; anterior: KpisGA; diario: DiaGA[]
  estados: EstadoGA[]; cidades: EstadoGA[]
  dispositivos: SegGA[]; sistemas: SegGA[]; navegadores: SegGA[]; resolucoes: SegGA[]
  canais: SegGA[]; origens: SegGA[]; campanhas: SegGA[]; conteudos: SegGA[]
  entradas: PaginaGA[]; paginas: VistaGA[]
  itens: ItemGA[]; marcas: ItemGA[]; categorias: ItemGA[]
  horas: { dia: number; hora: number; sessoes: number; compras: number }[]
  novos: SegGA[]; idades: SegGA[]; generos: SegGA[]
  buscas: { termo: string; buscas: number }[]; cupons: { cupom: string; compras: number; receita: number }[]
  eventos: EventoGA[]
  loja: { pedidos: number; receita: number; diario: { dia: string; pedidos: number; receita: number }[] } | null
  erroLoja: string | null
  falhas: Record<string, string> // relatório que a API recusou -> motivo
  simulado: boolean
}
export interface RespostaGA4Agora extends Envelope { ativos: number; cidades: { nome: string; ativos: number }[]; dispositivos: { nome: string; ativos: number }[] }
