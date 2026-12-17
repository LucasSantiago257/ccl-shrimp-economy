import { LotSelect, StockLots } from './Lots';
import { QuantityFields, BoxWeightForm } from './BoxQuantity';
import { quantityKg, boxEquivalent, purchaseWeight } from './boxes';
import type { QuantityDraft } from './boxes';
import { CorrectionAction } from './Corrections';
import { useReplacementForm } from './postingFlow';
import { Kpi } from './FinancePages';
import { useContext, useState } from 'react';
import { Pager, RemoteSelect, SearchBox, usePagedResource } from './Pagination';
import * as api from './api';
import type { Expense, Movement, Num, Partner, Product, PurchaseExpenses, Trade, TradeItem } from './types';
import { ClosedDayContext, Empty, Field, Icon, MethodField, Modal, MutationForm, Panel, Status, date, kg, money, text, today, useResource } from './ui';

const purchaseExpenseFields = [
  ['freight_amount', 'freight', 'Frete'],
  ['broker_amount', 'broker', 'Corretor'],
  ['comb_amount', 'comb', 'Comb.'],
  ['ice_amount', 'ice', 'Gelo'],
  ['driver_amount', 'driver', 'Motorista'],
  ['invoice_amount', 'invoice', 'Nota'],
  ['box_amount', 'box', 'Caixa'],
] as const;

interface TradeEditDetails {
  document: PurchaseExpenses & {
    customer_id?: number; supplier_id?: number; paid_amount: Num; later_paid?: Num; payment_method?: string;
    due_date?: string; discount_amount?: Num; occurred_at: string;
  };
  items: TradeItem[];
}

