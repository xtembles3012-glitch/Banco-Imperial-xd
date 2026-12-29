import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  Download,
  Eye,
  FileText,
  Lock,
  Pencil,
  Play,
  Plus,
  Printer,
  RefreshCw,
  ScanSearch,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  BanknoteDenomination,
  BanknoteStatus,
  DigitalBanknote,
} from '../types';
import {
  adminClaimBanknotesForPrint,
  adminDeleteActiveBanknote,
  adminMintBanknotesBatch,
  adminScanAllBanknotesForDuplicates,
  adminUpdateBanknoteStatus,
  BANKNOTE_ARTWORK,
  BANKNOTE_STATUS_LABELS,
  BanknoteAlreadyPrintedError,
  findDuplicateBanknoteCodes,
  formatRemainingRenewalTime,
  generateBanknoteCode,
  getBanknoteRenewalDate,
  isBanknoteRenewed,
  type DuplicateAuditResult,
} from '../lib/banknotes';
import {
  BANKNOTE_DENOMINATIONS,
  escapeCsvCell,
  formatEdolarLabel,
  formatEmpire,
  formatShortDate,
  sanitizeUiError,
} from '../lib/validation';
import {
  BILLS_PER_PDF_PAGE,
  prepareBanknotesPdf,
} from '../lib/banknotePdf';
import {
  AUTO_MINT_SPEEDS,
  type AutoMintController,
  type AutoMintSpeedId,
} from '../lib/autoMint';
import { BiosDialog } from './BiosDialog';
import { DigitalBillCard } from './DigitalBillCard';

