import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { Num, Trade, TradeItem } from './types';
import { Modal, Status, date, kg, money, useResource } from './ui';
import './sale-details.css';

interface SaleDetails {
  document: {
    occurred_at: string; due_date?: string; gross_total: Num;
    discount_amount: Num; total: Num; paid_amount: Num;
  };
  items: TradeItem[];
}

export function SaleCondition({ sale }: { sale: Trade }) {
  const total = Number(sale.total);
  const entry = Number(sale.initial_paid);
  const credit = entry < total;
  return <small className="sale-condition">
    <span className={'badge ' + (!total ? 'gray' : credit ? 'blue' : 'green')}>
      {!total ? 'Sem cobrança' : credit ? 'A prazo' : 'À vista'}
    </span>
    {credit && entry > 0 && <span>Entrada de {money(entry)}</span>}
  </small>;
}

export function SaleStatus({ sale }: { sale: Trade }) {
  const remaining = Number(sale.total) - Number(sale.paid_amount);
  if (!Number(sale.total)) return <span>Desconto integral</span>;
  return remaining > 0
    ? <><strong className="text-warn">{money(remaining)}</strong><small>A receber</small></>
    : <span className="text-green">Quitada</span>;
}

export function SaleItemsButton({ id, customer }: { id: number; customer: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="text-button" onClick={() => setOpen(true)}>Ver itens</button>
    {open && createPortal(<Modal title={'Venda #' + id + ' · ' + customer} close={() => setOpen(false)}>
      <SaleItems id={id} />
    </Modal>, document.body)}
  </>;
}

function SaleItems({ id }: { id: number }) {
  const { data, loading, error } = useResource<SaleDetails>('/api/v1/sales/' + id, 0);
  if (!data) return <Status loading={loading} error={error} />;
  const { document: sale, items } = data;
  const remaining = Number(sale.total) - Number(sale.paid_amount);
  return <div className="sale-details">
    <p className="subtle">Venda em {date(sale.occurred_at)}
      {sale.due_date && remaining > 0 && <> · Vencimento em {date(sale.due_date)}</>}
    </p>
    <ul>{items.map(item => <li key={item.id}>
      <div>
        <strong>{item.product_name}</strong>
        {item.lot_origin && <small>{item.lot_origin === 'PURCHASE' ? 'Entrega #' + item.delivery_id :
          item.lot_origin === 'PROCESS' ? 'Beneficiamento #' + item.delivery_id :
          item.lot_origin === 'OPENING' ? 'Saldo inicial' : 'Saldo anterior'}</small>}
        {item.box_count && <small>{Number(item.box_count).toLocaleString('pt-BR')} caixa(s) de {kg(item.box_weight_kg)}</small>}
        <span>{kg(item.quantity)} × {money(item.unit_price)}/kg</span>
      </div>
      <strong>{money(item.total)}</strong>
    </li>)}</ul>
    <div className="document-totals">
      <span>Subtotal <strong>{money(sale.gross_total)}</strong></span>
      <span>Desconto <strong>{money(sale.discount_amount)}</strong></span>
      <span>Total da venda <strong>{money(sale.total)}</strong></span>
      <span>Valor recebido <strong>{money(sale.paid_amount)}</strong></span>
      <span>Saldo pendente <strong className={remaining > 0 ? 'text-warn' : 'text-green'}>{money(remaining)}</strong></span>
    </div>
  </div>;
}
