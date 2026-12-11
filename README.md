# Dashboard G Shop

Quatro telas (Meta Ads, Nuvemshop, Google Analytics e Live), integração só por token. Next.js 16 + Chart.js + react-day-picker, estrutura do Dash Positive.

## Rodar
1. Preencha o `.env` (modelo em `.env.example`).
2. `npm install`
3. `npm run check` confere tokens, permissões, fuso e `landing_url` sem mostrar os valores.
4. `npm run dev` e abra http://localhost:3000

Na Vercel: cadastre as mesmas variáveis em Settings > Environment Variables. Sem `DASHBOARD_PASSWORD` e `AUTH_SECRET` a produção fica bloqueada.

## Onde mexer
| O quê | Onde |
|---|---|
| Nomenclatura de público, regras de UTM, marcas, meta de verba, quais campanhas são de live | `src/config/regras.ts` (depois rode `npm test`) |
| Meta de ROAS, limites de alerta, estoque crítico, cache | `.env` |
| Cálculos da Meta / da loja / da live | `src/lib/meta.ts` / `src/lib/nuvemshop.ts` / `src/lib/live.ts` |

## Definições
- **Período anterior**: mesma quantidade de dias, imediatamente antes. Padrão: últimos 30 dias até ontem.
- **Pedido**: `payment_status=paid`, sem cancelados, pela data de criação em America/Sao_Paulo.
- **Vendas pagas (Meta)**: o valor que a Meta atribui aos anúncios, na janela do Gerenciador (7 dias), limitado ao faturamento. A UTM não decide: quem clica no anúncio e volta depois direto chega sem UTM, mas a venda é do anúncio.
- **Vendas orgânicas**: faturamento menos vendas pagas (Meta) e menos outra mídia paga pela UTM (ex.: Google Ads).
- **Filtro de marca**: o pixel não separa por marca, então com marca selecionada a divisão volta a ser pela UTM, e a tela avisa.
- **Marca e produto**: o total do pedido (com desconto e frete) é rateado entre os itens, para fechar com o faturamento.
- **Cobertura**: estoque ÷ média diária de vendas dos últimos 30 dias. Produto `-lp` (gêmeo da LP) não conta estoque; a venda soma no original.
- **Hold rate**: ThruPlays ÷ reproduções de 3s.

## Live
- **Campanha de live**: nome com `live` ou `ao vivo` (ex.: `Gshop | Live | Black`).
- **Ao vivo**: campanha e conjunto ativos e com entrega na hora atual ou na anterior, ou ligados há menos de 3 h. A Meta registra a entrega com alguns minutos de atraso.
- **Horário da live**: as horas seguidas com impressão da campanha. O minuto exato do início vem do registro de atividades da conta, quando disponível. Desligada, a tela mostra a última live.
- **Alcance e visitas ao perfil**: a Meta não informa esses números por hora, então eles valem para o dia da live.
- **Loja**: todo carrinho e pedido criado no horário da live, venha ou não do anúncio. Carrinhos criados = carrinhos abandonados + pedidos.
- **Produtos mais procurados**: unidades em carrinho aberto, aguardando pagamento e vendidas, com o estoque consultado na hora.
- A tela consulta a cada 30 s durante a live e a cada 2 min fora dela.

## Google Analytics (GA4)
- Conexão por conta de serviço (Data API v1beta), com acesso de Leitor na propriedade. Campos no `.env`: `GA4_PROPERTY_ID`, `GA4_CLIENT_EMAIL`, `GA4_PRIVATE_KEY`. `npm run check` confere a chave e o acesso.
- **Conversão**: compras (`ecommercePurchases`) ÷ sessões. Não depende de quais eventos-chave estão marcados no GA4.
- **Rejeição** no lugar de taxa de saída: a API do GA4 não informa taxa de saída.
- **Mapa**: contorno oficial dos estados do IBGE (API de malhas v3, qualidade mínima), convertido em SVG em `src/components/mapaBrasil.ts`. Cor em escala logarítmica (São Paulo tem dezenas de vezes o volume dos outros estados); conversão em escala linear.
- **Saúde do tracking**: compras do GA4 contra pedidos pagos da Nuvemshop no mesmo período. Abaixo de 85%: compra sem o evento `purchase`. Acima de 115%: `purchase` duplicado.
- **Tempo real**: usuários ativos nos últimos 30 minutos, no card "No site agora" da Live (só com a live no ar).