interface DraftItem extends QuantityDraft { gainPerBox: string; original?: TradeItem; lotId?:string; suggestedPrice?:string; row: string; productId: string; quantity: string; unitPrice: string; product?: Product }
export function TradesPage({ sale, revision, saved }: { sale: boolean; revision: number; saved: () => void }) {
  const path = '/api/v1/' + (sale ? 'sales' : 'purchases');
  const [period,setPeriod] = useState(() => ({from:today().slice(0,7)+'-01',to:today()}));
  const [draft,setDraft] = useState(period);
  const [periodError,setPeriodError] = useState('');
  const records = usePagedResource<Trade>(path+'?'+new URLSearchParams(period), revision);
  const totals = records.data?.summary;
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Trade | null>(null);
  const closedDay = useContext(ClosedDayContext);
  const closeCreation = useReplacementForm(sale ? 'SALE' : 'PURCHASE',setCreating);
  const [detail, setDetail] = useState<{ title: string; items: TradeItem[]; document: Trade } | null>(null); const [detailError, setDetailError] = useState('');
  async function inspect(row: Trade) { setDetailError(''); try { const items = await api.get<TradeItem[]>(`${path}/${row.id}/items`); setDetail({ document: row, title: `${sale ? 'Venda' : 'Compra'} #${row.id} · ${row.party_name}`, items }); } catch (e) { setDetailError((e as Error).message); } }
  return <>
    <form className="toolbar trade-period" onSubmit={e => {
      e.preventDefault();
      const days=(Date.parse(draft.to)-Date.parse(draft.from))/86400000;
      if(!Number.isFinite(days) || days<0 || days>3660) {
        setPeriodError('Escolha um período válido de até dez anos.');
        return;
      }
      setPeriodError('');
      setPeriod(draft);
    }}>
      <Field label="Data inicial"><input type="date" required value={draft.from} onChange={e => setDraft({...draft,from:e.target.value})} /></Field>
      <Field label="Data final"><input type="date" required value={draft.to} onChange={e => setDraft({...draft,to:e.target.value})} /></Field>
      <button className="button secondary">Aplicar período</button>
    </form>
    {periodError && <p className="alert error" role="alert">{periodError}</p>}
    {totals && <><div className="kpi-grid">
      <Kpi label={sale ? 'Total vendido no período' : 'Total comprado no período'} value={money(totals.total)}
        hint="Somente lançamentos ativos" icon={sale ? 'sale' : 'purchase'} />
      <Kpi label={sale ? 'Quilos vendidos no período' : 'Quilos comprados no período'} value={kg(totals.quantity)}
        hint="Total de todas as páginas do filtro" icon="box" />
      {!sale && <Kpi label="Ganho de peso no período" value={kg(totals.gain_kg)}
        hint={kg(Number(totals.quantity)+Number(totals.gain_kg ?? 0))+' recebidos'} />}
      <Kpi label="Descontos no período" value={money(totals.discount_amount)} hint={sale ? "Concedidos" : "Recebidos"} />
      {!sale && <Kpi label="Despesas de compra no período" value={money(totals.purchase_expenses_total)} hint="Custos das compras" />}
    </div><p className="subtle">Totais de {date(period.from)} a {date(period.to)}, no horário da Bahia. A busca também filtra os totais. O histórico mostra apenas os documentos ativos. Consulte os cancelamentos em Correções.</p></>}
<div className="toolbar"><SearchBox label={sale ? "Buscar vendas" : "Buscar compras"} value={records.query} change={records.setQuery} placeholder="Buscar por pessoa ou número" /><button className="button primary" onClick={() => setCreating(true)}><Icon name="plus" />Nova {sale ? 'venda' : 'compra'}</button></div><Status loading={records.loading} error={records.error || detailError} /><Panel title={sale ? 'Histórico de vendas' : 'Histórico de compras'} hint={`${records.data?.total || 0} lançamentos encontrados`}>{!records.items.length ? <Empty /> : <div className="table-wrap"><table><thead><tr><th>Registro</th><th>{sale ? 'Cliente' : 'Fornecedor'}</th><th>{sale ? 'Quantidade' : 'Peso pago'}</th>{!sale && <th>Peso recebido</th>}{sale && <><th>Subtotal</th><th>Desconto</th></>}<th>Total</th><th>Situação</th><th /></tr></thead><tbody>{records.items.map(row => <tr key={row.id}><td><strong>#{String(row.id).padStart(4, '0')}</strong><small>{date(row.occurred_at)}</small></td><td>{row.party_name}</td><td>{kg(row.quantity)}</td>{!sale && <td>{kg(Number(row.quantity)+Number(row.gain_kg ?? 0))}{Number(row.gain_kg)>0 && <small>Ganho: {kg(row.gain_kg)}</small>}</td>}{sale && <><td>{money(row.gross_total ?? row.total)}</td><td>{money(row.discount_amount || 0)}</td></>}<td><strong>{money(row.total)}</strong>
      {!sale && Number(row.discount_amount)>0 && <small>Desconto {money(row.discount_amount)}</small>}
      {!sale && Number(row.purchase_expenses_total)>0 && <small>Despesas de compra {money(row.purchase_expenses_total)}</small>}</td><td><span className={"badge " + (row.correction_id ? "gray" : "green")}>{row.replacement_id ? "Substituída por #"+row.replacement_id : row.correction_id ? "Cancelada" : "Confirmada"}</span></td><td><button className="text-button" onClick={() => void inspect(row)}>Ver itens</button>{!row.correction_id && <button className="text-button" disabled={closedDay} onClick={() => setEditing(row)}>Editar</button>}<CorrectionAction kind={sale ? "SALE" : "PURCHASE"} id={row.id} cancelled={!!row.correction_id} /></td></tr>)}</tbody></table></div>}<Pager label={sale ? "Vendas" : "Compras"} data={records.data} loading={records.loading} changePage={records.setPage} changeSize={records.setSize} /></Panel>
    {creating && <Modal title={'Nova ' + (sale ? 'venda' : 'compra')} close={closeCreation}><TradeForm sale={sale} path={path} revision={revision} done={() => { setCreating(false); saved(); }} /></Modal>}
    {editing && <Modal title={`Editar ${sale ? 'venda' : 'compra'} #${editing.id}`} close={() => setEditing(null)}>
      <TradeEditor sale={sale} path={`${path}/${editing.id}/edit`} partyName={editing.party_name} revision={revision}
        done={() => { setEditing(null); saved(); }} />
    </Modal>}
    {detail && <Modal title={detail.title} close={() => setDetail(null)}><div className="document-totals"><span>Subtotal <strong>{money(detail.document.gross_total ?? detail.document.total)}</strong></span><span>Desconto <strong>{money(detail.document.discount_amount || 0)}</strong></span>{!sale && purchaseExpenseFields.filter(([key,field]) => Number(detail.document[key])>0 || detail.document[`${field}_per_kg`]!=null)
      .map(([key,field,label]) => {
        const rate=detail.document[`${field}_per_kg`];
        return <span key={key}>{label} {rate!=null && <span>({money(rate)}/kg)</span>} <strong>{money(detail.document[key])}</strong></span>;
      })}
      <span>{sale ? 'Total da venda' : 'Total da compra'} <strong>{money(detail.document.total)}</strong></span></div><div className="table-wrap"><table><thead><tr><th>Produto</th><th>{sale ? 'Quantidade' : 'Peso pago'}</th>{!sale && <><th>Ganho</th><th>Peso recebido</th></>}<th>Preço / kg</th><th>Subtotal do item</th>{!sale && <th>Custo no estoque</th>}</tr></thead><tbody>{detail.items.map(i => <tr key={i.id}><td>{i.product_name}{i.lot_origin && <small>{i.lot_origin==='PURCHASE'?'Entrega #'+i.delivery_id:i.lot_origin==='PROCESS'?'Beneficiamento #'+i.delivery_id:i.lot_origin==='OPENING'?'Saldo inicial':'Saldo anterior'}</small>}</td><td>{kg(i.quantity)}{i.box_count && <small>{Number(i.box_count).toLocaleString('pt-BR', {maximumFractionDigits:3})} caixa(s) de {kg(i.box_weight_kg)}</small>}</td>{!sale && <><td>{kg(i.gain_kg ?? 0)}{Number(i.gain_per_box_kg)>0 && <small>{kg(i.gain_per_box_kg)} por caixa de {kg(i.gain_box_weight_kg)}</small>}</td>
      <td>{kg(Number(i.quantity)+Number(i.gain_kg ?? 0))}</td></>}<td>{money(i.unit_price)}</td><td>{money(i.total)}</td>{!sale && <td>{money(i.acquisition_cost ?? i.total)}</td>}</tr>)}</tbody></table></div></Modal>}</>;
}

