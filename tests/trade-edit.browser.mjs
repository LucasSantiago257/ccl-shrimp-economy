import { chromium } from 'playwright';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

// Run only against the isolated Docker test project.
const base = 'http://127.0.0.1:15141';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });

async function get(path) {
  const response = await context.request.get(base + path);
  assert.equal(response.status(), 200, await response.text());
  return response.json();
}

async function post(path, data, status = 200, key = randomUUID()) {
  const csrf = await get('/api/auth/csrf');
  const response = await context.request.post(base + '/api/v1/' + path, {
    data, headers: { [csrf.header]: csrf.token, 'Idempotency-Key': key },
  });
  assert.equal(response.status(), status, await response.text());
  return response.json();
}

try {
  const csrf = await get('/api/auth/csrf');
  const login = await context.request.post(base + '/api/login', {
    form: { username: 'boxes-qa', password: 'Boxes-QA-Only-2026!' }, headers: { [csrf.header]: csrf.token },
  });
  assert.equal(login.status(), 204);
  const { date } = await get('/api/v1/closings/status');
  const suffix = randomUUID().slice(0, 8);
  const customerName = 'Cliente edição ' + suffix;
  const report = () => get('/api/v1/reports/result?from=' + date + '&to=' + date);
  const before = (await report()).metrics;
  const { id: productId } = await post('products', { name: 'Camarão edição ' + suffix, suggestedPrice: '50', minimumStock: '0', active: true });
  const { id: customer } = await post('customers', { name: customerName, phone: '', document: '', notes: '', active: true });
  const payment = { paidAmount: '0', payInFull: false, method: 'CASH', dueDate: date };
  const purchase = { ...payment, items: [{ productId, quantity: '12', unitPrice: '30', suggestedPrice: '50' }] };
  const { id: purchaseId } = await post('purchases', purchase);
  const editPurchase = { reason: 'Corrigir peso recebido', trade: { ...purchase,
    items: [{ ...purchase.items[0], quantity: '10' }],
  } };
  assert.equal(Number((await get('/api/v1/purchases/' + purchaseId + '/edit')).items[0].suggested_price), 50);
  const key = randomUUID();
  const updated = await post('purchases/' + purchaseId + '/edit', editPurchase, 200, key);
  assert.deepEqual(await post('purchases/' + purchaseId + '/edit', editPurchase, 200, key), updated);
  const lots = () => get('/api/v1/stock/lots?productId=' + productId);
  const [lot] = await lots();
  assert.equal(Number(lot.quantity), 10);
  assert.equal(lot.origin_id, updated.id);

  const line = { productId, lotId: lot.id, quantity: '10', unitPrice: '50', boxCount: '1', boxWeightKg: '10' };
  const sale = { ...payment, partyId: customer, paidAmount: '50', discountAmount: '10', items: [line] };
  const { id: saleId } = await post('sales', sale);
  assert.deepEqual(await lots(), []);
  await post('purchases/' + updated.id + '/edit', editPurchase, 409);

  const path = 'sales/' + saleId + '/edit';
  const draft = await get('/api/v1/' + path);
  assert.equal(Number(draft.document.paid_amount), 50);
  assert.equal(draft.document.payment_method, 'CASH');
  assert.equal(draft.items[0].lot_id, lot.id);
  await post(path, {
    reason: 'Conferir peso inválido', trade: { ...sale, items: [{ ...line, quantity: '11', boxCount: null, boxWeightKg: null }] },
  }, 409);
  assert.deepEqual(await lots(), []);
  assert.equal(Number((await get('/api/v1/' + path)).document.paid_amount), 50);

  const page = await context.newPage();
  await page.goto(base);
  await page.getByRole('button', { name: 'Abrir menu', exact: true }).click();
  await page.getByRole('button', { name: 'Vendas', exact: true }).click();
  await page.getByRole('row').filter({ hasText: customerName }).getByRole('button', { name: 'Editar', exact: true }).click();
  const dialog = page.getByRole('dialog');
  assert.equal(await dialog.getByLabel('Lote de origem').inputValue(), String(lot.id));
  assert.equal(Number(await dialog.getByLabel('Recebido agora (R$)').inputValue()), 50);
  assert.equal(await dialog.getByLabel('Forma de pagamento').inputValue(), 'CASH');
  await dialog.getByLabel('Preço / kg (R$)', { exact: true }).fill('55');
  await dialog.getByLabel('Motivo da edição').fill('Corrigir preço negociado');
  await dialog.getByRole('button', { name: 'Salvar alterações' }).click();
  await dialog.waitFor({ state: 'hidden' });
  const history = (await get('/api/v1/sales?q=' + encodeURIComponent(customerName))).items;
  const original = history.find(row => row.id === saleId);
  const corrected = history.find(row => row.id === original.replacement_id);
  assert.equal(Number(corrected.total), 540);
  assert.equal(Number(corrected.cost_total), 300);
  assert.equal(Number((await get('/api/v1/sales/' + corrected.id + '/edit')).document.paid_amount), 50);
  const { metrics } = await report();
  assert.equal(Number(metrics.received) - Number(before.received), 50);
  assert.equal(Number(metrics.receivables) - Number(before.receivables), 490);
  const titles = await get('/api/v1/titles?nature=RECEIVABLE&openOnly=true&customerId=' + customer);
  const title = titles.items.find(row => row.sale_id === corrected.id);
  await post('settlements', { method: 'PIX', allocations: [{ titleId: title.id, amount: '25' }] });
  const blocked = await context.request.get(base + '/api/v1/sales/' + corrected.id + '/edit');
  assert.equal(blocked.status(), 409);

  console.log('Edição de compra e venda, lançamento dependente, lote esgotado, pagamentos e reversão de falhas verificados.');
} finally {
  await browser.close();
}
