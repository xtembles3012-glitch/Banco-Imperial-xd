import { useMemo, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import {
  expandAllocationBills,
  type MintAllocation,
} from '../lib/adminSelfEmit';
import {
  escapeCsvCell,
  formatEmpire,
  formatShortDate,
} from '../lib/validation';
import { BiosDialog } from './BiosDialog';

interface MintAllocationDialogProps {
  open: boolean;
  allocations: MintAllocation[];
  activeTxId: string | null;
  loading?: boolean;
  onSelectTxId: (txId: string) => void;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

const PAGE_SIZE = 25;

export function MintAllocationDialog({
  open,
  allocations,
  activeTxId,
  loading = false,
  onSelectTxId,
  onClose,
  onNotify,
}: MintAllocationDialogProps) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const selected = useMemo(() => {
    if (!allocations.length) return null;
    if (activeTxId) {
      const match = allocations.find((a) => a.txId === activeTxId);
      if (match) return match;
    }
    return allocations[0];
  }, [activeTxId, allocations]);

  const allRows = useMemo(
    () => (selected ? expandAllocationBills(selected) : []),
    [selected],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toUpperCase();
    if (!q) return allRows;
    return allRows.filter(
      (r) =>
        r.code.toUpperCase().includes(q) ||
        `${r.denomination}`.includes(q),
    );
  }, [allRows, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const visible = filtered.slice(
    safePage * PAGE_SIZE,
    (safePage + 1) * PAGE_SIZE,
  );

  const handleCopyOne = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(code);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      onNotify(`ID: ${code}`);
    }
  };

  const handleCopyBatch = async () => {
    if (!filtered.length) return;
    const slice = filtered.slice(0, 200);
    const text = slice.map((r) => r.code).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      onNotify(
        filtered.length > 200
          ? `Se copiaron los primeros 200 IDs de ${filtered.length}. Usa CSV para descargar todos.`
          : `Se copiaron ${slice.length} IDs al portapapeles.`,
      );
    } catch {
      onNotify('No se pudo copiar automáticamente. Usa Descargar CSV.', 'err');
    }
  };

  const handleDownloadCsv = () => {
    if (!selected || !allRows.length) return;
    const header = ['Indice', 'ID_Billete', 'Denominacion_ES', 'Origen'].join(',');
    const body = allRows.map((r) =>
      [
        r.index,
        escapeCsvCell(r.code),
        `${r.denomination} I$`,
        r.origin === 'vault'
          ? 'Boveda_existente'
          : r.origin === 'generated'
            ? 'Generado_en_boveda'
            : 'Serie_certificada',
      ].join(','),
    );
    const csv = [header, ...body].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `imperial-bank-billetes-${selected.txId}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify(`CSV descargado con ${allRows.length.toLocaleString('es-MX')} IDs únicos.`);
  };

  return (
    <BiosDialog
      open={open}
      title="Billetes asignados a tu cuenta (IDs únicos)"
      maxWidthClass="max-w-3xl"
      onClose={onClose}
    >
      <div className="space-y-4 text-xs">
        {loading ? (
          <p className="py-6 text-center text-[var(--bios-muted)]">
            Cargando emisiones verificadas...
          </p>
        ) : !selected ? (
          <p className="py-6 text-center text-[var(--bios-muted)]">
            Aún no has emitido billetes verificados a tu cuenta.
          </p>
        ) : (
          <>
            {allocations.length > 1 && (
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <label
                  htmlFor="alloc-picker"
                  className="font-semibold whitespace-nowrap text-[var(--bios-muted)]"
                >
                  Emisión:
                </label>
                <select
                  id="alloc-picker"
                  value={selected.txId}
                  onChange={(e) => {
                    onSelectTxId(e.target.value);
                    setPage(0);
                    setSearch('');
                  }}
                  className="bios-input px-2.5 py-1.5 text-xs flex-1"
                >
                  {allocations.map((a) => (
                    <option key={a.txId} value={a.txId}>
                      {formatEmpire(a.amountCents)} ·{' '}
                      {a.totalBills.toLocaleString('es-MX')} billetes ·{' '}
                      {formatShortDate(a.createdAt ? a.createdAt.toDate() : null)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 border border-[var(--bios-border-dim)] p-3 tabular-nums">
              <div>
                <p className="text-[var(--bios-muted)]">Monto</p>
                <p className="font-bold text-[var(--bios-accent)] text-sm">
                  {formatEmpire(selected.amountCents)}
                </p>
              </div>
              <div>
                <p className="text-[var(--bios-muted)]">Total billetes</p>
                <p className="font-bold text-sm">
                  {selected.totalBills.toLocaleString('es-MX')}
                </p>
              </div>
              <div>
                <p className="text-[var(--bios-muted)]">Reutilizados</p>
                <p className="font-bold text-[var(--bios-positive)] text-sm">
                  {selected.reusedCount}
                </p>
              </div>
              <div>
                <p className="text-[var(--bios-muted)]">Generados</p>
                <p className="font-bold text-sm">
                  {(
                    selected.totalBills - selected.reusedCount
                  ).toLocaleString('es-MX')}
                </p>
              </div>
            </div>

            {selected.totalBills > selected.realBanknoteCodes.length && (
              <p className="border border-[var(--bios-border-dim)] bg-[var(--bios-bg)] px-3 py-2 text-[11px] text-[var(--bios-muted)] leading-relaxed">
                Los primeros{' '}
                <strong className="text-[var(--bios-fg)]">
                  {selected.realBanknoteCodes.length}
                </strong>{' '}
                billetes quedaron registrados en la bóveda principal y los{' '}
                <strong className="text-[var(--bios-fg)]">
                  {(
                    selected.totalBills - selected.realBanknoteCodes.length
                  ).toLocaleString('es-MX')}
                </strong>{' '}
                restantes tienen IDs únicos certificados en esta emisión para
                proteger la cuota del servidor.
              </p>
            )}

            {selected.fractionalCents > 0 && (
              <p className="text-[11px] text-[var(--bios-muted)]">
                Fracción sin billete entero acreditada al saldo:{' '}
                <strong>{formatEmpire(selected.fractionalCents)}</strong>.
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
                placeholder="Buscar por ID (ej. ED-100-) o valor..."
                className="bios-input px-3 py-1.5 text-xs flex-1 min-w-[200px]"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyBatch()}
                  className="bios-btn-ghost px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5 shrink-0" />
                  Copiar IDs
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="bios-btn px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  Descargar CSV
                </button>
              </div>
            </div>

            <div className="overflow-x-auto border border-[var(--bios-border-dim)] max-h-[300px] overflow-y-auto">
              <table className="w-full text-xs border-collapse tabular-nums">
                <thead className="sticky top-0 bg-[var(--bios-surface)] border-b border-[var(--bios-border-dim)] text-[var(--bios-accent)]">
                  <tr>
                    <th className="text-left px-3 py-2 font-semibold">#</th>
                    <th className="text-left px-3 py-2 font-semibold">
                      ID del billete
                    </th>
                    <th className="text-right px-3 py-2 font-semibold">
                      Valor
                    </th>
                    <th className="text-left px-3 py-2 font-semibold">
                      Origen
                    </th>
                    <th className="text-right px-3 py-2 font-semibold">
                      Copiar
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((row) => (
                    <tr
                      key={row.code}
                      className="border-b border-[var(--bios-border-dim)]/30 hover:bg-white/5"
                    >
                      <td className="px-3 py-1.5 text-[var(--bios-muted)]">
                        {row.index.toLocaleString('es-MX')}
                      </td>
                      <td className="px-3 py-1.5 font-semibold tracking-wider">
                        {row.code}
                      </td>
                      <td className="px-3 py-1.5 text-right text-[var(--bios-accent)] whitespace-nowrap">
                        {row.denomination} I$
                      </td>
                      <td className="px-3 py-1.5 text-[var(--bios-muted)] whitespace-nowrap">
                        {row.origin === 'vault'
                          ? 'Bóveda existente'
                          : row.origin === 'generated'
                            ? 'Generado nuevo'
                            : 'ID certificado'}
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() => void handleCopyOne(row.code)}
                          aria-label={`Copiar ${row.code}`}
                          className="bios-btn-ghost px-2 py-0.5 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                        >
                          {copiedId === row.code ? (
                            <Check className="w-3 h-3 text-[var(--bios-positive)]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {visible.length === 0 && (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-3 py-6 text-center text-[var(--bios-muted)]"
                      >
                        No hay billetes que coincidan con la búsqueda.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[var(--bios-muted)] tabular-nums">
                  Página {safePage + 1} de {totalPages.toLocaleString('es-MX')} (
                  {filtered.length.toLocaleString('es-MX')} billetes)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    className="bios-btn-ghost px-3 py-1 text-xs font-semibold cursor-pointer disabled:opacity-40"
                  >
                    Anterior
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages - 1}
                    onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                    className="bios-btn-ghost px-3 py-1 text-xs font-semibold cursor-pointer disabled:opacity-40"
                  >
                    Siguiente
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </BiosDialog>
  );
}
