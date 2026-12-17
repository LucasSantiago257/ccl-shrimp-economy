import { SaleItemsButton } from './SaleDetails';
import { CorrectionAction } from './Corrections';
import * as api from './api';
import { useState } from 'react';
import { ClosingLots, ClosingsPanel } from './ClosingPages';
import { Pager, SearchBox, StockPositionTable, usePagedResource } from './Pagination';
import type { Num, Page, Partner, Product, Report, Settlement, SnapshotRecord, Title } from './types';
import { Empty, Field, Icon, MethodField, Modal, MutationForm, Panel, Status, date, kg, methods, money, text, today, useResource } from './ui';

function PaymentModal({ title, close, saved }: { title: Title; close: () => void; saved: () => void }) {
  const receiving = title.nature === 'RECEIVABLE';
  return <Modal title={(receiving ? 'Receber de ' : 'Pagar · ') + title.party_name} close={close}><MutationForm path="/api/v1/settlements" button={receiving ? 'Confirmar recebimento' : 'Confirmar pagamento'} done={() => { close(); saved(); }} build={d => ({ method: text(d, 'method'), allocations: [{ titleId: title.id, amount: text(d, 'amount') }] })}><div className="payment-summary"><span>Conta #{title.id}</span><strong>{money(title.outstanding)}</strong><small>Valor em aberto · vencimento {date(title.due_date)}</small></div><Field label={(receiving ? 'Receber' : 'Pagar') + ' agora (R$)'} hint="Você pode informar apenas uma parte do valor em aberto."><input name="amount" type="number" required min="0.01" max={Number(title.outstanding)} step="0.01" defaultValue={Number(title.outstanding).toFixed(2)} autoFocus /></Field><MethodField /><p className="alert info">O lançamento será registrado com a data de hoje e vinculado a esta conta.</p></MutationForm></Modal>;
}

function TitlesTable({ titles, pay, showIssuedDate = false }: { titles: Title[]; pay: (title: Title) => void; showIssuedDate?: boolean }) {
  return !titles.length ? <Empty text="Nenhuma conta encontrada." /> : <div className="table-wrap"><table><thead><tr><th>Pessoa / origem</th><th>Vencimento</th><th>Total</th><th>Em aberto</th><th>Situação</th><th /></tr></thead><tbody>{titles.map(t => { const pending = Number(t.outstanding) > 0; const late = pending && t.due_date < today(); return <tr key={t.id}><td><strong>{t.party_name}</strong><small>Conta #{t.id} · {t.sale_id ? 'Venda #' + t.sale_id : t.purchase_id ? 'Compra #' + t.purchase_id : t.opening_id ? 'Saldo inicial #' + t.opening_id : 'Despesa #' + t.expense_id}</small>{showIssuedDate && t.issued_at && <small>Lançada em {date(t.issued_at)}</small>}
      {t.sale_id != null && <SaleItemsButton id={t.sale_id} customer={t.party_name} />}
    </td><td>{date(t.due_date)}</td><td>{money(t.amount)}<small>Baixado: {money(t.paid)}</small></td><td><strong className={pending ? 'text-warn' : 'text-green'}>{money(t.outstanding)}</strong></td><td><span className={'badge ' + (!pending ? 'green' : late ? 'amber' : 'blue')}>{t.cancelled_at ? 'Cancelada' : !pending ? 'Quitada' : late ? 'Vencida' : Number(t.paid) > 0 ? 'Parcial' : 'Em aberto'}</span></td><td>{pending && <button className="text-button" onClick={() => pay(t)}>{t.nature === 'RECEIVABLE' ? 'Receber' : 'Pagar'}</button>}</td></tr>; })}</tbody></table></div>;
}