interface BanknotesStudioProps {
  adminUid: string;
  banknotes: DigitalBanknote[];
  totalBanknotesCount: number;
  hasMoreBanknotes: boolean;
  loadingMoreBanknotes: boolean;
  onLoadMoreBanknotes: () => Promise<boolean>;
  onRefreshBanknotesCount: () => void;
  onBanknoteUpdatedLocal: (bill: DigitalBanknote) => void;
  onBanknoteDeletedLocal: (code: string) => void;
  autoMint: AutoMintController;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

type StatusFilter = 'all' | BanknoteStatus;

const BILLS_PER_TABLE_PAGE = 20;

export function BanknotesStudio({
  adminUid,
  banknotes,
  totalBanknotesCount,
  hasMoreBanknotes,
  loadingMoreBanknotes,
  onLoadMoreBanknotes,
  onRefreshBanknotesCount,
  onBanknoteUpdatedLocal,
  onBanknoteDeletedLocal,
  autoMint,
  onNotify,
}: BanknotesStudioProps) {
  const [denomination, setDenomination] = useState<BanknoteDenomination>(20);
  const [quantity, setQuantity] = useState(5);
  const [note, setNote] = useState('');
  const [previewCode, setPreviewCode] = useState(() =>
    generateBanknoteCode(20),
  );
  const [minting, setMinting] = useState(false);
  const [mintError, setMintError] = useState('');
  const [lastBatchCodes, setLastBatchCodes] = useState<string[]>([]);

  // Local auto-mint form config (execution lives in App.tsx so it keeps running everywhere)
  const [autoTarget, setAutoTarget] = useState(20);
  const [autoSpeedId, setAutoSpeedId] = useState<AutoMintSpeedId>('normal');
  const [localAutoError, setLocalAutoError] = useState('');

  const autoRunning = autoMint.running;
  const autoDone = autoMint.done;
  const autoRunTarget = autoMint.target;
  const autoActiveDenom = autoMint.denomination ?? denomination;
  const autoError = localAutoError || autoMint.error;

  useEffect(() => {
    if (autoMint.lastBatchCodes.length > 0) {
      setLastBatchCodes(autoMint.lastBatchCodes);
    }
  }, [autoMint.lastBatchCodes]);

  useEffect(() => {
    if (autoMint.lastCompletedCode) {
      setPreviewCode(autoMint.lastCompletedCode);
    }
  }, [autoMint.lastCompletedCode]);

  // Inventory filters, pagination & dialogs
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [denomFilter, setDenomFilter] = useState<'all' | BanknoteDenomination>('all');
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [viewTarget, setViewTarget] = useState<DigitalBanknote | null>(null);
  const [editTarget, setEditTarget] = useState<DigitalBanknote | null>(null);
  const [editStatus, setEditStatus] = useState<BanknoteStatus>('active');
  const [editNote, setEditNote] = useState('');
  const [editPrinted, setEditPrinted] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [printingCode, setPrintingCode] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DigitalBanknote | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Multi-page PDF export dialog
  const [pdfDialogOpen, setPdfDialogOpen] = useState(false);
  const [pdfScope, setPdfScope] = useState<'active' | 'lastBatch' | 'all'>('active');
  const [pdfDenoms, setPdfDenoms] = useState<BanknoteDenomination[]>([
    ...BANKNOTE_DENOMINATIONS,
  ]);
  const [pdfSheetMode, setPdfSheetMode] = useState<'single' | 'all'>('all');
  const [pdfIncludeBack, setPdfIncludeBack] = useState(true);
  const [pdfGenerating, setPdfGenerating] = useState(false);
  const [pdfError, setPdfError] = useState('');

  // Duplicate code checker dialog (scans all banknotes automatically)
  const [dupDialogOpen, setDupDialogOpen] = useState(false);
  const [dupScanningAll, setDupScanningAll] = useState(false);
  const [dupScannedCount, setDupScannedCount] = useState(0);
  const [dupAudit, setDupAudit] = useState<DuplicateAuditResult | null>(null);
  const [dupScanError, setDupScanError] = useState('');

  const handleSelectDenomination = (d: BanknoteDenomination) => {
    setDenomination(d);
    setPreviewCode(generateBanknoteCode(d));
    setMintError('');
  };

  const activeTotalCents = useMemo(
    () =>
      banknotes
        .filter((b) => b.status === 'active')
        .reduce((acc, b) => acc + b.denominationCents, 0),
    [banknotes],
  );
  const statusCounts = useMemo(() => {
    const counts: Record<BanknoteStatus, number> = {
      active: 0,
      redeemed: 0,
      discontinued: 0,
      damaged: 0,
    };
    banknotes.forEach((b) => {
      counts[b.status] = (counts[b.status] ?? 0) + 1;
    });
    return counts;
  }, [banknotes]);
  const activeCount = statusCounts.active;

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return banknotes.filter((b) => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (denomFilter !== 'all' && b.denomination !== denomFilter) return false;
      if (!q) return true;
      return (
        b.code.toLowerCase().includes(q) ||
        b.note.toLowerCase().includes(q) ||
        b.redeemedByName.toLowerCase().includes(q)
      );
    });
  }, [banknotes, denomFilter, search, statusFilter]);

  const isFiltered =
    statusFilter !== 'all' || denomFilter !== 'all' || search.trim() !== '';
  const totalLoadedPages = Math.max(
    1,
    Math.ceil(filteredNotes.length / BILLS_PER_TABLE_PAGE),
  );
  const serverTotalCount = Math.max(banknotes.length, totalBanknotesCount);
  const displayTotalPages = isFiltered
    ? totalLoadedPages
    : Math.max(
        totalLoadedPages,
        Math.ceil(serverTotalCount / BILLS_PER_TABLE_PAGE),
      );
  const safePage = Math.min(currentPage, totalLoadedPages);
  const pageStartIdx = (safePage - 1) * BILLS_PER_TABLE_PAGE;
  const paginatedNotes = useMemo(
    () =>
      filteredNotes.slice(pageStartIdx, pageStartIdx + BILLS_PER_TABLE_PAGE),
    [filteredNotes, pageStartIdx],
  );
  const visibleTotalCount = isFiltered ? filteredNotes.length : serverTotalCount;

  const handleGoNextPage = async () => {
    if (safePage < totalLoadedPages) {
      setCurrentPage(safePage + 1);
      return;
    }
    if (hasMoreBanknotes && !loadingMoreBanknotes) {
      const loaded = await onLoadMoreBanknotes();
      if (loaded) {
        setCurrentPage(safePage + 1);
      }
    }
  };

  const handleStopAutoMint = () => {
    setLocalAutoError('');
    autoMint.clearError();
    autoMint.stop();
  };

  const handleStartAutoMint = () => {
    if (autoRunning || minting) return;
    setLocalAutoError('');
    autoMint.clearError();
    setMintError('');

    const target = Math.floor(autoTarget);
    if (!Number.isSafeInteger(target) || target < 1) {
      setLocalAutoError('Elige una cantidad válida mayor o igual a 1.');
      return;
    }

    setCurrentPage(1);
    autoMint.start({
      denomination,
      note,
      speedId: autoSpeedId,
      target,
    });
  };

  const handleMint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (autoRunning) return;
    setMintError('');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
      setMintError('Elige una cantidad entre 1 y 50 billetes por lote.');
      return;
    }

    setMinting(true);
    try {
      const excludeSet = new Set<string>(banknotes.map((b) => b.code));
      const codes = await adminMintBanknotesBatch(
        adminUid,
        denomination,
        quantity,
        note,
        excludeSet,
      );
      setLastBatchCodes(codes);
      setPreviewCode(codes[0] ?? generateBanknoteCode(denomination));
      setCurrentPage(1);
      onRefreshBanknotesCount();
      onNotify(
        `Emitidos ${codes.length} billete(s) de ${formatEdolarLabel(denomination)} (${formatEmpire(
          codes.length * denomination * 100,
        )}).`,
      );
      setNote('');
    } catch (err) {
      setMintError(sanitizeUiError(err));
    } finally {
      setMinting(false);
    }
  };

  const handleCopyText = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify(message);
    } catch {
      onNotify('No se pudo copiar automáticamente.', 'err');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await adminDeleteActiveBanknote(deleteTarget.code);
      onBanknoteDeletedLocal(deleteTarget.code);
      onNotify(`Billete anulado: ${deleteTarget.code}.`);
      setDeleteTarget(null);
    } catch (err) {
      onNotify(sanitizeUiError(err), 'err');
    } finally {
      setDeleting(false);
    }
  };

  const handleExportCsv = () => {
    const header = [
      'Código',
      'Denominación',
      'Valor I$',
      'Estado',
      'Formato',
      'Serie/Nota',
      'Canjeado por',
      'Fecha creación',
    ].join(',');
    const rows = filteredNotes.map((b) =>
      [
        b.code,
        formatEdolarLabel(b.denomination),
        (b.denominationCents / 100).toFixed(2),
        BANKNOTE_STATUS_LABELS[b.status],
        b.printed ? 'Impreso' : 'Digital',
        b.note,
        b.redeemedByName,
        formatShortDate(b.createdAt ? b.createdAt.toDate() : null),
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
    link.download = 'imperial-bank-billetes-imperial-dollar.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const pdfRawScopeNotes = useMemo(() => {
    if (pdfScope === 'lastBatch' && lastBatchCodes.length > 0) {
      const codeSet = new Set(lastBatchCodes);
      return banknotes.filter((b) => codeSet.has(b.code));
    }
    if (pdfScope === 'active') {
      return banknotes.filter((b) => b.status === 'active');
    }
    return banknotes;
  }, [banknotes, lastBatchCodes, pdfScope]);

  const pdfUnprintedCounts = useMemo(() => {
    const lastBatchSet = new Set(lastBatchCodes);
    return {
      lastBatch: banknotes.filter((b) => lastBatchSet.has(b.code) && !b.printed).length,
      active: banknotes.filter((b) => b.status === 'active' && !b.printed).length,
      all: banknotes.filter((b) => !b.printed).length,
    };
  }, [banknotes, lastBatchCodes]);

  const pdfScopeNotes = useMemo(
    () => pdfRawScopeNotes.filter((b) => !b.printed),
    [pdfRawScopeNotes],
  );
  const pdfSkippedPrintedCount = pdfRawScopeNotes.length - pdfScopeNotes.length;

  const pdfScopeDenomCounts = useMemo(() => {
    const counts: Record<BanknoteDenomination, number> = {
      1: 0,
      5: 0,
      10: 0,
      20: 0,
      50: 0,
      100: 0,
    };
    pdfScopeNotes.forEach((b) => {
      counts[b.denomination] = (counts[b.denomination] ?? 0) + 1;
    });
    return counts;
  }, [pdfScopeNotes]);

  const pdfCandidateNotes = useMemo(() => {
    const selectedSet = new Set<BanknoteDenomination>(pdfDenoms);
    return pdfScopeNotes
      .filter((b) => selectedSet.has(b.denomination))
      .slice()
      .sort((a, b) => a.denomination - b.denomination);
  }, [pdfDenoms, pdfScopeNotes]);

  const pdfFinalNotes = useMemo(() => {
    if (pdfSheetMode === 'single') {
      return pdfCandidateNotes.slice(0, BILLS_PER_PDF_PAGE);
    }
    return pdfCandidateNotes;
  }, [pdfCandidateNotes, pdfSheetMode]);

  const runFullDuplicateScan = async () => {
    setDupScanError('');
    setDupScanningAll(true);
    setDupScannedCount(0);
    setDupAudit(null);
    try {
      const result = await adminScanAllBanknotesForDuplicates((scanned) => {
        setDupScannedCount(scanned);
      });
      setDupAudit(result);
    } catch (err) {
      setDupScanError(sanitizeUiError(err));
      setDupAudit(findDuplicateBanknoteCodes(banknotes));
    } finally {
      setDupScanningAll(false);
    }
  };

  const handleOpenDupDialog = () => {
    setDupDialogOpen(true);
    void runFullDuplicateScan();
  };

  const handleOpenEdit = (bill: DigitalBanknote) => {
    setEditTarget(bill);
    setEditStatus(bill.status);
    setEditNote(bill.note);
    setEditPrinted(bill.printed);
    setEditError('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setEditError('');
    setEditSaving(true);
    const nextPrinted = editTarget.printed ? true : editPrinted;
    try {
      await adminUpdateBanknoteStatus(
        editTarget.code,
        editStatus,
        editNote,
        nextPrinted,
      );
      onBanknoteUpdatedLocal({
        ...editTarget,
        status: editStatus,
        note: editNote.trim().slice(0, 80),
        printed: nextPrinted,
      });
      onNotify(
        `Billete ${editTarget.code} actualizado a "${BANKNOTE_STATUS_LABELS[editStatus]}" · ${
          nextPrinted ? 'Impreso' : 'Digital'
        }.`,
      );
      setEditTarget(null);
    } catch (err) {
      setEditError(sanitizeUiError(err));
    } finally {
      setEditSaving(false);
    }
  };

  const handlePrintSingleBanknote = async (bill: DigitalBanknote) => {
    if (printingCode) return;
    if (bill.printed) {
      onNotify(
        `El billete ${bill.code} ya fue impreso y no se puede volver a imprimir.`,
        'err',
      );
      return;
    }
    setPrintingCode(bill.code);
    try {
      const prepared = await prepareBanknotesPdf([bill], true);
      await adminClaimBanknotesForPrint([bill.code]);
      const updated: DigitalBanknote = { ...bill, printed: true };
      onBanknoteUpdatedLocal(updated);
      setViewTarget((prev) => (prev && prev.code === bill.code ? updated : prev));
      prepared.save();
      onNotify(
        `Billete ${bill.code} descargado y bloqueado como Impreso (no se puede volver a imprimir).`,
      );
    } catch (err) {
      if (err instanceof BanknoteAlreadyPrintedError) {
        const updated: DigitalBanknote = { ...bill, printed: true };
        onBanknoteUpdatedLocal(updated);
        setViewTarget((prev) => (prev && prev.code === bill.code ? updated : prev));
      }
      onNotify(sanitizeUiError(err), 'err');
    } finally {
      setPrintingCode(null);
    }
  };

  const handleTogglePdfDenom = (d: BanknoteDenomination) => {
    setPdfError('');
    setPdfDenoms((prev) =>
      prev.includes(d)
        ? prev.filter((item) => item !== d)
        : [...prev, d].sort((a, b) => a - b),
    );
  };

  const handleOpenPdfDialog = () => {
    setPdfError('');
    if (lastBatchCodes.length > 0 && denomFilter === 'all') {
      setPdfScope('lastBatch');
    } else if (banknotes.some((b) => b.status === 'active')) {
      setPdfScope('active');
    } else {
      setPdfScope('all');
    }
    setPdfDenoms(
      denomFilter === 'all' ? [...BANKNOTE_DENOMINATIONS] : [denomFilter],
    );
    setPdfSheetMode('all');
    setPdfDialogOpen(true);
  };

  const handleGeneratePdf = async () => {
    setPdfError('');
    if (pdfDenoms.length === 0) {
      setPdfError('Selecciona al menos una denominación para imprimir.');
      return;
    }
    if (pdfFinalNotes.length === 0) {
      setPdfError(
        'No hay billetes digitales sin imprimir en esta selección para crear el documento.',
      );
      return;
    }
    if (pdfFinalNotes.some((b) => b.printed)) {
      setPdfError(
        'La selección contiene billetes ya impresos. No se pueden crear dos copias del mismo código.',
      );
      return;
    }
    setPdfGenerating(true);
    try {
      const prepared = await prepareBanknotesPdf(pdfFinalNotes, pdfIncludeBack);
      await adminClaimBanknotesForPrint(pdfFinalNotes.map((b) => b.code));
      pdfFinalNotes.forEach((bill) => {
        onBanknoteUpdatedLocal({ ...bill, printed: true });
      });
      prepared.save();
      setPdfDialogOpen(false);
      onNotify(
        `Documento PDF creado: ${prepared.pages} ${
          prepared.pages === 1 ? 'hoja' : 'hojas'
        } con ${prepared.count} ${prepared.count === 1 ? 'billete' : 'billetes'}${
          pdfIncludeBack ? ' (con reverso).' : ' (solo frente).'
        } Bloqueados como Impreso.`,
      );
    } catch (err) {
      if (err instanceof BanknoteAlreadyPrintedError) {
        const printedSet = new Set(err.printedCodes);
        banknotes.forEach((bill) => {
          if (printedSet.has(bill.code) && !bill.printed) {
            onBanknoteUpdatedLocal({ ...bill, printed: true });
          }
        });
      }
      setPdfError(sanitizeUiError(err));
    } finally {
      setPdfGenerating(false);
    }
  };

  const batchTotalCents = denomination * quantity * 100;

  return (
    <div className="space-y-5 p-5">
      {/* Side-by-side Mint Controls & Live Banknote Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <form
          onSubmit={handleMint}
          className="lg:col-span-5 border border-[var(--bios-border-dim)] bg-[var(--bios-bg)] p-4 space-y-4"
        >
          <div className="border-b border-[var(--bios-border-dim)] pb-2.5 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--bios-accent)]">
              Casa de Moneda · Imperial Dollar
            </h3>
            <span className="text-xs text-[var(--bios-muted)] tabular-nums">
              Activos: {activeCount}
            </span>
          </div>

          {/* Denomination selector */}
          <div className="space-y-2">
            <p className="text-xs font-semibold">1. Elige denominación (Imperial Dollars)</p>
            <div className="grid grid-cols-3 gap-2">
              {BANKNOTE_DENOMINATIONS.map((val) => {
                const selected = denomination === val;
                return (
                  <button
                    key={val}
                    type="button"
                    disabled={autoRunning}
                    onClick={() => handleSelectDenomination(val)}
                    className={`px-2 py-2.5 text-xs font-bold border border-[var(--bios-border)] cursor-pointer whitespace-nowrap tabular-nums disabled:opacity-50 ${
                      selected
                        ? 'bios-selected'
                        : 'hover:bg-white/10 text-[var(--bios-fg)]'
                    }`}
                  >
                    {val === 1 ? '1 Imperial Dollar' : `${val} Imperial Dollars`}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Batch quantity */}
          <div className="space-y-1.5">
            <label htmlFor="mint-qty" className="block text-xs font-semibold">
              2. Cantidad de billetes únicos (1 a 50)
            </label>
            <input
              id="mint-qty"
              type="number"
              min={1}
              max={50}
              value={quantity}
              onChange={(e) => {
                const val = Math.max(1, Math.min(50, Number(e.target.value) || 1));
                setQuantity(val);
              }}
              className="bios-input w-full px-3 py-2 text-sm font-semibold tabular-nums"
            />
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {[1, 5, 10, 25, 50].map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setQuantity(q)}
                  className="bios-btn-ghost px-2 py-1 text-xs tabular-nums cursor-pointer"
                >
                  {q}×
                </button>
              ))}
            </div>
          </div>

          {/* Optional note / series */}
          <div className="space-y-1.5">
            <label htmlFor="mint-note" className="block text-xs font-semibold">
              3. Etiqueta o serie (opcional)
            </label>
            <input
              id="mint-note"
              type="text"
              maxLength={80}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ej. Recompensa clase, Serie A..."
              className="bios-input w-full px-3 py-2 text-xs sm:text-sm"
            />
          </div>

          <div className="border-t border-[var(--bios-border-dim)] pt-3 flex items-center justify-between gap-2 text-xs tabular-nums">
            <span className="text-[var(--bios-muted)]">Total a emitir</span>
            <span className="text-base font-bold text-[var(--bios-accent)]">
              {formatEmpire(batchTotalCents)}
            </span>
          </div>

          {mintError && (
            <p
              role="alert"
              className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
            >
              {mintError}
            </p>
          )}

          <button
            type="submit"
            disabled={minting || autoRunning}
            className="bios-btn w-full px-4 py-2.5 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <Plus className="w-4 h-4 shrink-0" />
            {minting
              ? 'Emitiendo billetes...'
              : `Emitir ${quantity} ${quantity === 1 ? 'billete' : 'billetes'}`}
          </button>

          {/* Automatic Minting Panel */}
          <div className="border-t border-[var(--bios-border-dim)] pt-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[var(--bios-accent)]">
                Emisión automática
              </p>
              {autoRunning && (
                <span className="text-xs font-semibold text-[var(--bios-positive)] tabular-nums">
                  {autoDone} / {autoRunTarget}
                </span>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="auto-mint-qty" className="block text-xs font-semibold">
                Cantidad total
              </label>
              <input
                id="auto-mint-qty"
                type="number"
                min={1}
                step={1}
                disabled={autoRunning}
                value={autoTarget}
                onChange={(e) => {
                  const raw = Number(e.target.value);
                  const val =
                    Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 1;
                  setAutoTarget(val);
                  setLocalAutoError('');
                  autoMint.clearError();
                }}
                className="bios-input w-full px-3 py-1.5 text-sm font-semibold tabular-nums disabled:opacity-50"
              />
              <div className="flex flex-wrap gap-1.5">
                {[10, 25, 50, 100, 500].map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={autoRunning}
                    onClick={() => {
                      setAutoTarget(q);
                      setLocalAutoError('');
                      autoMint.clearError();
                    }}
                    className="bios-btn-ghost px-2 py-1 text-xs tabular-nums cursor-pointer disabled:opacity-50"
                  >
                    {q}×
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold">Velocidad</p>
              <div className="grid grid-cols-2 gap-1.5">
                {AUTO_MINT_SPEEDS.map((spd) => {
                  const selected = autoSpeedId === spd.id;
                  return (
                    <button
                      key={spd.id}
                      type="button"
                      disabled={autoRunning}
                      aria-pressed={selected}
                      onClick={() => setAutoSpeedId(spd.id)}
                      className={`px-2 py-1.5 text-xs border cursor-pointer tabular-nums disabled:opacity-50 ${
                        selected
                          ? 'bios-selected border-[var(--bios-border)] font-bold'
                          : 'border-[var(--bios-border-dim)] hover:bg-white/10 text-[var(--bios-fg)]'
                      }`}
                    >
                      {spd.label} · {spd.detail}
                    </button>
                  );
                })}
              </div>
            </div>

            {autoRunning && (
              <div className="space-y-1">
                <progress
                  value={autoDone}
                  max={Math.max(1, autoRunTarget)}
                  className="w-full h-2.5 accent-[var(--bios-accent)]"
                />
                <p className="text-[11px] text-[var(--bios-muted)] tabular-nums">
                  Creando y guardando billetes de {formatEdolarLabel(autoActiveDenom)} (
                  {formatEmpire(autoDone * autoActiveDenom * 100)} emitidos)
                </p>
              </div>
            )}

            <p className="text-[11px] text-[var(--bios-muted)] leading-relaxed">
              Continúa aunque cambies de sección o pestaña. Si cierras la página,
              el progreso queda guardado y se reanuda al volver.
            </p>

            {autoError && (
              <p
                role="alert"
                className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
              >
                {autoError}
              </p>
            )}

            {autoRunning ? (
              <button
                type="button"
                onClick={handleStopAutoMint}
                className="bios-btn-danger w-full px-4 py-2.5 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <Square className="w-4 h-4 shrink-0" />
                Parar emisión ({autoDone}/{autoRunTarget})
              </button>
            ) : (
              <button
                type="button"
                disabled={minting}
                onClick={handleStartAutoMint}
                className="bios-btn-ghost w-full px-4 py-2.5 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <Play className="w-4 h-4 shrink-0" />
                Hacer billetes automáticamente
              </button>
            )}
          </div>
        </form>

        {/* Right: Live Digital Banknote Photo Preview */}
        <div className="lg:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--bios-accent)]">
                Vista previa digital · {formatEdolarLabel(denomination)}
              </h3>
              <p className="text-xs text-[var(--bios-muted)]">
                Cada billete emitido recibe su propio código aleatorio único.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setPreviewCode(generateBanknoteCode(denomination))}
                className="bios-btn-ghost px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                Otro código
              </button>
              <a
                href={BANKNOTE_ARTWORK[denomination]}
                download={`imperial-bank-${denomination}-imperial-dollar-plantilla.jpg`}
                className="bios-btn px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                Plantilla vacía
              </a>
            </div>
          </div>

          <DigitalBillCard
            denomination={denomination}
            code={previewCode}
            note={note.trim() || undefined}
          />

          {lastBatchCodes.length > 0 && (
            <div className="border border-[var(--bios-positive)] bg-[var(--bios-bg)] p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[var(--bios-positive)]">
                  Último lote emitido ({lastBatchCodes.length} código
                  {lastBatchCodes.length === 1 ? '' : 's'}):
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPdfError('');
                      setPdfScope('lastBatch');
                      setPdfDenoms([...BANKNOTE_DENOMINATIONS]);
                      setPdfDialogOpen(true);
                    }}
                    className="bios-btn px-2.5 py-1 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <FileText className="w-3 h-3 shrink-0" />
                    Crear PDF
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyText(
                        lastBatchCodes.join('\n'),
                        `Se copiaron ${lastBatchCodes.length} códigos.`,
                      )
                    }
                    className="bios-btn-ghost px-2.5 py-1 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Copy className="w-3 h-3 shrink-0" />
                    Copiar todos
                  </button>
                </div>
              </div>
              <textarea
                readOnly
                rows={Math.min(4, Math.max(2, lastBatchCodes.length))}
                value={lastBatchCodes.join('\n')}
                className="bios-input w-full px-2.5 py-1.5 text-xs tabular-nums resize-none"
              />
            </div>
          )}
        </div>
      </div>

      {/* Minted Banknotes Ledger */}
      <div className="border border-[var(--bios-border-dim)] bg-[var(--bios-bg)]">
        <div className="p-3.5 border-b border-[var(--bios-border-dim)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as StatusFilter);
                setCurrentPage(1);
              }}
              aria-label="Filtrar por estado"
              className="bios-input px-2.5 py-1.5 text-xs"
            >
              <option value="all">Todos ({serverTotalCount})</option>
              <option value="active">Activos ({statusCounts.active})</option>
              <option value="redeemed">Canjeados ({statusCounts.redeemed})</option>
              <option value="discontinued">
                Descontinuados ({statusCounts.discontinued})
              </option>
              <option value="damaged">Dañados ({statusCounts.damaged})</option>
            </select>

            <select
              value={denomFilter === 'all' ? 'all' : String(denomFilter)}
              onChange={(e) => {
                setDenomFilter(
                  e.target.value === 'all'
                    ? 'all'
                    : (Number(e.target.value) as BanknoteDenomination),
                );
                setCurrentPage(1);
              }}
              aria-label="Filtrar por denominación"
              className="bios-input px-2.5 py-1.5 text-xs"
            >
              <option value="all">Todas las denominaciones</option>
              {BANKNOTE_DENOMINATIONS.map((val) => (
                <option key={val} value={String(val)}>
                  {formatEdolarLabel(val)}
                </option>
              ))}
            </select>

            <span className="text-xs text-[var(--bios-muted)] tabular-nums">
              Valor activo: <strong className="text-[var(--bios-accent)]">{formatEmpire(activeTotalCents)}</strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Buscar código o estudiante..."
              aria-label="Buscar billete"
              className="bios-input px-3 py-1.5 text-xs w-full lg:w-52"
            />
            <button
              type="button"
              onClick={handleOpenDupDialog}
              className="bios-btn-ghost px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <ScanSearch className="w-3.5 h-3.5 shrink-0" />
              Buscar repetidos
            </button>
            <button
              type="button"
              disabled={banknotes.length === 0}
              onClick={handleOpenPdfDialog}
              className="bios-btn px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              Crear documento PDF
            </button>
            <button
              type="button"
              disabled={filteredNotes.length === 0}
              onClick={handleExportCsv}
              className="bios-btn-ghost px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              CSV
            </button>
          </div>
        </div>

        {filteredNotes.length === 0 ? (
          <div className="p-8 text-center text-sm text-[var(--bios-muted)]">
            {banknotes.length === 0
              ? 'Aún no has emitido billetes digitales Imperial Dollar.'
              : 'No hay billetes con este filtro.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm border-collapse">
              <thead>
                <tr className="border-b border-[var(--bios-border-dim)] text-[var(--bios-accent)]">
                  <th className="text-left px-4 py-2 font-semibold whitespace-nowrap">
                    Código único
                  </th>
                  <th className="text-left px-3 py-2 font-semibold whitespace-nowrap">
                    Valor
                  </th>
                  <th className="text-left px-3 py-2 font-semibold whitespace-nowrap">
                    Estado
                  </th>
                  <th className="text-left px-3 py-2 font-semibold whitespace-nowrap">
                    Formato
                  </th>
                  <th className="text-left px-3 py-2 font-semibold whitespace-nowrap hidden md:table-cell">
                    Detalle
                  </th>
                  <th className="text-right px-4 py-2 font-semibold whitespace-nowrap">
                    Acciones
                  </th>
                </tr>
              </thead>
              <tbody>
                {paginatedNotes.map((bill) => (
                  <tr
                    key={bill.code}
                    className="group border-b border-[var(--bios-border-dim)]/40 hover:bg-white/5"
                  >
                    <td className="px-4 py-2 tabular-nums font-semibold whitespace-nowrap">
                      {bill.code}
                    </td>
                    <td className="px-3 py-2 tabular-nums whitespace-nowrap text-[var(--bios-accent)] font-semibold">
                      {formatEdolarLabel(bill.denomination)}
                    </td>
                    <td
                      className={`px-3 py-2 whitespace-nowrap font-semibold ${
                        bill.status === 'active'
                          ? 'text-[var(--bios-positive)]'
                          : bill.status === 'discontinued'
                            ? 'text-[var(--bios-accent)]'
                            : bill.status === 'damaged'
                              ? 'text-[var(--bios-negative)]'
                              : 'text-[var(--bios-muted)]'
                      }`}
                    >
                      {BANKNOTE_STATUS_LABELS[bill.status]}
                    </td>
                    <td
                      className={`px-3 py-2 whitespace-nowrap font-semibold ${
                        bill.printed
                          ? 'text-[var(--bios-accent)]'
                          : 'text-[var(--bios-muted)]'
                      }`}
                    >
                      {bill.printed ? 'Impreso' : 'Digital'}
                    </td>
                    <td className="px-3 py-2 hidden md:table-cell text-[var(--bios-muted)] max-w-[240px] truncate">
                      {bill.status === 'redeemed'
                        ? (() => {
                            const redeemedDate = bill.redeemedAt
                              ? bill.redeemedAt.toDate()
                              : null;
                            const renewAt = getBanknoteRenewalDate(redeemedDate);
                            const who = bill.redeemedByName
                              ? `Último: ${bill.redeemedByName}`
                              : 'Canjeado';
                            if (isBanknoteRenewed(redeemedDate)) {
                              return `Renovado · ${who}`;
                            }
                            return renewAt
                              ? `${who} · Renueva en ${formatRemainingRenewalTime(renewAt)}`
                              : who;
                          })()
                        : bill.note || '—'}
                    </td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={bill.printed || printingCode === bill.code}
                          onClick={() => {
                            void handlePrintSingleBanknote(bill);
                          }}
                          title={
                            bill.printed
                              ? 'Ya fue impreso: no se puede volver a imprimir para evitar copias repetidas'
                              : 'Imprimir este billete (uso único)'
                          }
                          aria-label={
                            bill.printed
                              ? `Billete ${bill.code} ya impreso y bloqueado`
                              : `Imprimir billete ${bill.code}`
                          }
                          className={`px-2 py-1 text-xs font-semibold flex items-center gap-1 whitespace-nowrap ${
                            bill.printed
                              ? 'bios-btn-ghost opacity-55 cursor-not-allowed'
                              : 'bios-btn cursor-pointer disabled:opacity-50 md:opacity-75 md:group-hover:opacity-100 md:focus-visible:opacity-100 transition-opacity'
                          }`}
                        >
                          {bill.printed ? (
                            <Lock className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <Printer className="w-3.5 h-3.5 shrink-0" />
                          )}
                          {bill.printed
                            ? 'Impreso'
                            : printingCode === bill.code
                              ? 'PDF...'
                              : 'Imprimir'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(bill)}
                          aria-label={`Editar billete ${bill.code}`}
                          className="bios-btn-ghost px-2 py-1 text-xs flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5 shrink-0" />
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => setViewTarget(bill)}
                          aria-label={`Ver billete ${bill.code}`}
                          className="bios-btn-ghost px-2 py-1 text-xs flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 shrink-0" />
                          Ver
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyText(bill.code, `Código copiado: ${bill.code}`)
                          }
                          aria-label={`Copiar código ${bill.code}`}
                          className="bios-btn-ghost px-2 py-1 text-xs cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        {bill.status !== 'redeemed' && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(bill)}
                            aria-label={`Borrar billete ${bill.code}`}
                            className="bios-btn-danger px-2 py-1 text-xs cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {(filteredNotes.length > 0 && (displayTotalPages > 1 || hasMoreBanknotes)) && (
          <div className="border-t border-[var(--bios-border-dim)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs tabular-nums">
            <span className="text-[var(--bios-muted)]">
              Mostrando {pageStartIdx + 1}–{pageStartIdx + paginatedNotes.length} de{' '}
              {visibleTotalCount} billetes
              {isFiltered && hasMoreBanknotes ? ' cargados' : ''}
            </span>

            <div className="flex items-center gap-1.5">
              {isFiltered && hasMoreBanknotes && (
                <button
                  type="button"
                  disabled={loadingMoreBanknotes}
                  onClick={() => {
                    void onLoadMoreBanknotes();
                  }}
                  className="bios-btn-ghost px-2.5 py-1 text-xs font-semibold cursor-pointer whitespace-nowrap mr-1"
                >
                  {loadingMoreBanknotes ? 'Cargando...' : 'Cargar más'}
                </button>
              )}

              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage(1)}
                aria-label="Primera página"
                className="bios-btn-ghost p-1 cursor-pointer disabled:opacity-40"
              >
                <ChevronsLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                aria-label="Página anterior"
                className="bios-btn-ghost p-1 cursor-pointer disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>

              <span
                aria-live="polite"
                className="border border-[var(--bios-border)] bg-[var(--bios-surface)] px-2.5 py-1 font-semibold text-[var(--bios-accent)] whitespace-nowrap"
              >
                {loadingMoreBanknotes
                  ? 'Cargando...'
                  : `${safePage} de ${displayTotalPages}`}
              </span>

              <button
                type="button"
                disabled={
                  loadingMoreBanknotes ||
                  (safePage >= totalLoadedPages && !hasMoreBanknotes)
                }
                onClick={() => {
                  void handleGoNextPage();
                }}
                aria-label="Página siguiente"
                className="bios-btn-ghost p-1 cursor-pointer disabled:opacity-40"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={safePage >= totalLoadedPages}
                onClick={() => setCurrentPage(totalLoadedPages)}
                aria-label="Última página cargada"
                className="bios-btn-ghost p-1 cursor-pointer disabled:opacity-40"
              >
                <ChevronsRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* View Single Digital Banknote Dialog */}
      <BiosDialog
        open={viewTarget !== null}
        title={viewTarget ? `Billete digital · ${viewTarget.code}` : ''}
        onClose={() => setViewTarget(null)}
      >
        {viewTarget && (
          <div className="space-y-4">
            <DigitalBillCard
              denomination={viewTarget.denomination}
              code={viewTarget.code}
              status={viewTarget.status}
              note={viewTarget.note || undefined}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--bios-muted)]">
              <span>
                {viewTarget.printed ? 'Impreso' : 'Digital'} ·{' '}
                {viewTarget.status === 'redeemed' && viewTarget.redeemedByName
                  ? `Canjeado por ${viewTarget.redeemedByName}`
                  : viewTarget.status === 'discontinued'
                    ? 'Descontinuado: retirado de circulación'
                    : viewTarget.status === 'damaged'
                      ? 'Dañado: marcado como inválido'
                      : viewTarget.printed
                        ? 'Listo para entregar y canjear una sola vez'
                        : 'Aún digital: imprímelo para habilitar su canje'}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={viewTarget.printed || printingCode === viewTarget.code}
                  onClick={() => {
                    void handlePrintSingleBanknote(viewTarget);
                  }}
                  title={
                    viewTarget.printed
                      ? 'Ya fue impreso: no se puede volver a imprimir'
                      : 'Imprimir billete una sola vez'
                  }
                  className={`bios-btn-ghost px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap ${
                    viewTarget.printed
                      ? 'opacity-55 cursor-not-allowed'
                      : 'cursor-pointer disabled:opacity-50'
                  }`}
                >
                  {viewTarget.printed ? (
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Printer className="w-3.5 h-3.5 shrink-0" />
                  )}
                  {viewTarget.printed
                    ? 'Ya impreso'
                    : printingCode === viewTarget.code
                      ? 'Preparando...'
                      : 'Imprimir billete'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleCopyText(
                      viewTarget.code,
                      `Código copiado: ${viewTarget.code}`,
                    )
                  }
                  className="bios-btn px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5 shrink-0" />
                  Copiar código
                </button>
              </div>
            </div>
          </div>
        )}
      </BiosDialog>

      {/* Edit Banknote Status & Note Dialog */}
      <BiosDialog
        open={editTarget !== null}
        title={editTarget ? `Configurar billete · ${editTarget.code}` : ''}
        onClose={() => {
          if (!editSaving) setEditTarget(null);
        }}
      >
        {editTarget && (
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-[var(--bios-accent)]">
                Estado del billete ({formatEdolarLabel(editTarget.denomination)})
              </p>
              <div className="grid grid-cols-2 gap-2">
                {(['active', 'discontinued', 'damaged', 'redeemed'] as const).map(
                  (st) => {
                    const selected = editStatus === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setEditStatus(st)}
                        className={`px-3 py-2 text-xs font-bold border cursor-pointer whitespace-nowrap ${
                          selected
                            ? 'bios-selected border-[var(--bios-border)]'
                            : 'border-[var(--bios-border-dim)] hover:bg-white/10 text-[var(--bios-fg)]'
                        }`}
                      >
                        {BANKNOTE_STATUS_LABELS[st]}
                      </button>
                    );
                  },
                )}
              </div>
              <p className="text-[11px] text-[var(--bios-muted)] leading-relaxed">
                {editStatus === 'active'
                  ? 'Válido para circular y canjearse una vez.'
                  : editStatus === 'discontinued'
                    ? 'Aparecerá como DESCONTINUADO al verificar su QR o ID y no podrá canjearse.'
                    : editStatus === 'damaged'
                      ? 'Aparecerá como DAÑADO al verificar su QR o ID y no podrá canjearse.'
                      : 'Aparecerá como CANJEADO y no podrá reutilizarse.'}
              </p>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-[var(--bios-accent)]">
                Formato del billete
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={editTarget.printed}
                  aria-pressed={!editPrinted}
                  onClick={() => setEditPrinted(false)}
                  className={`px-3 py-2 text-xs font-bold border whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                    !editPrinted
                      ? 'bios-selected border-[var(--bios-border)] cursor-pointer'
                      : 'border-[var(--bios-border-dim)] hover:bg-white/10 text-[var(--bios-fg)] cursor-pointer'
                  }`}
                >
                  Digital
                </button>
                <button
                  type="button"
                  aria-pressed={editPrinted}
                  onClick={() => setEditPrinted(true)}
                  className={`px-3 py-2 text-xs font-bold border cursor-pointer whitespace-nowrap ${
                    editPrinted
                      ? 'bios-selected border-[var(--bios-border)]'
                      : 'border-[var(--bios-border-dim)] hover:bg-white/10 text-[var(--bios-fg)]'
                  }`}
                >
                  Impreso
                </button>
              </div>
              {editTarget.printed && (
                <p className="text-[11px] text-[var(--bios-muted)] leading-relaxed flex items-center gap-1.5">
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>
                    Este billete ya fue impreso y está bloqueado para evitar dos
                    copias del mismo código.
                  </span>
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="edit-bill-note" className="block text-xs font-semibold">
                Etiqueta o motivo (opcional)
              </label>
              <input
                id="edit-bill-note"
                type="text"
                maxLength={80}
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="Ej. Serie vencida, billete roto, reemplazo..."
                className="bios-input w-full px-3 py-2 text-xs sm:text-sm"
              />
            </div>

            {editError && (
              <p
                role="alert"
                className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
              >
                {editError}
              </p>
            )}

            <div className="flex justify-end gap-3">
              <button
                type="button"
                disabled={editSaving}
                onClick={() => setEditTarget(null)}
                className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {editSaving ? 'Guardando...' : 'Guardar estado'}
              </button>
            </div>
          </form>
        )}
      </BiosDialog>

      {/* Delete Active Banknote Confirmation */}
      <BiosDialog
        open={deleteTarget !== null}
        title="Anular billete digital"
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-sm leading-relaxed">
              ¿Deseas anular el billete{' '}
              <strong>{deleteTarget.code}</strong> ({formatEdolarLabel(deleteTarget.denomination)})?
              Ya no podrá ser canjeado por ningún estudiante.
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="bios-btn-danger px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {deleting ? 'Anulando...' : 'Sí, anular billete'}
              </button>
            </div>
          </div>
        )}
      </BiosDialog>
      {/* Create Printable Multi-page PDF Dialog */}
      <BiosDialog
        open={pdfDialogOpen}
        title="Crear documento PDF de billetes"
        onClose={() => {
          if (!pdfGenerating) setPdfDialogOpen(false);
        }}
      >
        <div className="space-y-4">
          <p className="text-xs text-[var(--bios-muted)] leading-relaxed">
            Genera un PDF en <strong>hoja vertical normal (tamaño Carta)</strong> con
            márgenes seguros: todos los billetes salen del{' '}
            <strong>mismo tamaño real (156 × 79.4 mm)</strong>, hasta{' '}
            <strong>{BILLS_PER_PDF_PAGE} billetes por hoja</strong>, cada uno con su
            código único y líneas de corte reforzadas.
          </p>

          <div className="space-y-2 text-xs">
            {lastBatchCodes.length > 0 && (
              <label className="flex items-center gap-2.5 border border-[var(--bios-border-dim)] px-3 py-2.5 cursor-pointer hover:bg-white/5">
                <input
                  type="radio"
                  name="pdf-scope"
                  checked={pdfScope === 'lastBatch'}
                  onChange={() => setPdfScope('lastBatch')}
                />
                <span>
                  Solo el último lote emitido ({pdfUnprintedCounts.lastBatch} sin
                  imprimir)
                </span>
              </label>
            )}
            <label className="flex items-center gap-2.5 border border-[var(--bios-border-dim)] px-3 py-2.5 cursor-pointer hover:bg-white/5">
              <input
                type="radio"
                name="pdf-scope"
                checked={pdfScope === 'active'}
                onChange={() => setPdfScope('active')}
              />
              <span>
                Billetes activos ({pdfUnprintedCounts.active} sin imprimir)
              </span>
            </label>
            <label className="flex items-center gap-2.5 border border-[var(--bios-border-dim)] px-3 py-2.5 cursor-pointer hover:bg-white/5">
              <input
                type="radio"
                name="pdf-scope"
                checked={pdfScope === 'all'}
                onChange={() => setPdfScope('all')}
              />
              <span>
                Todos los billetes emitidos ({pdfUnprintedCounts.all} sin imprimir)
              </span>
            </label>
            {pdfSkippedPrintedCount > 0 && (
              <p className="border border-[var(--bios-accent)] px-3 py-2 text-[11px] text-[var(--bios-accent)] flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Se excluyen <strong>{pdfSkippedPrintedCount}</strong> billete
                  {pdfSkippedPrintedCount === 1 ? '' : 's'} ya impreso
                  {pdfSkippedPrintedCount === 1 ? '' : 's'} para evitar copias
                  repetidas.
                </span>
              </p>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--bios-accent)]">
                ¿Qué billetes quieres imprimir?
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setPdfError('');
                    setPdfDenoms([...BANKNOTE_DENOMINATIONS]);
                  }}
                  className="bios-btn-ghost px-2 py-1 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                >
                  Todos
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPdfError('');
                    setPdfDenoms([]);
                  }}
                  className="bios-btn-ghost px-2 py-1 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                >
                  Limpiar
                </button>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {BANKNOTE_DENOMINATIONS.map((val) => {
                const selected = pdfDenoms.includes(val);
                const count = pdfScopeDenomCounts[val];
                return (
                  <button
                    key={val}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => handleTogglePdfDenom(val)}
                    className={`px-2 py-2 text-xs font-bold border cursor-pointer tabular-nums flex flex-col items-center gap-0.5 ${
                      selected
                        ? 'bios-selected border-[var(--bios-border)]'
                        : 'border-[var(--bios-border-dim)] hover:bg-white/10 text-[var(--bios-fg)]'
                    } ${count === 0 ? 'opacity-55' : ''}`}
                  >
                    <span className="whitespace-nowrap">
                      {val === 1 ? '1 I$' : `${val} I$`}
                    </span>
                    <span className="text-[11px] font-medium opacity-85">
                      ({count})
                    </span>
                  </button>
                );
              })}
            </div>
            {pdfCandidateNotes.length === 0 && (
              <p className="text-[11px] text-[var(--bios-muted)]">
                {pdfDenoms.length === 0
                  ? 'Selecciona al menos una denominación para incluir en el PDF.'
                  : 'No hay billetes de las denominaciones seleccionadas en este grupo.'}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-semibold text-[var(--bios-accent)]">
              Formato de descarga
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <label className="flex items-start gap-2 border border-[var(--bios-border-dim)] px-3 py-2 cursor-pointer hover:bg-white/5">
                <input
                  type="radio"
                  name="pdf-sheet-mode"
                  checked={pdfSheetMode === 'single'}
                  onChange={() => setPdfSheetMode('single')}
                  className="mt-0.5 shrink-0"
                />
                <span>
                  <strong>1 hoja ({BILLS_PER_PDF_PAGE} billetes)</strong>
                  <span className="block text-[11px] text-[var(--bios-muted)]">
                    Solo los primeros {Math.min(BILLS_PER_PDF_PAGE, pdfCandidateNotes.length)} seleccionados
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 border border-[var(--bios-border-dim)] px-3 py-2 cursor-pointer hover:bg-white/5">
                <input
                  type="radio"
                  name="pdf-sheet-mode"
                  checked={pdfSheetMode === 'all'}
                  onChange={() => setPdfSheetMode('all')}
                  className="mt-0.5 shrink-0"
                />
                <span>
                  <strong>Todas las hojas</strong>
                  <span className="block text-[11px] text-[var(--bios-muted)]">
                    Los {pdfCandidateNotes.length} billetes seleccionados
                  </span>
                </span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <label className="flex items-start gap-2 border border-[var(--bios-border-dim)] px-3 py-2 cursor-pointer hover:bg-white/5">
                <input
                  type="radio"
                  name="pdf-back-mode"
                  checked={!pdfIncludeBack}
                  onChange={() => setPdfIncludeBack(false)}
                  className="mt-0.5 shrink-0"
                />
                <span>
                  <strong>Sin parte de atrás</strong>
                  <span className="block text-[11px] text-[var(--bios-muted)]">
                    Solo frente
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 border border-[var(--bios-border-dim)] px-3 py-2 cursor-pointer hover:bg-white/5">
                <input
                  type="radio"
                  name="pdf-back-mode"
                  checked={pdfIncludeBack}
                  onChange={() => setPdfIncludeBack(true)}
                  className="mt-0.5 shrink-0"
                />
                <span>
                  <strong>Con parte de atrás</strong>
                  <span className="block text-[11px] text-[var(--bios-muted)]">
                    Doble cara · centrado
                  </span>
                </span>
              </label>
            </div>
          </div>

          <div className="border border-[var(--bios-border-dim)] bg-white/5 px-3 py-2.5 text-[11px] leading-relaxed space-y-1">
            <p className="font-semibold text-[var(--bios-accent)]">
              Papel recomendado para imprimir:
            </p>
            <ul className="list-disc pl-4 space-y-0.5 text-[var(--bios-muted)]">
              <li>
                <strong className="text-[var(--bios-fg)]">Cartulina opalina o couche mate (180–250 g/m²):</strong>{' '}
                firmes al tacto y no se trasluce el reverso.
              </li>
              <li>
                <strong className="text-[var(--bios-fg)]">Papel fotográfico mate doble cara (180–220 g/m²):</strong>{' '}
                mejor nitidez para el código QR pequeño.
              </li>
              <li>
                <strong className="text-[var(--bios-fg)]">Bond grueso (120–160 g/m²):</strong>{' '}
                opción económica (evita bond delgado de 75 g/m² en doble cara).
              </li>
            </ul>
          </div>

          <div className="border-t border-[var(--bios-border-dim)] pt-3 flex items-center justify-between text-xs tabular-nums">
            <span className="text-[var(--bios-muted)]">Hojas a generar</span>
            <strong className="text-[var(--bios-accent)]">
              {pdfFinalNotes.length === 0
                ? '0 hojas'
                : (() => {
                    const fronts = Math.ceil(
                      pdfFinalNotes.length / BILLS_PER_PDF_PAGE,
                    );
                    const total = pdfIncludeBack ? fronts * 2 : fronts;
                    return `${total} ${total === 1 ? 'hoja' : 'hojas'} (${
                      pdfFinalNotes.length
                    } billetes${pdfIncludeBack ? ' · con reverso' : ' · solo frente'})`;
                  })()}
            </strong>
          </div>

          {pdfError && (
            <p
              role="alert"
              className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
            >
              {pdfError}
            </p>
          )}

          <div className="flex justify-end gap-3">
            <button
              type="button"
              disabled={pdfGenerating}
              onClick={() => setPdfDialogOpen(false)}
              className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={pdfGenerating || pdfFinalNotes.length === 0}
              onClick={handleGeneratePdf}
              className="bios-btn px-4 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              {pdfGenerating ? 'Generando PDF...' : 'Descargar PDF'}
            </button>
          </div>
        </div>
      </BiosDialog>

      {/* Duplicate Code Checker Dialog — scans all banknotes */}
      <BiosDialog
        open={dupDialogOpen}
        title="Buscador de códigos repetidos"
        onClose={() => {
          if (!dupScanningAll) setDupDialogOpen(false);
        }}
      >
        <div className="space-y-4">
          <p className="text-xs text-[var(--bios-muted)] leading-relaxed">
            Escanea automáticamente todos los billetes guardados en Firestore para
            comprobar que no exista ningún código o serial repetido. Además, cada
            nuevo billete se emite verificando atómicamente que su código sea único.
          </p>

          <div className="border border-[var(--bios-border-dim)] bg-[var(--bios-bg)] p-3.5 space-y-3 text-xs tabular-nums">
            {dupScanningAll ? (
              <div className="space-y-2 py-2 text-center">
                <p className="font-semibold text-[var(--bios-accent)]">
                  Escaneando todos los billetes...
                </p>
                <p className="text-[var(--bios-muted)]">
                  Revisados hasta ahora: <strong>{dupScannedCount}</strong>
                  {serverTotalCount > 0 ? ` de ${serverTotalCount}` : ''}
                </p>
              </div>
            ) : dupAudit ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[var(--bios-muted)]">
                    Total de billetes escaneados:{' '}
                    <strong className="text-[var(--bios-fg)]">
                      {dupAudit.totalChecked}
                    </strong>
                  </span>
                  <span className="text-[var(--bios-muted)]">
                    Códigos únicos:{' '}
                    <strong className="text-[var(--bios-accent)]">
                      {dupAudit.uniqueCodes}
                    </strong>
                  </span>
                </div>

                {dupScanError && (
                  <p
                    role="alert"
                    className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2"
                  >
                    {dupScanError} (Mostrando resultado parcial de los billetes cargados).
                  </p>
                )}

                {dupAudit.duplicateCodes.length === 0 &&
                dupAudit.duplicateSuffixes.length === 0 ? (
                  <p className="border border-[var(--bios-positive)] px-3 py-2.5 text-[var(--bios-positive)] font-semibold">
                    {dupAudit.totalChecked === 0
                      ? 'Todavía no hay billetes registrados en la base de datos.'
                      : `Sin repetidos: los ${dupAudit.uniqueCodes} códigos revisados son 100% distintos.`}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {dupAudit.duplicateCodes.length > 0 && (
                      <div className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] p-2.5 space-y-1">
                        <p className="font-semibold">
                          Códigos exactos repetidos ({dupAudit.duplicateCodes.length}):
                        </p>
                        <ul className="space-y-0.5 max-h-40 overflow-y-auto">
                          {dupAudit.duplicateCodes.map((entry) => (
                            <li key={entry.code}>
                              {entry.code} — {entry.count} veces
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {dupAudit.duplicateSuffixes.length > 0 && (
                      <div className="border border-[var(--bios-accent)] p-2.5 space-y-1">
                        <p className="font-semibold text-[var(--bios-accent)]">
                          Seriales compartidos entre distintas denominaciones (
                          {dupAudit.duplicateSuffixes.length}):
                        </p>
                        <ul className="space-y-0.5 text-[var(--bios-muted)] max-h-40 overflow-y-auto">
                          {dupAudit.duplicateSuffixes.map((entry) => (
                            <li key={entry.suffix}>
                              {entry.suffix}: {entry.codes.join(', ')}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <p className="text-[var(--bios-muted)]">Preparando escaneo...</p>
            )}
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              disabled={dupScanningAll}
              onClick={() => {
                void runFullDuplicateScan();
              }}
              className="bios-btn-ghost px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              Volver a escanear
            </button>
            <button
              type="button"
              disabled={dupScanningAll}
              onClick={() => setDupDialogOpen(false)}
              className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              Cerrar
            </button>
          </div>
        </div>
      </BiosDialog>
    </div>
  );
}
