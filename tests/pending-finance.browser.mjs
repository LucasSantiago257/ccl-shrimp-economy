import { chromium } from 'playwright';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

// Use a fresh isolated Docker database on port 15145.
const base = 'http://127.0.0.1:15145';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });

async function get(path) {
  const response = await context.request.get(base + path);
  assert.equal(response.status(), 200, await response.text());
  return response.json();
}

async function command(path, data, method = 'POST') {
  const csrf = await get('/api/auth/csrf');
  const response = await context.request.fetch(base + '/api/v1/' + path, {
    method, data, headers: { [csrf.header]: csrf.token, 'Idempotency-Key': randomUUID() },
  });
  assert.equal(response.status(), 200, await response.text());
  const body = await response.text();
  return body ? JSON.parse(body) : undefined;
}

try {
  const csrf = await get('/api/auth/csrf');
  const login = await context.request.post(base+'/api/login', {
    form: { username: 'boxes-qa', password: 'Boxes-QA-Only-2026!' }, headers: { [csrf.header]: csrf.token },
  });
  assert.equal(login.status(), 204);
  const { date: today } = await get('/api/v1/closings/status');
  const dayOffset = days => new Date(Date.parse(today) + days * 86400000).toISOString().slice(0, 10);
  const yesterday = dayOffset(-1), tomorrow = dayOffset(1);
  const partner = name => ({ name, phone: '', document: '', notes: '', active: true });
  const alice = await command('customers', partner('Alice Fiado'));
  const bia = await command('customers', partner('Bia Fiado'));
  const caio = await command('customers', partner('Caio Quitado'));
  await command('opening-balances', {
    cashAmount: '0', stock: [{ productId: 1, quantity: '10', unitCost: '20' }],
    debts: [{ nature: 'RECEIVABLE', partyId: bia.id, description: 'Fiado da planilha', amount: '20', dueDate: yesterday }],
    note: 'Saldo de teste', confirmed: true,
  });
  const sale = (customer, unitPrice, paidAmount, dueDate) => command('sales', {
    partyId: customer.id, items: [{ productId: 1, quantity: '1', unitPrice }],
    method: 'PIX', paidAmount, payInFull: false, dueDate,
  });
  const past = await sale(alice, '100', '30', yesterday);
  const future = await sale(alice, '40', '0', tomorrow);
  const alreadyPaid = await sale(caio, '45', '45', today);
  const cancelled = await sale(alice, '60', '0', today);
  await command('corrections/SALE/' + cancelled.id, { reason: 'Conferir conta cancelada' });
  await command('customers/' + bia.id, { ...partner('Bia Fiado'), active: false }, 'PUT');

  const pending = '/api/v1/finance/pending-customers';
  const firstPage = await get(pending+'?size=1');
  const secondPage = await get(pending+'?size=1&page=2');
  assert.equal(firstPage.total, 2);
  assert.equal(firstPage.items[0].id, alice.id);
  assert.equal(secondPage.items[0].id, bia.id);
  assert.equal(Number(firstPage.summary.outstanding), 130);
  assert.equal(Number(firstPage.summary.overdue), 90);
  const search = await get(pending+'?q=Bia');
  assert.equal(search.total, 1);
  assert.equal(Number(search.items[0].outstanding), 20);
  assert.equal((await get(pending+'?q=Caio')).total, 0);

  const titles = await get('/api/v1/titles?customerId='+alice.id+'&openOnly=true');
  assert.deepEqual(titles.items.map(row => row.sale_id), [past.id, future.id]);
  assert.ok(!titles.items.some(row => row.sale_id === alreadyPaid.id));

  const page = await context.newPage();
  await page.goto(base);
  await page.getByRole('button', { name: 'Abrir menu', exact: true }).click();
  await page.getByRole('button', { name: 'Pendências Financeiras', exact: true }).click();
  await page.getByRole('button', { name: 'Alice Fiado', exact: true }).click();
  const late = page.getByRole('row').filter({ hasText: 'Venda #' + past.id });
  await late.getByText('Vencida', { exact: true }).waitFor();
  await late.getByRole('button', { name: 'Receber', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirmar recebimento' }).click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await late.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Voltar aos clientes' }).click();
  await page.getByRole('button', { name: 'Alice Fiado', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  const after = await get(pending);
  assert.equal(Number(after.summary.outstanding), 60);
  assert.equal(Number(after.summary.overdue), 20);
  console.log('Pendências por cliente, paginação, vencimentos, recebimentos, saldo importado e tela de 390 px validados.');
} finally {
  await browser.close();
}