function TradeEditor({ sale, path, partyName, revision, done }: {
  sale: boolean; path: string; partyName: string; revision: number; done: () => void;
}) {
  const details = useResource<TradeEditDetails>(path, revision);
  if (details.error || !details.data) return <Status loading={details.loading} error={details.error} />;
  return <TradeForm sale={sale} path={path} revision={revision} done={done} initial={details.data} partyName={partyName} />;
}

function TradeForm({ sale, path, revision, done, initial, partyName }: {
  sale: boolean; path: string; revision: number; done: () => void; initial?: TradeEditDetails; partyName?: string;
}) {
  const blank = (): DraftItem => ({ row: crypto.randomUUID(), productId: '', quantity: '', unit: 'KG', boxWeight: '15', unitPrice: '', gainPerBox: '' });
  const [items, setItems] = useState<DraftItem[]>(() => initial ? initial.items.map(original => ({
    row: String(original.id), original, productId: String(original.product_id),
    quantity: String(original.box_count ?? original.quantity), unit: original.box_count ? 'BOX' : 'KG',
    boxWeight: String(original.box_weight_kg ?? original.gain_box_weight_kg ?? original.default_box_weight), unitPrice: String(original.unit_price),
    gainPerBox: Number(original.gain_per_box_kg)>0 ? String(original.gain_per_box_kg) : '',
    lotId: original.lot_id ? String(original.lot_id) : '', suggestedPrice: String(original.suggested_price),
  })) : [blank()]);
  const priorPayment = Number(initial?.document.paid_amount ?? 0);
  const laterPaid = Number(initial?.document.later_paid ?? 0);
  const [paymentMode, setPaymentMode] = useState(initial ? (priorPayment > 0 ? 'partial' : 'none') : 'full');
  const originalParty = initial?.document[sale ? 'customer_id' : 'supplier_id'];
  const [party, setParty] = useState(originalParty ? String(originalParty) : '');
  const [discount, setDiscount] = useState(String(initial?.document.discount_amount ?? 0));
  const subtotal = items.reduce((sum, i) => sum + Math.round((Number(quantityKg(i)) * Number(i.unitPrice) + Number.EPSILON) * 100) / 100, 0);
  const [showExpenses,setShowExpenses] = useState(false);
  const [expenses,setExpenses] = useState(() => purchaseExpenseFields.map(([key,field]) => {
    const rate=initial?.document[`${field}_per_kg`];
    return { perKg:rate!=null, value:String(rate ?? initial?.document[key] ?? '') };
  }));
  const purchasedGrams=items.reduce((sum,item) => sum+BigInt(quantityKg(item).replace('.','') || '0'),0n);
  const expenseCents=expenses.map(({perKg,value}) => {
    if(value!=='' && !/^\d{1,12}(\.\d{1,2})?$/.test(value)) return null;
    const cents=BigInt(Math.round(Number(value || 0)*100));
    return perKg ? (cents*purchasedGrams+500n)/1000n : cents;
  });
  const validExpenses=expenseCents.every(cents => cents!==null);
  const expenseTotal=Number(expenseCents.reduce<bigint>((sum,cents) => sum+(cents ?? 0n),0n))/100;
  const total = Math.round((subtotal - Number(discount || 0) + expenseTotal) * 100) / 100;
  function change(row: string, field: keyof DraftItem, value: string) {
    setItems(previous => previous.map(i => i.row === row ? { ...i, [field]: value } : i));
  }
  const lotTotals = new Map<string,number>();
  if (sale) for (const item of items) {
    if (item.lotId) lotTotals.set(item.lotId,(lotTotals.get(item.lotId) ?? 0)+Number(quantityKg(item)));
  }
  function repeatLot(item: DraftItem) {
    const copy: DraftItem = {...item,row:crypto.randomUUID(),quantity:'',unit:item.unit==='KG'?'BOX':'KG'};
    setItems(previous=>previous.flatMap(line=>line.row===item.row ? [line,copy] : [line]));
  }
  const canSave = total >= laterPaid && (!sale || !!party) && items.every(i => !!i.productId && (sale ? !!i.lotId && !!quantityKg(i) : !!purchaseWeight(i,i.gainPerBox))) && subtotal > 0 && total >= 0 && Number(discount || 0) >= 0 && Number(discount || 0) <= subtotal && validExpenses && total <= 999999999999.99;
  function tradePayload(d: FormData) {
    const fixedAmounts:Record<string,string>={};
    const rates:Record<string,string>={};
    if(!sale) purchaseExpenseFields.forEach(([,field],index) => {
      const {perKg,value}=expenses[index];
      if(perKg) rates[field]=value || '0';
      else if(Number(value)>0) fixedAmounts[field]=value;
    });
    const {freight,...otherExpenses}=fixedAmounts;
    return { partyId: party ? Number(party) : null, items: items.map(i => ({ productId: Number(i.productId), quantity: quantityKg(i), unitPrice: i.unitPrice, lotId:sale?Number(i.lotId):undefined, suggestedPrice:sale?undefined:i.suggestedPrice, boxCount: i.unit === 'BOX' ? i.quantity : undefined, boxWeightKg: i.unit === 'BOX' ? i.boxWeight : undefined,
    gainPerBoxKg: !sale && Number(i.gainPerBox)>0 ? i.gainPerBox : undefined,
    gainBoxWeightKg: !sale && i.unit === 'KG' && Number(i.gainPerBox)>0 ? i.boxWeight : undefined })), discountAmount: sale || Number(discount)>0 ? discount || '0' : undefined, freightAmount: freight,
    purchaseExpenses: Object.keys(otherExpenses).length ? otherExpenses : undefined,
    purchaseExpenseRates: Object.keys(rates).length ? rates : undefined, paidAmount: paymentMode === 'partial' && total > 0 ? text(d, 'paid') : '0', payInFull: paymentMode === 'full', method: text(d, 'method'), dueDate: text(d, 'due') }; }
  return <MutationForm path={path} button={initial ? 'Salvar alterações' : 'Confirmar ' + (sale ? 'venda' : 'compra')}
    valid={canSave} showFooter={!showExpenses} done={done} build={d => initial ? { reason: text(d, 'reason'), trade: tradePayload(d) } : tradePayload(d)}>
    {!sale && <div className="tabs" role="group" aria-label="Seções da compra">
      <button type="button" className={!showExpenses ? 'selected' : ''} aria-pressed={!showExpenses} onClick={() => setShowExpenses(false)}>Compra</button>
      <button type="button" className={showExpenses ? 'selected' : ''} aria-pressed={showExpenses} onClick={() => setShowExpenses(true)}>Despesas de Compra</button>
    </div>}
    {!sale && showExpenses && <>
      <p className="subtle">Peso comprado de todos os itens: <strong>{kg(Number(purchasedGrams)/1000)}</strong>. Esse é o peso usado no cálculo por kg.</p>
      {purchaseExpenseFields.map(([key,,label],index) => {
        const expense=expenses[index];
        const calculated=expenseCents[index];
        function update(patch: Partial<typeof expense>) {
          setExpenses(previous => previous.map((amount,i) => i===index ? {...amount,...patch} : amount));
        }
        return <div className="form-grid" key={key}>
          <Field label={`Cálculo de ${label}`}>
            <select value={expense.perKg ? 'kg' : 'fixed'} onChange={e => update({perKg:e.target.value==='kg'})}>
              <option value="fixed">Valor fixo</option><option value="kg">Por kg</option>
            </select>
          </Field>
          <Field label={label + (expense.perKg ? ' (R$/kg)' : ' (R$)')}
            hint={expense.perKg && calculated!==null ? `Total de ${label} na compra: ${money(Number(calculated)/100)}` : undefined}>
            <input name={key} type="number" min="0" max="999999999999.99" step="0.01" placeholder="0"
              value={expense.value} onChange={e => update({value:e.target.value})} />
          </Field>
        </div>;
      })}
      <div className="trade-total"><span>Total das despesas da compra</span><strong>{money(expenseTotal)}</strong></div>
      <p className="subtle">Essas despesas entram no total da compra e no custo dos lotes.</p>
      <button type="button" className="button secondary" onClick={() => setShowExpenses(false)}>Voltar para Compra</button>
    </>}
    <div hidden={showExpenses} className={showExpenses ? undefined : 'purchase-main-fields'}>
    {initial && <p className="alert info">A correção será registrada hoje. {sale ? 'Apenas a diferença de peso altera o saldo de cada lote.' : 'O sistema recalcula o custo dos lotes, das vendas e dos beneficiamentos relacionados.'}</p>}
    <RemoteSelect<Partner> path={'/api/v1/' + (sale ? 'customers' : 'suppliers') + '?activeOnly=true'} label={sale ? 'Cliente' : 'Fornecedor (opcional)'} name="party" value={party} initialOption={originalParty && partyName ? {id:originalParty,name:partyName} : undefined} onSelect={p => setParty(p ? String(p.id) : '')} required={sale} revision={revision} />
    <div className="form-section-heading"><h3>Itens da {sale ? 'venda' : 'compra'}</h3><button className="text-button" type="button" onClick={() => setItems(i => [...i, blank()])} disabled={items.length >= 100}><Icon name="plus" size={15} />Adicionar item</button></div>
    {sale && <p className="subtle">Use “Repetir lote” para vender em quilos e caixas na mesma venda. Cada linha pode ter seu próprio preço.</p>}
    {items.map((item, index) => { const product = item.product; const original = item.original; return <div className="draft-item" key={item.row}><div className="item-index">{String(index + 1).padStart(2, '0')}</div><div className="item-fields"><RemoteSelect<Product> path="/api/v1/products?activeOnly=true" label="Produto" value={item.productId} initialOption={product ?? (original && {id:original.product_id,name:original.product_name})} revision={revision} autoFirst onSelect={p => setItems(previous => previous.map(i => i.row === item.row ? { ...i, product: p, lotId:"", suggestedPrice:String(p?.suggested_price || ""), productId: p ? String(p.id) : "", boxWeight: String(p?.box_weight_kg || 15), quantity: "", gainPerBox:"", unitPrice: sale ? String(p?.suggested_price || "") : i.unitPrice } : i))} />{sale && item.productId && <LotSelect product={item.productId} revision={revision} value={item.lotId||''}
        originals={initial?.items.filter(line=>line.lot_id && String(line.product_id)===item.productId).map(line=>({
          id:Number(line.lot_id), origin:line.lot_origin ?? 'PREVIOUS', origin_id:line.delivery_id ?? 0,
          quantity:Number(line.quantity), suggested_price:Number(line.suggested_price),
        }))}
        requested={item.lotId ? lotTotals.get(item.lotId) : undefined} onSelect={(lotId,unitPrice)=>setItems(prev=>prev.map(i=>i.row===item.row?{...i,lotId,unitPrice}:i))}/>}
      {!sale && item.productId && <Field label="Venda sugerida do lote (R$/kg)"><input required type="number" min="0.000001" step="0.000001" value={item.suggestedPrice||''} onChange={e=>change(item.row,'suggestedPrice',e.target.value)}/></Field>}
      <QuantityFields value={item} change={patch => setItems(previous => previous.map(i => i.row === item.row ? {...i,...patch} : i))} hint={sale && product ? 'Disponível: ' + kg(product.quantity) : undefined}/>
      {!sale && <PurchaseGainFields item={item} change={(field,value) => change(item.row,field,value)} />}
      <div className="form-grid"><Field label={(sale ? 'Preço' : 'Custo') + ' / kg (R$)'}><input type="number" required min="0.000001" step="0.000001" value={item.unitPrice} onChange={e => change(item.row, 'unitPrice', e.target.value)} /></Field>{item.unit === 'BOX' && Number(item.boxWeight)>0 && <p className="subtle">{sale ? 'Preço' : 'Custo'} por caixa: <strong>{money(Number(item.boxWeight)*Number(item.unitPrice))}</strong></p>}</div>
      {sale && item.lotId && <button className="text-button" type="button" disabled={items.length>=100} onClick={()=>repeatLot(item)}>
        <Icon name="plus" size={15} />Repetir lote
      </button>}
      </div><button type="button" className="icon-button" disabled={items.length === 1} aria-label={'Remover item ' + (index + 1)} onClick={() => setItems(i => i.filter(x => x.row !== item.row))}><Icon name="close" size={17} /></button></div>; })}
    <div className="subtotal-line"><span>Subtotal dos itens</span><strong>{money(subtotal)}</strong></div><Field label="Desconto (R$)" hint="Valor abatido do subtotal dos itens."><input type="number" name="discount" min="0" max={subtotal} step="0.01" value={discount} onChange={e => setDiscount(e.target.value)} required /></Field>
    {!sale && <div className="subtotal-line"><span>Despesas de compra</span><strong>{money(expenseTotal)}</strong></div>}
    {!sale && !validExpenses && <p role="alert" className="alert error">Confira os valores em Despesas de Compra.</p>}
    <div className="trade-total"><span>{sale ? "Total com desconto (estimativa)" : "Total estimado"}</span><strong>{money(total)}</strong></div><div className="form-grid"><Field label="Condição de pagamento"><select value={paymentMode} onChange={e => setPaymentMode(e.target.value)}><option value="full">{sale ? 'Receber' : 'Pagar'} tudo agora</option><option value="partial" disabled={total <= 0}>{sale ? 'Receber' : 'Pagar'} uma parte</option><option value="none" disabled={laterPaid>0}>{sale ? 'Fiado — receber depois' : 'A prazo — pagar depois'}</option></select></Field><MethodField initial={initial?.document.payment_method} /></div>
    {laterPaid>total && <p role="alert" className="alert error">O novo total é menor que as baixas posteriores. Revise os pagamentos no Financeiro antes de salvar.</p>}
    {laterPaid>0 && <p className="alert info">O total inclui {money(laterPaid)} de baixas posteriores. Essas baixas serão reaplicadas com as formas de pagamento originais.</p>}
    <div className="form-grid">{paymentMode === 'partial' && total > 0 && <Field label={(sale ? 'Recebido' : 'Pago') + (laterPaid>0 ? ' no total (R$)' : ' agora (R$)')}><input name="paid" type="number" min={laterPaid || 0.01} max={total} step="0.01" required defaultValue={priorPayment || undefined} /></Field>}<Field label="Vencimento da conta"><input name="due" type="date" required defaultValue={initial?.document.due_date || today()} /></Field></div>{sale && total === 0 && <p className="alert info">Desconto integral: a venda movimenta o estoque e registra o custo, sem gerar cobrança ou recebimento.</p>}<p className="alert info">{sale ? 'Confirmar registra a entrega, baixa o estoque e cria a conta do cliente. O valor não recebido fica em aberto.' : 'O peso recebido entra no estoque. O custo inclui as despesas da compra e considera o desconto.'}</p>
    {initial && <Field label="Motivo da edição"><textarea name="reason" required minLength={5} maxLength={500} rows={2} /></Field>}
    </div>
  </MutationForm>;
}

