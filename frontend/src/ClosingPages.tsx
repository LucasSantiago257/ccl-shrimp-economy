import { useContext, useState } from 'react';
import type { Closure, ClosingDetail, SnapshotRecord } from './types';
import { ClosedDayContext, Empty, Field, Modal, MutationForm, Panel, Status, date, kg, money, text, today, useResource } from './ui';
import { Pager, SearchBox, StockPositionTable, useArrayPage, usePagedResource } from './Pagination';

const timestamp = (value: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Bahia', dateStyle: 'short', timeStyle: 'medium' }).format(new Date(value.endsWith('Z') ? value : value + 'Z'));

export function ClosingsPanel({ from, to, revision, saved }: { from: string; to: string; revision: number; saved: () => void }) {
  const list = usePagedResource<Closure>('/api/v1/closings', revision);
  const [closing, setClosing] = useState<{ from: string; to: string } | null>(null);
  const [reopening, setReopening] = useState<Closure | null>(null);
  const [view, setView] = useState<number | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const open = (start: string, end: string) => { setConfirmed(false); setClosing({ from: start, to: end }); };
  const closedToday = useContext(ClosedDayContext);
  return <><Panel title="Fechamentos preservados" hint="Fechamento automático às 23h59, no horário da Bahia. Períodos reabertos ficam disponíveis para novo fechamento manual." action={<div className="closing-actions"><button className="button secondary small" disabled={from > to || to > today()} onClick={() => open(from, to)}>Fechar intervalo selecionado</button><button className="button primary small" disabled={closedToday || list.loading || !!list.error} onClick={() => open(today(), today())}>{closedToday ? 'Hoje já está fechado' : 'Fechar dia de hoje'}</button></div>}>
    <div className="closing-search"><SearchBox label="Buscar fechamentos" value={list.query} change={list.setQuery} placeholder="Buscar por data, responsável ou observação" /></div><Status loading={list.loading} error={list.error} />
    {!list.loading && !list.items.length ? <Empty text="Nenhum período fechado ainda." /> : !!list.items.length && <div className="table-wrap"><table><thead><tr><th>Período</th><th>Fechado em</th><th>Responsável</th><th>Situação</th><th>Ações</th></tr></thead><tbody>{list.items.map(c => <tr key={c.id}><td><strong>{date(c.date_from)} a {date(c.date_to)}</strong><small>Fechamento #{c.id}</small></td><td>{timestamp(c.closed_at)}</td><td>{c.closed_by}</td>
      <td>{c.reopened_at ? <><span className="badge amber">Reaberto</span><small>{timestamp(c.reopened_at)} · {c.reopened_by}</small></>
        : <span className="badge green">Fechado</span>}</td>
      <td><button className="text-button" onClick={() => setView(c.id)}>Ver snapshot</button><a className="text-button" href={`/api/v1/closings/${c.id}/snapshot`}>CSV completo (auditoria)</a>
      {!c.reopened_at && <button className="text-button" onClick={() => setReopening(c)}>Reabrir período</button>}</td></tr>)}</tbody></table></div>}
  <Pager label="Fechamentos" data={list.data} loading={list.loading} changePage={list.setPage} changeSize={list.setSize} /></Panel>
  {closing && <Modal title="Confirmar fechamento do período" close={() => setClosing(null)}><MutationForm path="/api/v1/closings" button="Fechar e preservar snapshot" valid={confirmed} done={() => { setClosing(null); saved(); }} build={d => ({ ...closing, note: text(d, 'note') })}><div className="payment-summary"><span>Período que será fechado</span><strong>{date(closing.from)} a {date(closing.to)}</strong><small>America/Bahia · todos os lançamentos da empresa</small></div><p className="alert info">O fechamento bloqueia os lançamentos do dia até o próximo dia aberto ou até você reabrir o período.</p><Field label="Observação do fechamento (opcional)"><textarea name="note" maxLength={500} rows={3} /></Field><label className="checkbox"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} required />Conferi os registros e quero fechar este período.</label></MutationForm></Modal>}
  {reopening && <Modal title="Reabrir período" close={() => setReopening(null)}>
    <MutationForm path={`/api/v1/closings/${reopening.id}/reopen`} button="Confirmar reabertura"
      done={() => { setReopening(null); saved(); }} build={d => ({ reason:text(d,'reason') })}>
      <p>Reabrir o período de <strong>{date(reopening.date_from)} a {date(reopening.date_to)}</strong>?</p>
      <p className="alert info">O snapshot original fica no histórico. O período poderá ser fechado novamente. Os lançamentos feitos pelo sistema usam a data do dia.</p>
      <Field label="Motivo da reabertura"><textarea name="reason" required minLength={5} maxLength={500} rows={3} /></Field>
    </MutationForm>
  </Modal>}
  {view !== null && <Modal title={`Snapshot do fechamento #${view}`} close={() => setView(null)}><SnapshotView id={view} /></Modal>}</>;
}