export function FinancePage({ revision, saved }: { revision: number; saved: () => void }) {
  const [nature, setNature] = useState('RECEIVABLE'); const [onlyOpen, setOnlyOpen] = useState(true); const [payment, setPayment] = useState<Title | null>(null);
  const titles = usePagedResource<Title>('/api/v1/titles?nature=' + nature + '&openOnly=' + onlyOpen, revision); const settlements = usePagedResource<Settlement>('/api/v1/settlements', revision);
  const shown = titles.items;
  return <><div className="toolbar"><div className="tabs" role="group" aria-label="Natureza das contas"><button className={nature === 'RECEIVABLE' ? 'selected' : ''} onClick={() => setNature('RECEIVABLE')}>A receber</button><button className={nature === 'PAYABLE' ? 'selected' : ''} onClick={() => setNature('PAYABLE')}>A pagar</button></div><label className="checkbox"><input type="checkbox" checked={onlyOpen} onChange={e => setOnlyOpen(e.target.checked)} />Somente em aberto</label></div><Status loading={titles.loading} error={titles.error} /><Panel title={nature === 'RECEIVABLE' ? 'Contas dos clientes' : 'Compromissos da empresa'} hint={`${titles.data?.total || 0} contas · Em aberto: ${money(titles.data?.summary.outstanding || 0)}`} action={<SearchBox label="Buscar contas" value={titles.query} change={titles.setQuery} placeholder="Buscar por pessoa, origem ou número" />}><TitlesTable titles={shown} pay={setPayment} /><Pager label="Contas financeiras" data={titles.data} loading={titles.loading} changePage={titles.setPage} changeSize={titles.setSize} /></Panel><Panel title="Últimos recebimentos e pagamentos" hint={`${settlements.data?.total || 0} movimentos encontrados`} action={<SearchBox label="Buscar pagamentos" value={settlements.query} change={settlements.setQuery} placeholder="Buscar por pessoa ou número" />}><Status loading={settlements.loading} error={settlements.error} /><SettlementsTable records={settlements.items} /><Pager label="Pagamentos" data={settlements.data} loading={settlements.loading} changePage={settlements.setPage} changeSize={settlements.setSize} /></Panel>{payment && <PaymentModal title={payment} close={() => setPayment(null)} saved={saved} />}</>;
}

interface PendingCustomer {
  id: number;
  name: string;
  pending_count: number;
  next_due: string;
  outstanding: Num;
  overdue: Num;
}

export function PendingFinancePage({ revision, saved }: { revision: number; saved: () => void }) {
  const list = usePagedResource<PendingCustomer>('/api/v1/finance/pending-customers', revision);
  const [customer, setCustomer] = useState<PendingCustomer | null>(null);
  if (customer) return <PendingCustomerDetail customer={customer} revision={revision} saved={saved}
    back={() => setCustomer(null)} />;

  return <>
    <div className="toolbar">
      <SearchBox label="Buscar cliente com fiado" value={list.query} change={list.setQuery} placeholder="Buscar pelo nome do cliente" />
    </div>
    <Status loading={list.loading} error={list.error} />
    {list.data && <div className="kpi-grid">
      <Kpi label="Clientes com pendência" value={String(list.data.total)} />
      <Kpi label="Total em aberto" value={money(list.data.summary.outstanding)} />
      <Kpi label="Total vencido" value={money(list.data.summary.overdue)} hint="Vencimentos anteriores a hoje" />
    </div>}
    <Panel title="Clientes com fiado pendente">
      {list.items.length ? <div className="table-wrap"><table>
        <thead><tr><th>Cliente</th><th>Em aberto</th><th>Vencimento mais antigo</th><th>Contas em aberto</th><th>Vencido</th></tr></thead>
        <tbody>{list.items.map(row => <tr key={row.id}>
          <td><button type="button" className="text-button" onClick={() => setCustomer(row)}>{row.name}</button></td>
          <td><strong>{money(row.outstanding)}</strong></td><td>{date(row.next_due)}</td>
          <td>{row.pending_count}</td><td>{money(row.overdue)}</td>
        </tr>)}</tbody>
      </table></div> : !list.loading && !list.error && <Empty text={list.query ? 'Nenhum cliente encontrado nessa busca.' : 'Nenhum cliente com fiado pendente.'} />}
      <Pager label="Clientes com pendência" data={list.data} loading={list.loading} changePage={list.setPage} changeSize={list.setSize} />
    </Panel>
  </>;
}

