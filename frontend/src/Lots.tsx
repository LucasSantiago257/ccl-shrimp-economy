import { useEffect, useState } from 'react';
import { Field, Status, date, kg, money, useResource } from './ui';

type Lot = {id:number; origin:string; origin_id:number; received_at:string; quantity:number; unit_cost:number; suggested_price:number};
function label(lot:Pick<Lot, "origin" | "origin_id"> & { received_at?:string }) {
  if (lot.origin==='PREVIOUS') return 'Saldo anterior';
  if (lot.origin==='OPENING') return 'Saldo inicial';
  return (lot.origin==='PROCESS' ? 'Beneficiamento #' : 'Entrega #')+lot.origin_id+(lot.received_at?' · '+date(lot.received_at):'');
}
type OriginalLot = Pick<Lot,"id"|"origin"|"origin_id"|"quantity"|"suggested_price">;
export function LotSelect({product,revision,value,onSelect,originals=[],requested}:{product:string;revision:number;value:string;onSelect:(id:string,price:string)=>void;originals?:OriginalLot[];requested?:number}) {
  const lots=useResource<Lot[]>('/api/v1/stock/lots?productId='+product,revision);
  const options = [...(lots.data ?? [])];
  for (const original of originals) {
    const index=options.findIndex(lot=>lot.id===original.id);
    if(index<0) options.push({...original,received_at:'',unit_cost:0});
    else options[index]={...options[index],quantity:Number(options[index].quantity)+Number(original.quantity)};
  }
  const selected=options.find(lot=>String(lot.id)===value);
  const excess=selected && requested!=null && Math.round(requested*1000)>Math.round(selected.quantity*1000);
  const first=options[0];
  useEffect(()=>{
    if(lots.data && first && !value) onSelect(String(first.id),String(first.suggested_price));
  },[lots.data,value,onSelect,first]);
  return <><Status loading={lots.loading} error={lots.error}/><Field label="Lote de origem"><select required value={value} onChange={e=>{
    const lot=options.find(l=>String(l.id)===e.target.value);
    if(lot) onSelect(String(lot.id),String(lot.suggested_price));
  }}><option value="">{lots.loading?'Carregando…':'Sem lote selecionado'}</option>{options.map(l=><option key={l.id} value={l.id}>{label(l)} · {kg(l.quantity)} · {money(l.suggested_price)}/kg</option>)}</select></Field>
    {requested!=null && selected && lots.data && <p className={excess?'alert error':'subtle'} role={excess?'alert':'status'}>
      Total das linhas deste lote: <strong>{kg(requested)}</strong> · Disponível: {kg(selected.quantity)}
    </p>}
  </>;
}
export function StockLots({product,revision}:{product:number;revision:number}) {
  const [open,setOpen]=useState(false);
  return <><button type="button" className="text-button" onClick={()=>setOpen(!open)}>{open?'Ocultar lotes':'Ver lotes'}</button>{open && <LotList product={product} revision={revision}/>}</>;
}
function LotList({product,revision}:{product:number;revision:number}) {
  const [history,setHistory]=useState(false);
  const lots=useResource<Lot[]>('/api/v1/stock/lots?productId='+product+'&history='+history,revision);
  return <div><label><input type="checkbox" checked={history} onChange={e=>setHistory(e.target.checked)}/> Incluir esgotados</label><Status loading={lots.loading} error={lots.error}/>
    {lots.data?.map(l=><p key={l.id}><strong>{label(l)}</strong> · {kg(l.quantity)}<br/>Venda {money(l.suggested_price)}/kg {Number(l.quantity)>0 && <>· Custo {money(l.unit_cost)}/kg</>}</p>)}{lots.data?.length===0 && <p>Nenhum lote disponível.</p>}</div>;
}