const columns: Record<string, string> = { purchase_expenses_total: "Despesas de compra", broker_amount: "Corretor", comb_amount: "Comb.", ice_amount: "Gelo", driver_amount: "Motorista", invoice_amount: "Nota", box_amount: "Caixa", freight_amount: "Frete", acquisition_cost: "Custo no estoque", gain_per_box_kg: "Ganho / caixa", gain_kg: "Ganho total", source_name:'Origem', input_kg:'Peso consumido', target_name:'Produto obtido', output_kg:'Peso obtido', transferred_cost:'Custo transferido', opening_id:'Implantação', cash_amount:'Dinheiro inicial', note:'Observação', unit_cost:'Custo inicial / kg', total_cost:'Valor inicial do estoque', original_amount: 'Valor original', kind: 'Tipo', source_id: 'Registro original / substituto', created_by: 'Responsável', correction_id: 'Correção', movement_id: 'Movimento original', id: 'ID', customer_name: 'Cliente', supplier_name: 'Fornecedor', party_name: 'Pessoa / origem', product_name: 'Produto', gross_total: 'Subtotal', discount_amount: 'Desconto', total: 'Total', cost_total: 'Custo aplicado', quantity: 'Quantidade', unit_price: 'Preço / kg', occurred_at: 'Data do registro', sale_id: 'Venda', purchase_id: 'Compra', amount: 'Valor', paid: 'Baixado até o fim', outstanding: 'Em aberto no fim', direction: 'Movimento', method: 'Forma', title_id: 'Conta', settlement_id: 'Pagamento', category: 'Categoria', description: 'Descrição', type: 'Tipo', quantity_delta: 'Variação kg', value_delta: 'Variação de custo', reason: 'Motivo', nature: 'Natureza', due_date: 'Vencimento' };
const sections: [string, string, string[]][] = [
  ['processing_batches', 'Beneficiamentos', ['id', 'source_name', 'input_kg', 'target_name', 'output_kg', 'transferred_cost', 'occurred_at']],
  ['opening_balances','Implantação dos saldos',['id','cash_amount','note','created_by','occurred_at']],
  ['opening_stock','Estoque inicial',['opening_id','product_name','quantity','unit_cost','total_cost']],
  ['opening_reversals','Estornos da implantação',['opening_id','reason','created_by','occurred_at']],
  ['corrections', 'Correções do período', ['id','kind','source_id','original_amount','reason','created_by','occurred_at']],
  ['financial_adjustments', 'Estornos financeiros', ['id','settlement_id','direction','amount','reason','occurred_at']],
  ['allocation_reversals', 'Estornos automáticos de pagamentos', ['id','correction_id','settlement_id','title_id','amount','occurred_at']],
  ['correction_stock', 'Estornos de estoque', ['id','correction_id','movement_id']],
  ['correction_replacements', 'Lançamentos substitutos', ['correction_id','kind','source_id','created_by','occurred_at']],
  ['sales', 'Vendas', ['id', 'customer_name', 'gross_total', 'discount_amount', 'total', 'cost_total', 'occurred_at']],
  ['sale_items', 'Itens das vendas', ['sale_id', 'product_name', 'quantity', 'unit_price', 'total', 'cost_total']],
  ['purchases', 'Compras', ['id', 'supplier_name', 'gross_total', 'discount_amount', 'purchase_expenses_total', 'freight_amount', 'broker_amount', 'comb_amount', 'ice_amount', 'driver_amount', 'invoice_amount', 'box_amount', 'total', 'occurred_at']],
  ['purchase_items', 'Itens das compras', ['purchase_id', 'product_name', 'quantity', 'gain_per_box_kg', 'gain_kg', 'unit_price', 'total', 'acquisition_cost']],
  ['expenses', 'Despesas', ['id', 'description', 'category', 'total', 'occurred_at']],
  ['settlements', 'Recebimentos e pagamentos', ['id', 'direction', 'method', 'amount', 'occurred_at']],
  ['settlement_allocations', 'Vínculos dos pagamentos', ['settlement_id', 'title_id', 'amount']],
  ['stock_movements', 'Movimentos do estoque', ['id', 'product_name', 'type', 'quantity_delta', 'value_delta', 'reason', 'occurred_at']],
  ['titles', 'Posição das contas na data final', ['id', 'party_name', 'nature', 'amount', 'paid', 'outstanding', 'due_date', 'correction_id']],
];
const metricNames: Record<string, string> = { initial_cash:'Saldo inicial importado no período', gross_revenue: 'Subtotal das vendas', discounts: 'Descontos concedidos', revenue: 'Vendas líquidas', cost_of_goods: 'Custo das mercadorias vendidas', gross_profit: 'Lucro bruto', operating_result: 'Resultado gerencial', purchases: 'Compras', expenses: 'Despesas', losses: 'Custo das perdas', received: 'Recebimentos', paid: 'Pagamentos', cash_flow: 'Movimento líquido de caixa', opening_cash: 'Saldo anterior dos lançamentos', closing_cash: 'Saldo final dos lançamentos', receivables: 'Vendas a receber', payables: 'Total a pagar', purchase_payables: 'Compras a pagar', purchased_kg: 'Kg comprados', sold_kg: 'Kg vendidos', lost_kg: 'Kg perdidos' };
function cell(row: SnapshotRecord, key: string) {
  const value = row[key]; if (value == null) return '—';
  if (key === 'occurred_at') return timestamp(String(value));
  if (key === 'due_date') return date(String(value));
  if (['quantity', 'quantity_delta', 'input_kg', 'output_kg', 'sold_kg', 'remaining_kg', 'gain_per_box_kg', 'gain_kg'].includes(key)) return kg(value);
  if (key === 'transferred_cost') return money(value);
  if ((key === 'type' || key === 'kind') && value === 'PROCESS') return 'Beneficiamento';
  if (['cash_amount', 'total_cost', 'unit_cost', 'original_amount', 'gross_total', 'discount_amount', 'purchase_expenses_total', 'freight_amount', 'broker_amount', 'comb_amount', 'ice_amount', 'driver_amount', 'invoice_amount', 'box_amount', 'acquisition_cost', 'total', 'cost_total', 'unit_price', 'value_delta', 'amount', 'paid', 'outstanding'].includes(key)) return money(value);
  const names: Record<string, string> = { RECEIVABLE: 'A receber', PAYABLE: 'A pagar', IN: 'Recebimento', OUT: 'Pagamento', CASH: 'Dinheiro', PIX: 'Pix', CARD: 'Cartão', TRANSFER: 'Transferência', SALE: 'Venda', PURCHASE: 'Compra', LOSS: 'Perda', OPENING:'Saldo inicial' };
  return names[String(value)] || String(value);
}
export function ClosingLots({ rows }: { rows: SnapshotRecord[] }) {
  const list = useArrayPage(rows);
  if (!rows.length) return <p className="subtle">Nenhum lote movimentado ou com saldo no período.</p>;
  const table = (items: SnapshotRecord[]) => <div className="table-wrap"><table>
    <thead><tr><th>Produto</th><th>Lote</th><th>Vendido no período</th><th>Saldo final</th></tr></thead>
    <tbody>{items.map(row => <tr key={row.lot_id}>
      <td>{row.product_name}</td>
      <td>{row.lot_origin === 'PURCHASE' ? 'Entrega #' + row.lot_document
        : row.lot_origin === 'PROCESS' ? 'Beneficiamento #' + row.lot_document
        : row.lot_origin === 'OPENING' ? 'Saldo inicial' : 'Saldo anterior'}
        {row.received_at && <small>{date(String(row.received_at))}</small>}
      </td>
      <td>{cell(row, 'sold_kg')}</td><td>{cell(row, 'remaining_kg')}</td>
    </tr>)}</tbody>
  </table></div>;
  return <><div className="screen-only">{table(list.items)}
    <Pager label="Lotes do fechamento" data={list.data} changePage={list.setPage} />
  </div><div className="print-only">{table(rows)}</div></>;
}

