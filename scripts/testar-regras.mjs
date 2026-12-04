// Teste das regras de nomenclatura e UTM.  Uso: npm test
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

registerHooks({ resolve: (s, c, n) => (s.startsWith('@/') ? { url: new URL(`../src/${s.slice(2)}.ts`, import.meta.url).href, shortCircuit: true } : n(s, c)) })
const { classificarPublico, classificarOrigem, classificarMarca } = await import('../src/config/regras.ts')

const p = (c, n, e) => assert.equal(classificarPublico(c, n), e, `${c} / ${n}`)
p('LAL 1% compradores', '', 'Lookalike'); p('Aberto (exclui visitantes)', '', 'Frio'); p('publico_engajados_alto', '', 'Remarketing'); p('25/11', 'Live', 'Não classificado')

const L = 'https://www.gshopcompany.com.br/'
const o = (q, e, canal) => assert.equal(classificarOrigem(q === null ? null : L + q, canal).origem, e, `${q} ${canal ?? ''}`)
o('?utm_source=facebook&utm_medium=cpc&utm_campaign=vendas_bone-jordan&utm_content=adv001&fbclid=a', 'Meta pago')
o('?utm_source=ig&utm_medium=paid&utm_campaign=120250715472270507', 'Meta pago')
o('?utm_source=fb&utm_medium=paid_social', 'Meta pago'); o('?utm_source=ig&utm_medium=Instagram_Reels&utm_campaign=x', 'Meta pago')
o('?utm_source=ig&utm_medium=social&utm_content=link_in_bio&fbclid=a', 'Instagram orgânico'); o('?fbclid=a', 'Instagram orgânico')
o('?utm_source=nube_keyboard&utm_medium=product_share&utm_campaign=nube_keyboard', 'Outros'); o('?utm_source=google&utm_medium=cpc', 'Outros'); o('?gclid=1', 'Outros')
o('', 'Orgânico/direto'); o(null, 'Orgânico/direto'); o('', 'Outros', 'form'); o('', 'Orgânico/direto', 'mobile')
assert.equal(classificarOrigem(`${L}?fbclid=a`).fbclidSemUtm, true)
assert.equal(classificarOrigem(`${L}?gclid=a`).pagaOutra, true)
assert.equal(classificarOrigem(`${L}?utm_source=ig&utm_medium=social`).pagaOutra, false)

const m = (b, n, e) => assert.equal(classificarMarca(b, n), e, n)
m(null, 'Boné Jordan Plaquinha ALL BLACK', 'Jordan'); m('Nike', 'Camiseta', 'Nike'); m(null, 'Boné Brooks Field', 'Brooksfield'); m(null, 'Camiseta Padrão Zara', 'Outras')
console.log('Regras ok')
