import { chromium } from 'playwright';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

// Run only against the isolated Docker test project.
const base = 'http://127.0.0.1:15145';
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
  const revise = (id, quantity, unitPrice='30', status=200) => post('purchases/'+id+'/edit', {
    reason:'Conferência do lote', trade:{...purchase,items:[{productId,quantity,unitPrice}]}
  },status);
  await revise(updated.id,'9','30',409);
  const full = await revise(updated.id,'10');
  assert.deepEqual(await lots(), []);
  assert.equal((await get('/api/v1/purchases/'+full.id+'/edit')).items[0].lot_id,lot.id);
  await post('corrections/PURCHASE/'+full.id,{reason:'Ainda há vendas ativas'},409);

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
  assert.equal(history.length,1);
  const [corrected] = history;
  assert.notEqual(corrected.id,saleId);
  assert.equal(Number(corrected.total), 540);
  assert.equal(Number(corrected.cost_total), 300);
  assert.equal(Number((await get('/api/v1/sales/' + corrected.id + '/edit')).document.paid_amount), 50);
  const { metrics } = await report();
  assert.equal(Number(metrics.received) - Number(before.received), 50);
  assert.equal(Number(metrics.receivables) - Number(before.receivables), 490);
  const titles = await get('/api/v1/titles?nature=RECEIVABLE&openOnly=true&customerId=' + customer);
  const title = titles.items.find(row => row.sale_id === corrected.id);
  await post('settlements', { method: 'PIX', allocations: [{ titleId: title.id, amount: '25' }] });
  const expanded=await revise(full.id,'20','40');
  assert.equal(Number((await lots())[0].quantity),10);
  assert.equal(Number((await get('/api/v1/sales/'+corrected.id+'/edit')).document.cost_total),400);
  const {id:target}=await post('products',{name:'Filé '+suffix,suggestedPrice:'90',minimumStock:'0',active:true});
  await post('processing',{sourceProductId:productId,targetProductId:target,inputKg:'6',outputKg:'4',lotId:lot.id});
  await post('stock/losses',{productId,lotId:lot.id,quantity:'1',reason:'Avaria no lote'});
  const [fillet]=await get('/api/v1/stock/lots?productId='+target);
  const derived=await post('sales',{...payment,partyId:customer,items:[{productId:target,quantity:'2',unitPrice:'120',lotId:fillet.id}]});
  const later=await post('sales',{...payment,partyId:customer,items:[{productId,quantity:'3',unitPrice:'60',lotId:lot.id}]});
  assert.deepEqual(await lots(),[]);
  const revised=await post('sales/'+corrected.id+'/edit',{reason:'Reduzir quantidade',trade:{
    ...sale,paidAmount:'75',items:[{productId,quantity:'8',lotId:lot.id,unitPrice:'50'}]}});
  assert.equal(Number((await lots())[0].quantity),2);
  const draft2=(await get('/api/v1/sales/'+revised.id+'/edit')).document;
  assert.equal(Number(draft2.paid_amount),75);
  assert.equal(Number(draft2.later_paid),25);
  const unrelated=await post('purchases',purchase);
  await revise(expanded.id,'17.999','20',409);
  const final=await revise(expanded.id,'18','20');
  const saleCost=async id=>Number((await get('/api/v1/sales/'+id+'/edit')).document.cost_total);
  assert.equal(await saleCost(derived.id),60);
  assert.equal(await saleCost(later.id),60);
  assert.equal(await saleCost(revised.id),160);
  const [other]=await lots();
  assert.equal(other.origin_id,unrelated.id);
  await post('corrections/PURCHASE/'+unrelated.id,{reason:'Cancelar outro lote'});
  assert.equal((await get('/api/v1/purchases?q='+unrelated.id)).items.some(d=>d.id===unrelated.id),false);
  const result=await report();
  assert.equal(Number(result.metrics.received)-Number(before.received),75);
  assert.equal(Number(result.metrics.cost_of_goods)-Number(before.cost_of_goods),280);
  assert.equal(Number(result.metrics.losses)-Number(before.losses),20);
  assert.equal(Number(result.stock.find(x=>x.id===target).stock_value),60);
  assert.equal(Number(result.stock.find(x=>x.id===productId).stock_value),0);
  assert.equal(Number((await get('/api/v1/purchases/'+final.id+'/edit')).document.total),360);
  const movements=await get('/api/v1/stock/movements?productId='+productId);
  assert.equal(movements.total,5);
  assert.equal(Number(movements.items.find(m=>m.type==='LOSS').value_delta),-20);
  const currentTitles=async()=> (await get('/api/v1/titles?nature=RECEIVABLE&customerId='+customer)).items;
  const active=await currentTitles();
  assert.equal(active.length,3);
  await post('settlements',{method:'CARD',allocations:[{titleId:active.find(t=>t.sale_id===revised.id).id,amount:'12'},
    {titleId:active.find(t=>t.sale_id===later.id).id,amount:'15'}]});
  const editedAgain=await post('sales/'+revised.id+'/edit',{reason:'Corrigir preço',trade:{
    ...sale,paidAmount:'87',items:[{productId,quantity:'8',lotId:lot.id,unitPrice:'55'}]}});
  const titlesAfter=await currentTitles();
  assert.equal(Number(titlesAfter.find(t=>t.sale_id===later.id).paid),15);
  assert.equal(Number(titlesAfter.find(t=>t.sale_id===editedAgain.id).paid),87);
  const receipts=await get('/api/v1/settlements?customerId='+customer);
  assert.equal(receipts.items.reduce((sum,row)=>sum+Number(row.remaining_amount),0),102);
  assert.equal(receipts.items.filter(row=>row.method==='CARD').length,2);
  assert.equal(Number((await report()).metrics.received)-Number(before.received),102);
  // A single lot sold both loose and boxed, with a different price per line.
  const mixedPurchase = await post('purchases',{...payment,items:[{productId,quantity:'229',unitPrice:'30',suggestedPrice:'50'}]});
  const [mixedLot] = await lots();
  const loose = {productId,lotId:mixedLot.id,quantity:'4',unitPrice:'50'};
  const boxed = {...loose,quantity:'225',unitPrice:'45',boxCount:'15',boxWeightKg:'15'};
  const mixedSale = {...payment,partyId:customer,items:[loose,boxed]};
  await post('sales',{...mixedSale,items:[{...loose,quantity:'4.001'},boxed]},409);
  assert.equal(Number((await lots())[0].quantity),229);
  await page.reload();
  await page.getByRole('button',{name:'Abrir menu',exact:true}).click();
  await page.getByRole('button',{name:'Vendas',exact:true}).click();
  await page.getByRole('button',{name:'Nova venda',exact:true}).click();
  async function choose(label,name,id) {
    await dialog.getByLabel('Buscar '+label,{exact:true}).fill(name);
    await dialog.getByRole('option',{name,exact:true}).waitFor({state:'attached'});
    await dialog.getByLabel(label,{exact:true}).selectOption(String(id));
  }
  await choose('Cliente',customerName,customer);
  await choose('Produto','Camarão edição '+suffix,productId);
  await dialog.getByLabel('Lote de origem').selectOption(String(mixedLot.id));
  await dialog.getByLabel('Quantidade (kg)',{exact:true}).fill('4');
  await dialog.getByRole('button',{name:'Repetir lote',exact:true}).click();
  assert.equal(await dialog.getByLabel('Produto',{exact:true}).last().inputValue(),String(productId));
  await dialog.getByLabel('Quantidade (caixas)').fill('15');
  await dialog.getByLabel('Peso de cada caixa (kg)').fill('15');
  await dialog.getByLabel('Preço / kg (R$)',{exact:true}).last().fill('45');
  await dialog.getByText(/Total das linhas deste lote: 229,0 kg/).first().waitFor();
  const posted=page.waitForResponse(r=>r.url().endsWith('/api/v1/sales') && r.request().method()==='POST');
  await dialog.getByRole('button',{name:'Confirmar venda'}).click();
  const response=await posted;
  assert.equal(response.status(),200,await response.text());
  const {id:mixedId}=await response.json();
  await dialog.waitFor({state:'hidden'});
  const details=await get('/api/v1/sales/'+mixedId+'/edit');
  assert.deepEqual(details.items.map(i=>[Number(i.quantity),Number(i.box_count),i.lot_id]),[[4,0,mixedLot.id],[225,15,mixedLot.id]]);
  assert.equal(Number(details.document.total),10325);
  assert.equal(Number(details.document.cost_total),6870);
  assert.deepEqual(await lots(),[]);
  await page.getByRole('row').filter({hasText:'#'+String(mixedId).padStart(4,'0')}).getByRole('button',{name:'Editar',exact:true}).click();
  await dialog.getByText(/Disponível: 229,0 kg/).first().waitFor();
  assert.equal(await dialog.getByLabel('Lote de origem').count(),2);
  const reduced = await post('sales/'+mixedId+'/edit',{reason:'Ajuste dos quilos avulsos',trade:{...mixedSale,items:[{...loose,quantity:'3'},boxed]}});
  assert.equal(Number((await lots())[0].quantity),1);
  await post('corrections/SALE/'+reduced.id,{reason:'Conferir reposição do lote'});
  const [restored]=await lots();
  assert.equal(restored.origin_id,mixedPurchase.id);
  assert.equal(Number(restored.quantity),229);
  assert.equal(Number(restored.stock_value),6870);
  console.log('Venda de 4 kg e 15 caixas no mesmo lote, limite, edição e cancelamento verificados.');
  console.log('Edições com lote esgotado, baixas, perdas, beneficiamento, custos e históricos verificadas.');
} finally {
  await browser.close();
}