function SnapshotView({ id }: { id: number }) {
  const result = useResource<ClosingDetail>(`/api/v1/closings/${id}`, 0);
  if (!result.data) return <Status loading={result.loading} error={result.error} />;
  const { metadata: c, snapshot } = result.data;
  return <div className="snapshot-content"><div className="snapshot-metadata"><span className="badge green">Snapshot preservado · integridade conferida</span><h3>{date(c.date_from)} a {date(c.date_to)}</h3><p>Fechado em {timestamp(c.closed_at)} por <strong>{c.closed_by}</strong> · {c.timezone}</p>{c.note && <p>{c.note}</p>}{c.reopened_at && <p>Reaberto em {timestamp(c.reopened_at)} por <strong>{c.reopened_by}</strong>. {c.reopen_reason}</p>}<label>SHA-256<code>{c.snapshot_sha256}</code></label><a className="button secondary" href={`/api/v1/closings/${id}/snapshot`}>Baixar snapshot completo em CSV</a><p className="subtle">Os dados abaixo foram salvos no fechamento e não são recalculados a partir dos cadastros atuais. Para extrair um mês ou ano em um arquivo leve, use Exportar resumo CSV na tela Fechamento.</p></div>
    <h3 className="section-title">Totais preservados</h3><div className="table-wrap"><table className="report-table"><thead><tr><th>Indicador</th><th>Valor</th></tr></thead><tbody>{Object.entries(metricNames).filter(([key]) => snapshot.report.metrics[key] !== undefined).map(([key, label]) => <tr key={key}><td>{label}</td><td>{key.endsWith('_kg') ? kg(snapshot.report.metrics[key]) : money(snapshot.report.metrics[key])}</td></tr>)}</tbody></table></div>
    <h3 className="section-title">Estoque preservado</h3><StockPositionTable rows={snapshot.report.stock} label="Estoque do snapshot" />
    <h3 className="section-title">Estoque por lote</h3>
    {snapshot.records.stock_lots ? <ClosingLots rows={snapshot.records.stock_lots} />
      : <p className="subtle">Este snapshot foi salvo antes da inclusão do detalhamento por lote. Consulte o mesmo período na tela Fechamento.</p>}
    <div className="snapshot-sections">{sections.map(([key, title, fields]) => <details key={key}><summary>{title}<span>{(snapshot.records[key] || []).length} registros</span></summary><SnapshotRecords title={title} rows={snapshot.records[key] || []} fields={fields} /></details>)}</div>
  </div>;
}

function SnapshotRecords({ title, rows, fields }: { title: string; rows: SnapshotRecord[]; fields: string[] }) {
  const list = useArrayPage(rows);
  return !rows.length ? <p className="subtle">Nenhum registro neste período.</p> : <><div className="table-wrap"><table><thead><tr>{fields.map(f => <th key={f}>{f === "total" && title === "Vendas" ? "Total líquido" : f === "total" && title === "Itens das vendas" ? "Subtotal do item" : columns[f]}</th>)}</tr></thead><tbody>{list.items.map((row, i) => <tr key={i}>{fields.map(f => <td key={f}>{cell(row, f)}</td>)}</tr>)}</tbody></table></div><Pager label={'Snapshot: ' + title} data={list.data} changePage={list.setPage} /></>;
}