function PendingCustomerDetail({ customer, revision, saved, back }: {
  customer: PendingCustomer; revision: number; saved: () => void; back: () => void;
}) {
  const [payment, setPayment] = useState<Title | null>(null);
  const titles = usePagedResource<Title>(`/api/v1/titles?nature=RECEIVABLE&customerId=${customer.id}&openOnly=true`, revision);

  return <>
    <div className="toolbar"><button type="button" className="button secondary" onClick={back}>Voltar aos clientes</button></div>
    <Status loading={titles.loading} error={titles.error} />
    <Panel title={customer.name} hint={titles.data ? `${titles.data.total} contas em aberto · ${money(titles.data.summary.outstanding)} a receber` : undefined}>
      <h3 className="section-title">Compras fiadas em aberto</h3>
      {!titles.loading && !titles.error && <TitlesTable titles={titles.items} pay={setPayment} showIssuedDate />}
      <Pager label="Compras fiadas" data={titles.data} loading={titles.loading} changePage={titles.setPage} changeSize={titles.setSize} />
    </Panel>
    {payment && <PaymentModal title={payment} close={() => setPayment(null)} saved={saved} />}
  </>;
}

function SettlementsTable({ records }: { records: Settlement[] }) {
  return !records.length ? <Empty text="Nenhum pagamento registrado." /> : <div className="table-wrap"><table><thead><tr><th>Data</th><th>Movimento</th><th>Forma</th><th>Valor</th><th>Contas vinculadas</th></tr></thead><tbody>{records.map(s => <tr key={s.id}><td>{date(s.occurred_at)}<small>#{s.id}</small></td><td><span className={'badge ' + (s.direction === 'IN' ? 'green' : 'gray')}>{s.direction === 'IN' ? 'Recebimento' : 'Pagamento'}</span></td><td>{methods[s.method as keyof typeof methods] || s.method}</td><td>{money(s.remaining_amount ?? s.amount)}</td><td><small>{s.allocations}</small>{s.correction_id && <small>Cancelado</small>}{s.correction_id || Number(s.remaining_amount ?? s.amount)>0 ? <CorrectionAction kind="PAYMENT" id={s.id} cancelled={!!s.correction_id} /> : <small>Estornado automaticamente</small>}</td></tr>)}</tbody></table></div>;
}

export function CustomerStatement({ customer, revision, saved }: { customer: Partner; revision: number; saved: () => void }) {
  const titles = usePagedResource<Title>(`/api/v1/titles?customerId=${customer.id}`, revision);
  const overview = useResource<Page<Title>>(`/api/v1/titles?customerId=${customer.id}&size=1`, revision);
  const settlements = usePagedResource<Settlement>(`/api/v1/settlements?customerId=${customer.id}`, revision);
  const [payment, setPayment] = useState<Title | null>(null);
  const outstanding = overview.data?.summary.outstanding || 0;
  return <><div className="statement-total"><span>Saldo devedor total do cliente</span><strong>{overview.data ? money(outstanding) : "…"}</strong></div><Status loading={titles.loading || overview.loading} error={titles.error || overview.error} /><SearchBox label="Buscar contas do cliente" value={titles.query} change={titles.setQuery} /><TitlesTable titles={titles.items} pay={setPayment} /><Pager label="Contas do cliente" data={titles.data} loading={titles.loading} changePage={titles.setPage} changeSize={titles.setSize} /><h3 className="section-title">Histórico de pagamentos</h3><Status loading={settlements.loading} error={settlements.error} /><SearchBox label="Buscar pagamentos do cliente" value={settlements.query} change={settlements.setQuery} /><SettlementsTable records={settlements.items} /><Pager label="Pagamentos do cliente" data={settlements.data} loading={settlements.loading} changePage={settlements.setPage} changeSize={settlements.setSize} />{payment && <PaymentModal title={payment} close={() => setPayment(null)} saved={saved} />}</>;
}

const metricLabels: Record<string, string> = {
  gross_revenue: 'Subtotal das vendas', discounts: 'Descontos concedidos', revenue: 'Vendas líquidas (após descontos)', cost_of_goods: 'Custo das mercadorias vendidas', gross_profit: 'Lucro bruto',
  expenses: 'Despesas do período', losses: 'Custo das perdas', operating_result: 'Resultado operacional gerencial',
  purchase_payables: 'Compras a pagar na data final', purchases: 'Compras de mercadoria', received: 'Recebimentos efetivos', paid: 'Pagamentos efetivos', cash_flow: 'Movimento líquido de caixa',
  initial_cash: 'Saldo inicial importado no período', opening_cash: 'Saldo dos lançamentos antes do período', closing_cash: 'Saldo dos lançamentos até a data final', receivables: 'Contas a receber na data final', payables: 'Contas a pagar na data final',
  purchased_kg: 'Quilos comprados', sold_kg: 'Quilos vendidos', lost_kg: 'Quilos perdidos',
};
export function Kpi({ label, value, hint, icon = 'report', featured = false }: { label: string; value: string; hint?: string; icon?: string; featured?: boolean }) {
  return <article className={'kpi ' + (featured ? 'featured' : '')}><div className="kpi-top"><span>{label}</span><span className="kpi-icon"><Icon name={icon} size={19} /></span></div><strong>{value}</strong>{hint && <small>{hint}</small>}</article>;
}

export function Dashboard({ revision, navigate }: { revision: number; navigate: (page: string) => void }) {
  const end = today(), start = end.slice(0, 7) + '-01'; const report = useResource<Report>(`/api/v1/reports/result?from=${start}&to=${end}`, revision);
  const receivables = useResource<Page<Title>>('/api/v1/titles?nature=RECEIVABLE&openOnly=true&size=5', revision);
  const payables = useResource<Page<Title>>('/api/v1/titles?nature=PAYABLE&openOnly=true&purchasesOnly=true&size=5', revision);
  const inventory = useResource<Page<Product>>('/api/v1/products?size=5', revision); const products = inventory.data?.items || [];
  const m = report.data?.metrics || {}; const totalKg = (report.data?.stock || []).reduce((sum, p) => sum + Number(p.quantity), 0);
  const maximum = Math.max(Number(m.revenue) || 0, Number(m.received) || 0, Number(m.paid) || 0, 1);
  return <><section className="welcome-banner"><div><span className="eyebrow light">CADA QUILO CONTA</span><h2>Organização para o negócio.<br />Tranquilidade para você.</h2><p>Confira o mês e mantenha suas próximas vendas em dia.</p><button className="button cream" onClick={() => navigate('sales')}>Registrar uma venda<Icon name="arrow" size={17} /></button></div><div className="banner-symbol" aria-hidden="true"><Icon name="wave" size={155} /><span>DO MAR À SUA GESTÃO</span></div></section><div className="section-row"><h2>Seu mês em números</h2><span className="period-pill">{date(start)} a {date(end)}</span></div><Status loading={report.loading} error={report.error} />{report.data && <div className="kpi-grid"><Kpi label="Vendido no mês" value={money(m.revenue)} hint={kg(m.sold_kg) + ' vendidos'} icon="sale" /><Kpi label="Resultado gerencial" value={money(m.operating_result)} hint="Após custos, despesas e perdas" featured /><Kpi label="Estoque disponível" value={kg(totalKg)} hint="Posição atual de todos os produtos" icon="box" /><Kpi label="Vendas a receber" value={money(m.receivables)} hint="Saldo das vendas ainda não recebidas" icon="wallet" /><Kpi label="Compras a pagar" value={money(m.purchase_payables)} hint="Saldo das compras ainda não pagas" icon="purchase" /></div>}<div className="dashboard-grid"><Panel title="Vendas e movimento financeiro" hint="Valores acumulados neste mês">{report.data ? <div className="bar-chart">{[['revenue', 'Vendido', 'teal'], ['received', 'Recebido', 'sage'], ['paid', 'Pago', 'sand']].map(([key, label, color]) => <div className="bar-row" key={key}><div><span>{label}</span><strong>{money(m[key])}</strong></div><div className="bar-track"><div className={'bar ' + color} style={{ width: `${Number(m[key]) / maximum * 100}%` }} /></div></div>)}<p className="subtle">Recebimentos podem incluir vendas de meses anteriores.</p></div> : <Empty text="Aguardando os dados do período." />}</Panel><Panel title="De olho no estoque" hint="Prévia de até 5 produtos" action={<button className="text-button" onClick={() => navigate('stock')}>Ver tudo<Icon name="arrow" size={15} /></button>}><div className="inventory-list">{products.map(p => <div className="inventory-item" key={p.id}><span className="inventory-icon"><Icon name="box" /></span><div><strong>{p.name}</strong><small>{Number(p.quantity) <= Number(p.minimum_stock) ? 'Atenção ao estoque mínimo' : 'Pronto para vender'}</small></div><strong>{kg(p.quantity)}</strong></div>)}</div><button className="button secondary full" onClick={() => navigate('purchases')}><Icon name="plus" size={17} />Registrar compra</button></Panel></div><PendingDashboard receivables={receivables.data?.items || []} payables={payables.data?.items || []} error={receivables.error || payables.error} navigate={navigate} /><div className="quick-actions"><div><Icon name="wallet" /><span><strong>Recebeu um pagamento de fiado?</strong><small>Registre a baixa para manter as contas dos clientes atualizadas.</small></span></div><button className="text-button" onClick={() => navigate('finance')}>Ir para o financeiro<Icon name="arrow" size={17} /></button></div></>;
}

function PendingDashboard({ receivables, payables, error, navigate }: { receivables: Title[]; payables: Title[]; error: string; navigate: (page: string) => void }) {
  if (error) return <Status loading={false} error={error} />;
  const sales = receivables.filter(t => Number(t.outstanding) > 0);
  const purchases = payables.filter(t => (t.purchase_id || t.opening_purchase) && Number(t.outstanding) > 0);
  if (!sales.length && !purchases.length) return null;
  return <div className="dashboard-grid pending-dashboard">{[[sales, 'Vendas a receber', 'Cliente'], [purchases, 'Compras a pagar', 'Fornecedor']].map(([rawRows, title, party]) => {
    const rows = rawRows as Title[]; if (!rows.length) return null;
    return <Panel key={String(title)} title={String(title)} hint="Até 5 pendências, por ordem de vencimento" action={<button className="text-button" onClick={() => navigate(party === 'Cliente' ? 'pending-finance' : 'finance')}>{party === 'Cliente' ? 'Ver pendências' : 'Abrir financeiro'}</button>}><div className="table-wrap"><table><thead><tr><th>{String(party)} / origem</th><th>Vencimento</th><th>Em aberto</th></tr></thead><tbody>{rows.slice(0, 5).map(t => <tr key={t.id}><td><strong>{t.party_name}</strong><small>{t.sale_id ? 'Venda #' + t.sale_id : t.purchase_id ? 'Compra #' + t.purchase_id : 'Saldo inicial #' + t.opening_id}</small></td><td>{date(t.due_date)}</td><td className="text-warn">{money(t.outstanding)}</td></tr>)}</tbody></table></div></Panel>;
  })}</div>;
}

export function ResultPage({ revision, saved }: { revision: number; saved: () => void }) {
  const [from, setFrom] = useState(today().slice(0, 7) + '-01'); const [to, setTo] = useState(today());
  const report = useResource<Report>(`/api/v1/reports/result?from=${from}&to=${to}`, revision);
  const lots = useResource<SnapshotRecord[]>(`/api/v1/reports/lots?from=${from}&to=${to}`, revision);
  const m = report.data?.metrics || {};
  const [grouping,setGrouping] = useState('month');
  const [exportBusy,setExportBusy] = useState(false),[exportError,setExportError] = useState('');
  function preset(kind: string) {
    const day=today(),year=Number(day.slice(0,4));
    if(kind==='Ano atual'){setFrom(year+'-01-01');setTo(day);}
    else if(kind==='Ano anterior'){setFrom((year-1)+'-01-01');setTo((year-1)+'-12-31');}
    else if(kind==='Mês anterior'){const end=new Date(day.slice(0,7)+'-01T12:00:00Z');end.setUTCDate(0);const last=end.toISOString().slice(0,10);setFrom(last.slice(0,7)+'-01');setTo(last);}
    else {setFrom(day.slice(0,7)+'-01');setTo(day);}
    setExportError('');
  }
  async function download() {
    if(exportBusy)return;setExportBusy(true);setExportError('');
    try {await api.download('/api/v1/reports/export?'+new URLSearchParams({from,to,grouping}));}
    catch(e){setExportError((e as Error).message);}finally{setExportBusy(false);}
  }
  return <><div className="report-presets" role="group" aria-label="Atalhos do período">{['Mês atual','Mês anterior','Ano atual','Ano anterior'].map(label=><button className="button secondary small" key={label} onClick={()=>preset(label)}>{label}</button>)}</div><div className="report-controls"><div className="date-fields"><Field label="Data inicial"><input type="date" required value={from} onChange={e => { if (e.target.value) setFrom(e.target.value); }} /></Field><Field label="Data final"><input type="date" required value={to} onChange={e => { if (e.target.value) setTo(e.target.value); }} /></Field></div><div className="report-buttons"><label className="report-export-type">Arquivo de resumo<select aria-label="Formato do resumo" value={grouping} onChange={e=>setGrouping(e.target.value)}><option value="month">Mensal (até um ano)</option><option value="total">Consolidado do período</option></select></label><button className="button secondary" disabled={!report.data || report.loading || !!report.error || exportBusy} onClick={()=>void download()}>{exportBusy?'Preparando resumo…':'Exportar resumo CSV'}</button><button className="button primary" onClick={() => window.print()}>Imprimir</button></div></div>{exportError&&<p className="alert error" role="alert">{exportError}</p>}<p className="subtle">O resumo mensal contém uma linha por mês; o consolidado reúne todo o intervalo em uma linha. Saldos de caixa, estoque e contas representam a posição na data final de cada linha. Os snapshots completos continuam disponíveis para auditoria.</p><ClosingsPanel from={from} to={to} revision={revision} saved={saved} /><Status loading={report.loading} error={report.error} />{report.data && !report.error && <><div className="kpi-grid"><Kpi label="Total vendido" value={money(m.revenue)} hint={kg(m.sold_kg) + ' no período'} /><Kpi label="Resultado gerencial" value={money(m.operating_result)} hint="Receita menos custos, despesas e perdas" featured /><Kpi label="Movimento de caixa" value={money(m.cash_flow)} hint="Recebimentos menos pagamentos" icon="wallet" /><Kpi label="Contas a receber" value={money(m.receivables)} hint="Posição na data final selecionada" icon="people" /></div><Panel title="Detalhamento do período" hint={`${date(report.data.from)} a ${date(report.data.to)} · Fuso de Brasília / Bahia`}><div className="table-wrap"><table className="report-table"><thead><tr><th>Indicador</th><th>Valor</th></tr></thead><tbody>{Object.entries(metricLabels).map(([key, label]) => <tr className={['gross_profit', 'operating_result', 'cash_flow'].includes(key) ? 'total-row' : ''} key={key}><td>{label}</td><td>{key.endsWith('_kg') ? kg(m[key]) : money(m[key])}</td></tr>)}</tbody></table></div></Panel><Panel title="Estoque na data final" hint="O estoque inclui todo o histórico até o fim do dia selecionado."><StockPositionTable rows={report.data.stock} label="Estoque do relatório" /></Panel><Panel title="Estoque por lote" hint="Os quilos vendidos descontam os estornos registrados no período. O saldo considera todas as movimentações até a data final."><Status loading={lots.loading} error={lots.error} />{lots.data && !lots.error && <ClosingLots rows={lots.data} />}</Panel><div className="report-notes"><strong>Como ler este fechamento</strong><p>Vendas compõem o resultado mesmo quando ainda não foram pagas. O caixa considera apenas recebimentos e pagamentos efetivos. As despesas são reconhecidas na data do registro.</p><p>O saldo inclui a implantação inicial, quando configurada. Aportes, retiradas e transferências posteriores ainda não são registrados por um módulo próprio. O resultado contempla os custos, despesas e perdas cadastrados; não substitui a apuração contábil.</p><p>Cada fechamento preserva um snapshot. Se precisar lançar mais no mesmo dia, reabra o período pela lista de fechamentos.</p></div></>}</>;
}
