import { chromium } from 'playwright';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

// Use the isolated Docker test project, never the operational database.
const base = 'http://127.0.0.1:15145';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });

async function get(path) {
  const response = await context.request.get(base + path);
  assert.equal(response.status(), 200, await response.text());
  return response.json();
}

async function post(path, data, status = 200) {
  const csrf = await get('/api/auth/csrf');
  const response = await context.request.post(base + '/api/v1/' + path, {
    data, headers: { [csrf.header]: csrf.token, 'Idempotency-Key': randomUUID() },
  });
  assert.equal(response.status(), status, await response.text());
  return response.json();
}

try {
  const csrf = await get('/api/auth/csrf');
  const login = await context.request.post(base+'/api/login', {
    form: { username: 'boxes-qa', password: 'Boxes-QA-Only-2026!' }, headers: { [csrf.header]: csrf.token },
  });
  assert.equal(login.status(), 204);
  const { date } = await get('/api/v1/closings/status');
  const productName = 'Ganho QA ' + randomUUID().slice(0, 8);
  const { id: productId } = await post('products', { name: productName, suggestedPrice: '50', minimumStock: '0', active: true });
  const report = () => get('/api/v1/reports/result?from=' + date + '&to=' + date);
  const initial = (await report()).metrics;
  const cents = amount => Math.round(Number(amount) * 100);
  const dashboard = () => get('/api/v1/reports/dashboard?from=' + date + '&to=' + date);
  const page = await context.newPage();
  await page.goto(base);
  await page.getByRole('button', { name: 'Abrir menu', exact: true }).click();
  await page.getByRole('button', { name: 'Compras', exact: true }).click();
  await page.getByRole('button', { name: 'Nova compra', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Buscar Produto', { exact: true }).fill(productName);
  await dialog.getByRole('option', { name: productName, exact: true }).waitFor({ state: 'attached' });
  await dialog.getByLabel('Produto', { exact: true }).selectOption(String(productId));
  await dialog.getByLabel('Informar quantidade em').selectOption('BOX');
  await dialog.getByLabel('Quantidade (caixas)').fill('2');
  await dialog.getByLabel('Ganho (kg por caixa)').fill('2');
  await dialog.getByLabel('Custo / kg (R$)', { exact: true }).fill('30');
  await dialog.getByLabel('Desconto (R$)', { exact: true }).fill('50');
  await dialog.getByRole('button', { name: 'Despesas de Compra', exact: true }).click();
  await dialog.getByLabel('Quantidade (caixas)', { exact: true }).waitFor({ state: 'hidden' });
  const expenses = [['Frete', '20'], ['Corretor', '3'], ['Gelo', '7'], ['Motorista', '4'], ['Nota', '8'], ['Caixa', '6']];
  for (const [label, amount] of expenses) {
    await dialog.getByLabel(label + ' (R$)', { exact: true }).fill(amount);
  }
  await dialog.getByLabel('Cálculo de Comb.', { exact: true }).selectOption('kg');
  await dialog.getByLabel('Comb. (R$/kg)', { exact: true }).fill('0.50');
  await dialog.getByText(/Total de Comb\./).waitFor();
  await dialog.getByRole('button', { name: 'Voltar para Compra', exact: true }).click();
  assert.equal(await dialog.getByLabel('Ganho (kg por caixa)').inputValue(), '2');
  assert.equal(await dialog.getByLabel('Desconto (R$)', { exact: true }).inputValue(), '50');
  await dialog.getByLabel('Condição de pagamento').selectOption('none');
  await dialog.getByText('Ganho total de', { exact: false }).waitFor();
  const saved = page.waitForResponse(r => r.url().endsWith('/api/v1/purchases') && r.request().method() === 'POST');
  await dialog.getByRole('button', { name: 'Confirmar compra' }).click();
  const response = await saved;
  assert.equal(response.status(), 200, await response.text());
  const { id: boxedId } = await response.json();
  await dialog.waitFor({ state: 'hidden' });

  const items = id => get('/api/v1/purchases/' + id + '/items');
  const lot = async purchase => (await get('/api/v1/stock/lots?productId=' + productId)).find(l => l.origin_id === purchase);
  const [boxed] = await items(boxedId);
  assert.equal(Number(boxed.quantity), 30);
  assert.equal(Number(boxed.gain_kg), 4);
  assert.equal(Number(boxed.total), 900);
  assert.equal(Number((await lot(boxedId)).quantity), 34);
  assert.equal(Number((await lot(boxedId)).stock_value), 913);
  const listed = (await get('/api/v1/purchases')).items.find(row => row.id === boxedId);
  assert.equal(Number(listed.gross_total), 900);
  assert.equal(Number(listed.total), 913);
  const boxedEdit = (await get('/api/v1/purchases/' + boxedId + '/edit')).document;
  assert.equal(Number(boxedEdit.discount_amount), 50);
  assert.equal(Number(boxedEdit.freight_amount), 20);
  assert.equal(Number(boxedEdit.purchase_expenses_total), 63);
  assert.deepEqual(['broker', 'comb', 'ice', 'driver', 'invoice', 'box'].map(key => Number(boxedEdit[key + '_amount'])), [3, 15, 7, 4, 8, 6]);
  const accounts = await get('/api/v1/titles?nature=PAYABLE&openOnly=true&q=' + boxedId);
  assert.equal(Number(accounts.items.find(row => row.purchase_id === boxedId).outstanding), 913);

  const line = { productId, quantity: '20', unitPrice: '30', gainPerBoxKg: '1', gainBoxWeightKg: '15' };
  const trade = { items: [line], paidAmount: '0', payInFull: false, method: 'PIX', dueDate: date };
  const { id: kilosId } = await post('purchases', trade);
  assert.equal(Number((await items(kilosId))[0].gain_kg), 1.333);
  assert.equal(Number((await lot(kilosId)).quantity), 21.333);
  const edit = await get('/api/v1/purchases/' + kilosId + '/edit');
  assert.equal(Number(edit.items[0].gain_box_weight_kg), 15);
  const { id: updated } = await post('purchases/' + kilosId + '/edit', {
    reason: 'Corrigir ganho por caixa',
    trade: { ...trade, items: [{ ...line, gainPerBoxKg: '2' }] },
  });
  assert.equal(await lot(kilosId), undefined);
  assert.equal(Number((await lot(updated)).quantity), 22.667);
  let { metrics } = await report();
  assert.equal(cents(metrics.purchases) - cents(initial.purchases), 151300);
  assert.equal(Number(metrics.purchased_kg) - Number(initial.purchased_kg), 50);
  await post('corrections/PURCHASE/' + boxedId, { reason: 'Verificar estorno do ganho' });
  assert.equal(await lot(boxedId), undefined);
  ({ metrics } = await report());
  assert.equal(cents(metrics.purchases) - cents(initial.purchases), 60000);
  assert.equal(Number(metrics.purchased_kg) - Number(initial.purchased_kg), 20);
  assert.equal(Number((await dashboard()).series[0].purchased_kg), Number(metrics.purchased_kg));
  await post('purchases', { ...trade, items: [{ ...line, gainBoxWeightKg: undefined }] }, 422);
  assert.equal(Number((await lot(updated)).quantity), 22.667);
  const second = await post('products', { name: productName + ' dois', suggestedPrice: '50', minimumStock: '0', active: true });
  const { id: split } = await post('purchases', { ...trade, discountAmount: '1.01', freightAmount: '1.00', items: [
    { productId, quantity: '2', unitPrice: '30' },
    { productId: second.id, quantity: '3', unitPrice: '30' },
  ] });
  assert.deepEqual((await items(split)).map(item => Number(item.acquisition_cost)), [60, 89.99]);
  const mixedTrade = {...trade, freightAmount:'3', purchaseExpenseRates:{broker:'0.50',ice:'0.01'}, items:[
    {productId,quantity:'15',boxCount:'1',boxWeightKg:'15',unitPrice:'1',gainPerBoxKg:'1'},
    {productId:second.id,quantity:'5.5',unitPrice:'1'},
  ]};
  const {id:mixed}=await post('purchases',mixedTrade);
  const mixedDoc=(await get('/api/v1/purchases/'+mixed+'/edit')).document;
  assert.equal(Number(mixedDoc.total),33.96);
  assert.equal(Number(mixedDoc.broker_per_kg),0.50);
  assert.equal(Number(mixedDoc.broker_amount),10.25);
  assert.equal(Number(mixedDoc.ice_amount),0.21);
  const {id:mixedEdited}=await post('purchases/'+mixed+'/edit',{
    reason:'Corrigir quantidade mantendo despesas por quilo',
    trade:{...mixedTrade,items:[mixedTrade.items[0],{...mixedTrade.items[1],quantity:'7'}]},
  });
  const mixedEditedDoc=(await get('/api/v1/purchases/'+mixedEdited+'/edit')).document;
  assert.equal(Number(mixedEditedDoc.broker_amount),11);
  assert.equal(Number(mixedEditedDoc.ice_amount),0.22);
  assert.equal(Number(mixedEditedDoc.freight_amount),3);
  const { id: free } = await post('purchases', { ...trade, discountAmount: '600', items: [line] });
  assert.equal(Number((await lot(free)).stock_value), 0);
  assert.equal(Number((await lot(free)).quantity), 21.333);
  await post('purchases', { ...trade, discountAmount: '601', freightAmount: '30' }, 422);

  console.log('Abas, despesas de compra, rateio de centavos e custo zero validados.');
  console.log('Ganho por caixa em compras por caixa e por quilo, financeiro, estoque, edição e estorno validados.');
} finally {
  await browser.close();
}
