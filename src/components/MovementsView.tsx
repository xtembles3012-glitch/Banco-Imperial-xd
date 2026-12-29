import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import type { EmpireLedgerEntry, LedgerKind, StoreOrder } from '../types';
import {
  escapeCsvCell,
  formatEmpire,
  formatShortDate,
  LEDGER_KIND_LABELS,
  maskEmpire,
  ORDER_STATUS_LABELS,
} from '../lib/validation';

interface MovementsViewProps {
  currentUserId: string;
  ledger: EmpireLedgerEntry[];
  orders: StoreOrder[];
  loading: boolean;
  showBalances: boolean;
  isAdmin: boolean;
}

type ViewMode = 'ledger' | 'orders';
type KindFilter = 'all' | LedgerKind;

export function MovementsView({
  currentUserId,
  ledger,
  orders,
  loading,
  showBalances,
  isAdmin,
}: MovementsViewProps) {
  const [mode, setMode] = useState<ViewMode>('ledger');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [search, setSearch] = useState('');

  const filteredLedger = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ledger.filter((tx) => {
      if (kindFilter !== 'all' && tx.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        tx.fromLabel.toLowerCase().includes(q) ||
        tx.toLabel.toLowerCase().includes(q) ||
        tx.concept.toLowerCase().includes(q)
      );
    });
  }, [kindFilter, ledger, search]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((ord) => {
      if (!q) return true;
      return (
        ord.itemTitle.toLowerCase().includes(q) ||
        ord.buyerName.toLowerCase().includes(q) ||
        ord.note.toLowerCase().includes(q)
      );
    });
  }, [orders, search]);

  const handleExportCsv = () => {
    const header = ['Fecha', 'Tipo', 'Origen', 'Destino', 'Concepto', 'Monto I$'].join(',');
    const rows = filteredLedger.map((tx) =>
      [
        formatShortDate(tx.createdAt ? tx.createdAt.toDate() : null),
        LEDGER_KIND_LABELS[tx.kind],
        tx.fromLabel,
        tx.toLabel,
        tx.concept || '',
        (tx.amountCents / 100).toFixed(2),
      ]
        .map(escapeCsvCell)
        .join(','),
    );
    const blob = new Blob([[header, ...rows].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'imperial-bank-movimientos.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="bios-frame-single">
      <div className="bios-bar flex items-center justify-between gap-4 px-4 py-2">
        <h2 className="text-sm font-semibold">
          {mode === 'ledger' ? 'Historial de movimientos' : 'Pedidos de tienda'}
        </h2>
        <span className="text-xs font-medium tabular-nums">
          {mode === 'ledger' ? filteredLedger.length : filteredOrders.length}{' '}
          registros
        </span>
      </div>

      {/* Controls */}
      <div className="p-4 border-b border-[var(--bios-border-dim)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex border border-[var(--bios-border)]">
            <button
              type="button"
              onClick={() => setMode('ledger')}
              className={`px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                mode === 'ledger' ? 'bios-selected' : 'hover:bg-white/10'
              }`}
            >
              Movimientos ({ledger.length})
            </button>
            <button
              type="button"
              onClick={() => setMode('orders')}
              className={`px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                mode === 'orders' ? 'bios-selected' : 'hover:bg-white/10'
              }`}
            >
              {isAdmin ? 'Todos los pedidos' : 'Mis pedidos'} ({orders.length})
            </button>
          </div>

          {mode === 'ledger' && (
            <select
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as KindFilter)}
              aria-label="Filtrar tipo de movimiento"
              className="bios-input px-2.5 py-1.5 text-xs"
            >
              <option value="all">Todos los tipos</option>
              <option value="mint">Emisión Imperial</option>
              <option value="redeem">Canje de Imperial Dollar</option>
              <option value="debit">Descuento Admin</option>
              <option value="payment">Pago entre cuentas</option>
              <option value="purchase">Compra en Tienda</option>
            </select>
          )}
        </div>

        <div className="flex items-center gap-2.5 w-full lg:w-auto">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar..."
            aria-label="Buscar en historial"
            className="bios-input px-3 py-1.5 text-xs w-full lg:w-56"
          />
          {mode === 'ledger' && (
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredLedger.length === 0}
              className="bios-btn-ghost px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              CSV
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="p-4 space-y-2">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-9 bg-white/10 border border-[var(--bios-border-dim)]"
            />
          ))}
        </div>
      ) : mode === 'ledger' ? (
        filteredLedger.length === 0 ? (
          <div className="p-8 text-center text-sm text-[var(--bios-muted)]">
            No hay movimientos registrados para mostrar.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm border-collapse">
              <thead>
                <tr className="border-b border-[var(--bios-border-dim)] text-[var(--bios-accent)]">
                  <th className="text-left px-4 py-2.5 font-semibold whitespace-nowrap">
                    Fecha
                  </th>
                  <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">
                    Tipo
                  </th>
                  <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">
                    Origen
                  </th>
                  <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">
                    Destino
                  </th>
                  <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap hidden md:table-cell">
                    Concepto
                  </th>
                  <th className="text-right px-4 py-2.5 font-semibold whitespace-nowrap">
                    Monto
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredLedger.map((tx) => {
                  const isCredit = tx.toUserId === currentUserId;
                  const isMintOrRedeem = tx.kind === 'mint' || tx.kind === 'redeem';
                  const amountClass =
                    isMintOrRedeem || isCredit
                      ? 'text-[var(--bios-positive)]'
                      : 'text-[var(--bios-negative)]';
                  const sign = isMintOrRedeem || isCredit ? '+' : '-';

                  return (
                    <tr
                      key={tx.id}
                      className="border-b border-[var(--bios-border-dim)]/40 hover:bg-white/5"
                    >
                      <td className="px-4 py-2.5 tabular-nums whitespace-nowrap text-[var(--bios-muted)]">
                        {formatShortDate(tx.createdAt ? tx.createdAt.toDate() : null)}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {LEDGER_KIND_LABELS[tx.kind]}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap max-w-[170px] truncate">
                        {tx.fromLabel}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap max-w-[170px] truncate">
                        {tx.toLabel}
                      </td>
                      <td className="px-3 py-2.5 hidden md:table-cell text-[var(--bios-muted)] max-w-[220px] truncate">
                        {tx.concept || '—'}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right tabular-nums font-semibold whitespace-nowrap ${amountClass}`}
                      >
                        {showBalances
                          ? `${sign}${formatEmpire(tx.amountCents)}`
                          : 'I$ ••••••'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : filteredOrders.length === 0 ? (
        <div className="p-8 text-center text-sm text-[var(--bios-muted)]">
          No hay pedidos registrados todavía.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm border-collapse">
            <thead>
              <tr className="border-b border-[var(--bios-border-dim)] text-[var(--bios-accent)]">
                <th className="text-left px-4 py-2.5 font-semibold whitespace-nowrap">
                  Fecha
                </th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">
                  Artículo
                </th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">
                  Comprador
                </th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">
                  Estado
                </th>
                <th className="text-right px-4 py-2.5 font-semibold whitespace-nowrap">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredOrders.map((ord) => (
                <tr
                  key={ord.id}
                  className="border-b border-[var(--bios-border-dim)]/40 hover:bg-white/5"
                >
                  <td className="px-4 py-2.5 tabular-nums whitespace-nowrap text-[var(--bios-muted)]">
                    {formatShortDate(ord.createdAt ? ord.createdAt.toDate() : null)}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    {ord.quantity}× {ord.itemTitle}
                    {ord.note ? (
                      <span className="block text-xs text-[var(--bios-muted)] truncate max-w-[220px]">
                        {ord.note}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-[var(--bios-muted)]">
                    {ord.buyerName} ({ord.buyerAccountCode})
                  </td>
                  <td
                    className={`px-3 py-2.5 whitespace-nowrap font-semibold ${
                      ord.status === 'delivered'
                        ? 'text-[var(--bios-positive)]'
                        : 'text-[var(--bios-accent)]'
                    }`}
                  >
                    {ORDER_STATUS_LABELS[ord.status]}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums font-semibold whitespace-nowrap">
                    {maskEmpire(showBalances, ord.totalCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
