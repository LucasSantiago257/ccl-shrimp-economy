export type Num = number | string;
export interface Page<T> { items: T[]; page: number; size: number; total: number; totalPages: number; hasNext: boolean; hasPrevious: boolean; summary: Record<string, Num> }
export interface Partner { id: number; name: string; phone: string; document: string; notes: string; active: boolean | number; balance: Num }
export interface Product { id: number; code: string; name: string; active: boolean | number; suggested_price: Num; minimum_stock: Num; quantity: Num; stock_value: Num; average_cost: Num; box_weight_kg: Num }
type PurchaseExpenseName = 'freight' | 'broker' | 'comb' | 'ice' | 'driver' | 'invoice' | 'box';
export type PurchaseExpenses = Partial<Record<`${PurchaseExpenseName}_amount`, Num> & Record<`${PurchaseExpenseName}_per_kg`, Num | null>>;
export interface Trade extends PurchaseExpenses { initial_paid?: Num; paid_amount?: Num; purchase_expenses_total?: Num; gain_kg?: Num; correction_id?: number; replacement_id?: number; id: number; party_name: string; total: Num; gross_total?: Num; discount_amount?: Num; quantity: Num; occurred_at: string; cost_total?: Num }
export interface TradeItem { acquisition_cost?: Num; gain_kg?: Num; gain_per_box_kg?: Num; gain_box_weight_kg?: Num; product_id:number; lot_id?:number; suggested_price:Num; default_box_weight:Num; lot_origin?:string; delivery_id?:number; id: number; product_name: string; quantity: Num; unit_price: Num; total: Num; box_count?: Num; box_weight_kg?: Num }
export interface Title { issued_at?: string; opening_id?: number; opening_purchase?: boolean | number; cancelled_at?: string; correction_id?: number; id: number; nature: string; party_name: string; amount: Num; paid: Num; outstanding: Num; due_date: string; sale_id?: number; purchase_id?: number; expense_id?: number }
export interface Settlement { remaining_amount?: Num; reversed_amount?: Num; correction_id?: number; id: number; amount: Num; direction: string; method: string; occurred_at: string; allocations: string }
export interface Movement { event_key?: string; correction_id?: number; cancelled_by_correction?: number; id: number; product_name: string; type: string; quantity_delta: Num; value_delta: Num; reason: string; occurred_at: string; created_by: string }
export interface Expense { correction_id?: number; id: number; category: string; description: string; total: Num; occurred_at: string }
export interface Report { from: string; to: string; metrics: Record<string, Num>; stock: { id: number; name: string; quantity: Num; stock_value: Num }[] }
export interface PeriodStatus { date: string; closed: boolean; closureId?: number; automaticClosingPending?: boolean }
export interface Closure { reopened_at?: string; reopened_by?: string; reopen_reason?: string; id: number; date_from: string; date_to: string; timezone: string; closed_at: string; closed_by: string; note: string; schema_version: number; snapshot_sha256: string }
export interface SnapshotRecord { [key: string]: string | number | null }
export interface ClosingDetail { metadata: Closure; snapshot: { schemaVersion: number; from: string; to: string; timezone: string; closedAt: string; closedBy: string; note: string; report: Report; records: Record<string, SnapshotRecord[]> } }
