import { chromium } from 'playwright';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

// Use the isolated Docker database on port 15145.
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
  const suffix = randomUUID().slice(0,8);
  const name = 'Cliente conferência ' + suffix;
  const productName = 'Camarão M ' + suffix;
  const {id:partyId} = await command('customers',{name,phone:'',document:'',notes:'',active:true});
  const {id:productId} = await command('products',{name:productName,suggestedPrice:'40',minimumStock:'0',active:true});
  const terms = {method:'PIX',paidAmount:'0',payInFull:false,dueDate:today};
  await command('purchases',{...terms,items:[{productId,quantity:'100',unitPrice:'20'}]});
  const [{id:lotId}] = await get('/api/v1/stock/lots?productId='+productId);
  const loose = {productId,lotId,quantity:'10',unitPrice:'40'};
  const sale = {...terms,partyId,items:[loose]};
  const cash = await command('sales',{...sale,payInFull:true});
  const credit = await command('sales',sale);
  const free = await command('sales',{...sale,discountAmount:'400'});
  const mixed = {...sale,paidAmount:'100',discountAmount:'50',items:[loose,
    {...loose,quantity:'15',boxCount:'1',boxWeightKg:'15',unitPrice:'30'}]};
  const partial = await command('sales',mixed);
  const titles = (await get('/api/v1/titles?customerId='+partyId)).items;
  await command('settlements',{method:'CASH',allocations:[
    {titleId:titles.find(t=>t.sale_id===credit.id).id,amount:'400'},
    {titleId:titles.find(t=>t.sale_id===partial.id).id,amount:'50'}]});
  const edited = await command('sales/'+partial.id+'/edit',{reason:'Revisar lançamento',trade:{...mixed,paidAmount:'150'}});
  const list = await get('/api/v1/sales?q='+suffix);
  assert.equal(list.total,4);
  for (const [doc,initial,current] of [[cash,400,400],[credit,0,400],[free,0,0],[edited,100,150]]) {
    const row=list.items.find(r=>r.id===doc.id);
    assert.equal(Number(row.initial_paid),initial);
    assert.equal(Number(row.paid_amount),current);
  }

  const page=await context.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(base);
  async function navigate(label) {
    await page.getByRole('button',{name:'Abrir menu',exact:true}).click();
    await page.getByRole('button',{name:label,exact:true}).click();
  }
  async function inspect(row) {
    await row.getByRole('button',{name:'Ver itens',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Venda #'+edited.id+' · '+name,exact:true});
    await dialog.getByText('Saldo pendente',{exact:false}).waitFor();
    const text=(await dialog.innerText()).replace(/\s+/g,' ');
    assert.ok(text.includes(productName));
    assert.match(text,/1 caixa\(s\) de 15,0 kg/);
    for (const amount of ['850,00','50,00','800,00','150,00','650,00']) assert.ok(text.includes('R$ '+amount),text);
    assert.equal(await dialog.evaluate(d=>d.scrollWidth>d.clientWidth),false);
    await dialog.getByRole('button',{name:'Fechar',exact:true}).click();
  }
  await navigate('Vendas');
  const history=id=>page.getByRole('row').filter({hasText:'#'+String(id).padStart(4,'0')});
  await history(cash.id).getByText('À vista',{exact:true}).waitFor();
  await history(credit.id).getByText('A prazo',{exact:true}).waitFor();
  await history(credit.id).getByText('Quitada',{exact:true}).waitFor();
  await history(free.id).getByText('Sem cobrança',{exact:true}).waitFor();
  await history(edited.id).getByText(/Entrada de/).waitFor();
  await inspect(history(edited.id));
  const title=()=>page.getByRole('row').filter({hasText:'Venda #'+edited.id});
  await navigate('Pendências Financeiras');
  await page.getByLabel('Buscar cliente com fiado').fill(suffix);
  await page.getByRole('button',{name,exact:true}).click();
  await inspect(title());
  await navigate('Financeiro');
  await page.getByLabel('Buscar contas',{exact:true}).fill(suffix);
  await inspect(title());
  await navigate('Clientes');
  await page.getByLabel('Buscar cliente',{exact:true}).fill(suffix);
  await page.getByRole('row').filter({hasText:name}).getByRole('button',{name:'Extrato'}).click();
  await inspect(title());
  await page.getByRole('dialog',{name:'Extrato · '+name}).waitFor();
  console.log('Condição original, quitação, entrada reaplicada, desconto integral e detalhes nas quatro telas em 390 px validados.');
} finally { await browser.close(); }