function PurchaseGainFields({ item, change }: {
  item: DraftItem; change: (field: 'gainPerBox' | 'boxWeight', value: string) => void;
}) {
  const hasGain = Number(item.gainPerBox) > 0;
  const weights = hasGain ? purchaseWeight(item,item.gainPerBox) : undefined;
  return <>
    <Field label="Ganho (kg por caixa)" hint="Peso extra recebido de graça em cada caixa.">
      <input type="number" min="0" max="999999.999" step="0.001" placeholder="0" value={item.gainPerBox}
        onChange={e => change('gainPerBox',e.target.value)}/>
    </Field>
    {hasGain && item.unit === 'KG' && <Field label="Peso da caixa de referência (kg)" hint="Usado para calcular o ganho proporcional quando a compra é em quilos.">
      <input type="number" required min="0.001" max="999999.999" step="0.001" value={item.boxWeight}
        onChange={e => change('boxWeight',e.target.value)}/>
    </Field>}
    {weights ? <p className="alert info" role="status">Ganho total de {kg(weights.gain)} · Entrada no estoque de <strong>{kg(weights.received)}</strong></p>
      : hasGain && quantityKg(item) && <p className="alert error" role="alert">Confira o ganho por caixa e o peso total recebido.</p>}
  </>;
}

export function StockPage({ revision, saved }: { revision: number; saved: () => void }) {
  const movements = usePagedResource<Movement>('/api/v1/stock/movements', revision); const [loss, setLoss] = useState(false);
  const stock = usePagedResource<Product>('/api/v1/products', revision, 10); const products = stock.items; const [lossProduct, setLossProduct] = useState('');
  const [lossLot,setLossLot]=useState("");
  const [lossQuantity,setLossQuantity]=useState<QuantityDraft>({quantity:'',unit:'KG',boxWeight:'15'});
  const [boxProduct,setBoxProduct]=useState<Product | null>(null);
  const closeLoss = useReplacementForm('LOSS',setLoss);
  return <><div className="toolbar"><SearchBox label="Buscar estoque" value={stock.query} change={stock.setQuery} placeholder="Buscar por produto ou código" /><button className="button secondary" onClick={() => setLoss(true)}>Registrar perda</button></div><Status loading={stock.loading} error={stock.error} /><div className="stock-grid">{products.map(p => <article className="stock-card" key={p.id}><div className="stock-card-heading"><Icon name="box" /><strong>{p.name}</strong><span className={'badge ' + (Number(p.quantity) <= Number(p.minimum_stock) ? 'amber' : 'green')}>{Number(p.quantity) <= Number(p.minimum_stock) ? 'Estoque baixo' : 'Disponível'}</span></div><div className="stock-number">{kg(p.quantity)}</div><p className="subtle">{boxEquivalent(p.quantity,p.box_weight_kg)} · caixa de {kg(p.box_weight_kg)}</p><button className="text-button" onClick={()=>setBoxProduct(p)}>Alterar peso da caixa</button><StockLots product={p.id} revision={revision}/><div className="stock-details"><span>Valor em estoque <strong>{money(p.stock_value)}</strong></span><span>Custo médio / kg <strong>{money(p.average_cost)}</strong></span><span>Mínimo configurado <strong>{kg(p.minimum_stock)}</strong></span></div></article>)}</div><Pager label="Produtos em estoque" data={stock.data} loading={stock.loading} changePage={stock.setPage} changeSize={stock.setSize} /><Status loading={movements.loading} error={movements.error} /><Panel title="Movimentações de estoque" hint={`${movements.data?.total || 0} movimentos encontrados`} action={<SearchBox label="Buscar movimentos" value={movements.query} change={movements.setQuery} placeholder="Buscar por produto ou motivo" />}>{!movements.items.length ? <Empty /> : <div className="table-wrap"><table><thead><tr><th>Data / produto</th><th>Movimento</th><th>Quantidade</th><th>Valor de custo</th><th>Origem</th></tr></thead><tbody>{movements.items.map(m => <tr key={m.event_key || m.id}><td><strong>{m.product_name}</strong><small>{date(m.occurred_at)}</small></td><td><span className={'badge ' + (m.type === 'PURCHASE' ? 'green' : m.type === 'LOSS' ? 'amber' : 'blue')}>{m.correction_id ? 'Estorno' : { PURCHASE: 'Compra', SALE: 'Venda', LOSS: 'Perda', OPENING: 'Saldo inicial', PROCESS: 'Beneficiamento' }[m.type]}</span></td><td className={Number(m.quantity_delta) < 0 ? 'text-warn' : 'text-green'}>{Number(m.quantity_delta) > 0 ? '+' : ''}{kg(m.quantity_delta)}</td><td>{money(m.value_delta)}</td><td>{m.reason || 'Lançamento confirmado'}<small>por {m.created_by}</small>{m.type === "LOSS" && !m.correction_id && <CorrectionAction kind="LOSS" id={m.id} cancelled={!!m.cancelled_by_correction} />}</td></tr>)}</tbody></table></div>}<Pager label="Movimentos de estoque" data={movements.data} loading={movements.loading} changePage={movements.setPage} changeSize={movements.setSize} /></Panel>{boxProduct && <Modal title="Peso da caixa" close={()=>setBoxProduct(null)}><BoxWeightForm product={boxProduct} done={()=>{setBoxProduct(null);saved();}}/></Modal>}{loss && <Modal title="Registrar perda de estoque" close={closeLoss}><MutationForm path="/api/v1/stock/losses" button="Confirmar perda" valid={!!quantityKg(lossQuantity)} done={() => { setLoss(false); setLossProduct(''); setLossQuantity({quantity:'',unit:'KG',boxWeight:'15'}); saved(); }} build={d => ({ productId: Number(text(d, 'product')), lotId:Number(lossLot), quantity: quantityKg(lossQuantity), reason: text(d, 'reason') })}><RemoteSelect<Product> path="/api/v1/products?activeOnly=true&inStockOnly=true" label="Produto" name="product" value={lossProduct} onSelect={p => {setLossLot("");setLossProduct(p ? String(p.id) : "");setLossQuantity({quantity:"",unit:"KG",boxWeight:String(p?.box_weight_kg || 15)});}} autoFirst revision={revision} optionLabel={p => p.name + " · " + kg(p.quantity)} />{lossProduct && <LotSelect product={lossProduct} revision={revision} value={lossLot} onSelect={setLossLot}/>}<QuantityFields value={lossQuantity} change={patch=>setLossQuantity(q=>({...q,...patch}))} label="Quantidade perdida"/><Field label="Motivo"><textarea name="reason" required maxLength={250} rows={3} placeholder="Ex.: descarte por conservação" /></Field><p className="alert info">A perda reduz o estoque e seu custo será considerado no resultado gerencial.</p></MutationForm></Modal>}</>;
}

export function ExpensesPage({ revision, saved }: { revision: number; saved: () => void }) {
  const [fixed,setFixed] = useState(false);
  const [addingRule,setAddingRule] = useState(false);
  const expenses = usePagedResource<Expense>('/api/v1/expenses?kind='+ (fixed ? 'FIXED' : 'VARIABLE'), revision); const [creating, setCreating] = useState(false);
  const closeExpense = useReplacementForm('EXPENSE',setCreating);
  return <><div className="toolbar" aria-label="Tipo de despesa">
    <button className={'button '+(!fixed?'primary':'')} aria-pressed={!fixed} onClick={() => setFixed(false)}>Despesas variáveis</button>
    <button className={'button '+(fixed?'primary':'')} aria-pressed={fixed} onClick={() => setFixed(true)}>Despesas fixas</button>
  </div>{fixed && <FixedRules revision={revision} saved={saved} />}
  <div className="toolbar"><SearchBox label="Buscar despesas" value={expenses.query} change={expenses.setQuery} placeholder="Buscar por descrição, categoria ou número" /><button className="button primary" onClick={() => fixed ? setAddingRule(true) : setCreating(true)}><Icon name="plus" />{fixed ? 'Nova despesa fixa' : 'Nova despesa'}</button></div><Status loading={expenses.loading} error={expenses.error} /><Panel title={fixed ? "Mensalidades lançadas" : "Despesas variáveis"} hint={`${expenses.data?.total || 0} despesas encontradas`}>{!expenses.items.length ? <Empty /> : <div className="table-wrap"><table><thead><tr><th>Descrição</th><th>Categoria</th><th>Data</th><th>Valor</th></tr></thead><tbody>{expenses.items.map(e => <tr key={e.id}><td><strong>{e.description}</strong><small>#{e.id}</small></td><td>{e.category}</td><td>{date(e.occurred_at)}</td><td>{money(e.total)}{e.correction_id && <small>Cancelada</small>}<CorrectionAction kind="EXPENSE" id={e.id} cancelled={!!e.correction_id} /></td></tr>)}</tbody></table></div>}<Pager label="Despesas" data={expenses.data} loading={expenses.loading} changePage={expenses.setPage} changeSize={expenses.setSize} /></Panel>{addingRule && <Modal title="Nova despesa fixa" close={() => setAddingRule(false)}>
    <MutationForm path="/api/v1/fixed-expenses" button="Agendar despesa" done={() => { setAddingRule(false); saved(); }}
      build={d => ({ description:text(d,'description'), category:text(d,'category'), amount:text(d,'amount'), firstDue:text(d,'due') })}>
      <Field label="Descrição"><input name="description" required maxLength={250} placeholder="Ex.: aluguel do galpão" /></Field>
      <Field label="Categoria"><input name="category" required maxLength={80} placeholder="Ex.: Aluguel" /></Field>
      <Field label="Valor mensal (R$)"><input type="number" name="amount" required min="0.01" step="0.01" /></Field>
      <Field label="Primeiro vencimento"><input type="date" name="due" required min={today()} defaultValue={today()} /></Field>
      <p className="alert info">A cada mês, a despesa entra no Financeiro como conta a pagar. Se o mês for mais curto, o vencimento cai no último dia. Se o sistema estiver fora do ar ou o dia estiver fechado, o lançamento entra no próximo dia disponível.</p>
    </MutationForm></Modal>}{creating && <Modal title="Nova despesa" close={closeExpense}><MutationForm path="/api/v1/expenses" button="Registrar despesa" done={() => { setCreating(false); saved(); }} build={d => ({ description: text(d, 'description'), category: text(d, 'category'), amount: text(d, 'amount'), paidAmount: text(d, 'paid'), method: text(d, 'method'), dueDate: text(d, 'due') })}><Field label="Descrição"><input name="description" required maxLength={250} placeholder="Ex.: compra de gelo" /></Field><Field label="Categoria"><select name="category">{['Gelo e conservação', 'Transporte', 'Embalagens', 'Energia', 'Aluguel', 'Taxas e impostos', 'Outros'].map(c => <option key={c}>{c}</option>)}</select></Field><div className="form-grid"><Field label="Valor total (R$)"><input name="amount" type="number" required min="0.01" step="0.01" /></Field><Field label="Pago agora (R$)"><input name="paid" type="number" required min="0" step="0.01" defaultValue="0" /></Field></div><div className="form-grid"><MethodField /><Field label="Vencimento"><input name="due" type="date" required defaultValue={today()} /></Field></div><p className="alert info">A despesa compõe o resultado na data do registro. O restante a pagar aparece no Financeiro.</p></MutationForm></Modal>}</>;
}

function FixedRules({revision,saved}:{revision:number; saved:()=>void}) {
  const rules=usePagedResource<{id:number;description:string;amount:number;next_due:string}>('/api/v1/fixed-expenses',revision);
  const [ending,setEnding]=useState<{id:number;description:string}>();
  return <Panel title="Agendamentos mensais">
    <Status loading={rules.loading} error={rules.error} />
    {rules.items.length ? <div className="table-wrap"><table><thead><tr><th>Despesa</th><th>Valor mensal</th><th>Próximo vencimento</th><th></th></tr></thead>
      <tbody>{rules.items.map(rule => <tr key={rule.id}><td>{rule.description}</td><td>{money(rule.amount)}</td><td>{rule.next_due.split('-').reverse().join('/')}</td>
        <td><button className="button" onClick={() => setEnding(rule)}>Encerrar</button></td></tr>)}</tbody></table></div> : <p>Nenhuma despesa fixa agendada.</p>}
    <Pager label="Agendamentos" data={rules.data} loading={rules.loading} changePage={rules.setPage} changeSize={rules.setSize} />
    {ending && <Modal title="Encerrar agendamento" close={() => setEnding(undefined)}><MutationForm path={'/api/v1/fixed-expenses/'+ending.id+'/stop'}
      button="Encerrar agendamento" build={() => ({})} done={() => {setEnding(undefined);saved();}}>
      <p>Encerrar os lançamentos mensais de {ending.description}? As despesas já lançadas continuam no histórico.</p>
    </MutationForm></Modal>}
  </Panel>;
}
