import { useMemo, useState } from 'react';
import {
  Banknote,
  Copy,
  CreditCard,
  KeyRound,
  Lock,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unlock,
} from 'lucide-react';
import type {
  CardConfig,
  DigitalBanknote,
  EmpireAccount,
  StoreItem,
  StoreOrder,
} from '../types';
import { adminSetCardFrozen } from '../lib/cardService';
import {
  adminAdjustFunds,
  adminCreateStoreItem,
  adminDeleteStoreItem,
  adminDeleteStudentAccount,
  adminReviewItemImage,
  adminSetOrderStatus,
  adminSetStudentFrozen,
  adminUpdateStoreItem,
} from '../lib/empireService';
import {
  formatEmpire,
  formatShortDate,
  LIMITS,
  maskEmpire,
  ORDER_STATUS_LABELS,
  parseAmountToCents,
  sanitizeUiError,
} from '../lib/validation';
import {
  ADMIN_KEY_MIN_LENGTH,
  ADMIN_KEY_TTL_DAYS,
  generateSuperLongAdminKey,
  getAdminKeyDaysRemaining,
  getAdminKeyExpirationDate,
  saveAdminKeyConfig,
  type AdminKeyConfig,
} from '../lib/adminKey';
import { AnimatedEmpireAmount } from './AnimatedEmpireAmount';
import { BiosDialog } from './BiosDialog';
import { BanknotesStudio } from './BanknotesStudio';
import { MintAllocationDialog } from './MintAllocationDialog';
import { AdminChatReportsPanel } from './AdminChatReportsPanel';
import { AdminInterfacePanel } from './AdminInterfacePanel';
import type { UiMode } from '../lib/uiMode';
import {
  adminEmitSelfWithBanknotes,
  fetchAdminMintAllocations,
  previewSelfEmitPlan,
  type MintAllocation,
} from '../lib/adminSelfEmit';
import type { AutoMintController } from '../lib/autoMint';

interface AdminViewProps {
  adminUid: string;
  keyConfig: AdminKeyConfig | null;
  onKeyConfigChange: (config: AdminKeyConfig) => void;
  students: EmpireAccount[];
  cardConfigs: Record<string, CardConfig>;
  items: StoreItem[];
  orders: StoreOrder[];
  banknotes: DigitalBanknote[];
  totalBanknotesCount: number;
  hasMoreBanknotes: boolean;
  loadingMoreBanknotes: boolean;
  onLoadMoreBanknotes: () => Promise<boolean>;
  onRefreshBanknotesCount: () => void;
  onBanknoteUpdatedLocal: (bill: DigitalBanknote) => void;
  onBanknoteDeletedLocal: (code: string) => void;
  autoMint: AutoMintController;
  loading: boolean;
  showBalances: boolean;
  onLockAdmin: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
  uiMode: UiMode;
  onChangeUiMode: (mode: UiMode) => Promise<void>;
}

type AdminSection =
  | 'students'
  | 'banknotes'
  | 'store'
  | 'orders'
  | 'safety'
  | 'interface';
type OrderFilter = 'all' | 'pending' | 'delivered';

interface FundDialogState {
  student: EmpireAccount;
  kind: 'mint' | 'debit';
}

interface ItemFormState {
  title: string;
  description: string;
  category: string;
  price: string;
  stock: string;
  available: boolean;
}

const EMPTY_ITEM_FORM: ItemFormState = {
  title: '',
  description: '',
  category: 'General',
  price: '',
  stock: '1',
  available: true,
};

export function AdminView({
  adminUid,
  keyConfig,
  onKeyConfigChange,
  students,
  cardConfigs,
  items,
  orders,
  banknotes,
  totalBanknotesCount,
  hasMoreBanknotes,
  loadingMoreBanknotes,
  onLoadMoreBanknotes,
  onRefreshBanknotesCount,
  onBanknoteUpdatedLocal,
  onBanknoteDeletedLocal,
  autoMint,
  loading,
  showBalances,
  onLockAdmin,
  onNotify,
  uiMode,
  onChangeUiMode,
}: AdminViewProps) {
  const [section, setSection] = useState<AdminSection>('students');
  const [studentSearch, setStudentSearch] = useState('');
  const [orderFilter, setOrderFilter] = useState<OrderFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Fund emit/debit dialog
  const [fundDialog, setFundDialog] = useState<FundDialogState | null>(null);
  const [fundAmount, setFundAmount] = useState('');
  const [fundConcept, setFundConcept] = useState('');
  const [fundError, setFundError] = useState('');
  const [fundSubmitting, setFundSubmitting] = useState(false);
  const [selfEmitVerifiedCents, setSelfEmitVerifiedCents] = useState<number | null>(
    null,
  );

  // Admin self-emission assigned bill IDs viewer
  const [allocDialogOpen, setAllocDialogOpen] = useState(false);
  const [allocations, setAllocations] = useState<MintAllocation[]>([]);
  const [activeAllocTxId, setActiveAllocTxId] = useState<string | null>(null);
  const [allocLoading, setAllocLoading] = useState(false);

  // Delete student dialog
  const [deleteStudentTarget, setDeleteStudentTarget] =
    useState<EmpireAccount | null>(null);
  const [deleteStudentSubmitting, setDeleteStudentSubmitting] = useState(false);

  // Store item create/edit dialog
  const [itemDialogOpen, setItemDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<StoreItem | null>(null);
  const [itemForm, setItemForm] = useState<ItemFormState>(EMPTY_ITEM_FORM);
  const [itemError, setItemError] = useState('');
  const [itemSubmitting, setItemSubmitting] = useState(false);

  // Delete store item dialog
  const [deleteItemTarget, setDeleteItemTarget] = useState<StoreItem | null>(
    null,
  );
  const [deleteItemSubmitting, setDeleteItemSubmitting] = useState(false);

  // Rotate admin access key dialog
  const [rotateOpen, setRotateOpen] = useState(false);
  const [newKeyDraft, setNewKeyDraft] = useState('');
  const [newKeySaved, setNewKeySaved] = useState(false);
  const [rotateError, setRotateError] = useState('');
  const [rotateSubmitting, setRotateSubmitting] = useState(false);

  const totalCirculatingCents = useMemo(
    () => students.reduce((acc, s) => acc + s.balanceCents, 0),
    [students],
  );
  const pendingOrdersCount = useMemo(
    () => orders.filter((o) => o.status === 'pending').length,
    [orders],
  );

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.displayName.toLowerCase().includes(q) ||
        s.accountCode.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q),
    );
  }, [studentSearch, students]);

  const filteredOrders = useMemo(() => {
    if (orderFilter === 'all') return orders;
    return orders.filter((o) => o.status === orderFilter);
  }, [orderFilter, orders]);

  const isSelfMint = Boolean(
    fundDialog &&
      fundDialog.kind === 'mint' &&
      fundDialog.student.ownerId === adminUid,
  );

  const parsedFundCents = useMemo(
    () => parseAmountToCents(fundAmount),
    [fundAmount],
  );

  const selfEmitPlan = useMemo(() => {
    if (!isSelfMint || parsedFundCents === null || parsedFundCents <= 0) {
      return null;
    }
    return previewSelfEmitPlan(parsedFundCents, banknotes);
  }, [banknotes, isSelfMint, parsedFundCents]);

  const isSelfEmitVerified =
    isSelfMint &&
    parsedFundCents !== null &&
    parsedFundCents > 0 &&
    selfEmitVerifiedCents === parsedFundCents;

  const openFundDialog = (student: EmpireAccount, kind: 'mint' | 'debit') => {
    setFundDialog({ student, kind });
    setFundAmount('');
    setFundConcept('');
    setFundError('');
    setSelfEmitVerifiedCents(null);
  };

  const openAllocationsViewer = async (focusTxId?: string) => {
    setAllocDialogOpen(true);
    if (focusTxId) setActiveAllocTxId(focusTxId);
    setAllocLoading(true);
    try {
      const list = await fetchAdminMintAllocations(adminUid);
      setAllocations(list);
      if (!focusTxId && list.length > 0) {
        setActiveAllocTxId(list[0].txId);
      }
    } catch (err) {
      onNotify(sanitizeUiError(err), 'err');
    } finally {
      setAllocLoading(false);
    }
  };

  const handleFundSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fundDialog) return;
    setFundError('');

    const cents = parseAmountToCents(fundAmount);
    if (cents === null || cents <= 0) {
      setFundError('Ingresa un monto válido mayor a I$ 0.00.');
      return;
    }
    if (fundDialog.kind === 'debit' && cents > fundDialog.student.balanceCents) {
      setFundError('El descuento supera el saldo actual del estudiante.');
      return;
    }
    if (isSelfMint && selfEmitVerifiedCents !== cents) {
      setFundError(
        'Pulsa primero el botón "Verificar emisión (Admin)" para autorizar el monto exacto y sus billetes.',
      );
      return;
    }

    setFundSubmitting(true);
    try {
      if (isSelfMint) {
        const res = await adminEmitSelfWithBanknotes({
          adminAccount: fundDialog.student,
          amountCents: cents,
          concept: fundConcept,
          existingBanknotes: banknotes,
        });
        res.updatedBanknotes.forEach((b) => onBanknoteUpdatedLocal(b));
        res.createdBanknotes.forEach((b) => onBanknoteUpdatedLocal(b));
        if (res.createdBanknotes.length > 0 || res.updatedBanknotes.length > 0) {
          onRefreshBanknotesCount();
        }
        setAllocations((prev) => [
          res.allocation,
          ...prev.filter((a) => a.txId !== res.allocation.txId),
        ]);
        setActiveAllocTxId(res.allocation.txId);
        setFundDialog(null);
        setSelfEmitVerifiedCents(null);
        setAllocDialogOpen(true);
        onNotify(
          `Emitidos ${formatEmpire(cents)} con ${res.allocation.totalBills.toLocaleString('es-MX')} billetes con ID único.`,
        );
        return;
      }

      await adminAdjustFunds(
        fundDialog.student.ownerId,
        fundDialog.kind,
        cents,
        fundConcept,
      );
      onNotify(
        fundDialog.kind === 'mint'
          ? `Se emitieron ${formatEmpire(cents)} a ${fundDialog.student.displayName}.`
          : `Se descontaron ${formatEmpire(cents)} a ${fundDialog.student.displayName}.`,
      );
      setFundDialog(null);
    } catch (err) {
      setFundError(sanitizeUiError(err));
    } finally {
      setFundSubmitting(false);
    }
  };

  const handleToggleFrozen = async (student: EmpireAccount) => {
    setBusyId(student.ownerId);
    try {
      await adminSetStudentFrozen(student.ownerId, !student.frozen);
      onNotify(
        student.frozen
          ? `Cuenta de ${student.displayName} reactivada.`
          : `Cuenta de ${student.displayName} congelada.`,
      );
    } catch (err) {
      onNotify(sanitizeUiError(err), 'err');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleCardFrozen = async (student: EmpireAccount) => {
    const isCardFrozen = cardConfigs[student.ownerId]?.adminFrozen === true;
    setBusyId(student.ownerId);
    try {
      await adminSetCardFrozen(student, !isCardFrozen);
      onNotify(
        isCardFrozen
          ? `Tarjeta QR de ${student.displayName} descongelada.`
          : `Tarjeta QR de ${student.displayName} congelada.`,
      );
    } catch (err) {
      onNotify(sanitizeUiError(err), 'err');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDeleteStudent = async () => {
    if (!deleteStudentTarget) return;
    setDeleteStudentSubmitting(true);
    try {
      await adminDeleteStudentAccount(deleteStudentTarget);
      onNotify(`Cuenta eliminada: ${deleteStudentTarget.displayName}.`);
      setDeleteStudentTarget(null);
    } catch (err) {
      onNotify(sanitizeUiError(err), 'err');
    } finally {
      setDeleteStudentSubmitting(false);
    }
  };

  const openCreateItem = () => {
    setEditingItem(null);
    setItemForm(EMPTY_ITEM_FORM);
    setItemError('');
    setItemDialogOpen(true);
  };

  const openEditItem = (item: StoreItem) => {
    setEditingItem(item);
    setItemForm({
      title: item.title,
      description: item.description,
      category: item.category,
      price: (item.priceCents / 100).toFixed(2),
      stock: String(item.stock),
      available: item.available,
    });
    setItemError('');
    setItemDialogOpen(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setItemError('');

    const title = itemForm.title.trim();
    if (
      title.length < LIMITS.ITEM_TITLE_MIN ||
      title.length > LIMITS.ITEM_TITLE_MAX
    ) {
      setItemError('El título debe tener entre 2 y 60 caracteres.');
      return;
    }
    const priceCents = parseAmountToCents(itemForm.price);
    if (priceCents === null || priceCents <= 0) {
      setItemError('Ingresa un precio válido mayor a I$ 0.00.');
      return;
    }
    const stock = Number(itemForm.stock);
    if (!Number.isInteger(stock) || stock < 0 || stock > LIMITS.STOCK_MAX) {
      setItemError('El stock debe ser un entero entre 0 y 100,000.');
      return;
    }

    const payload = {
      title,
      description: itemForm.description.trim(),
      category: itemForm.category.trim() || 'General',
      priceCents,
      stock,
      available: itemForm.available,
    };

    setItemSubmitting(true);
    try {
      if (editingItem) {
        await adminUpdateStoreItem(editingItem.id, payload);
        onNotify(`Artículo actualizado: ${title}.`);
      } else {
        await adminCreateStoreItem(payload);
        onNotify(`Artículo publicado: ${title}.`);
      }
      setItemDialogOpen(false);
    } catch (err) {
      setItemError(sanitizeUiError(err));
    } finally {
      setItemSubmitting(false);
    }
  };

  const handleToggleItemAvailable = async (item: StoreItem) => {
    setBusyId(item.id);
    try {
      await adminUpdateStoreItem(item.id, {
        title: item.title,
        description: item.description,
        category: item.category,
        priceCents: item.priceCents,
        stock: item.stock,
        available: !item.available,
      });
      onNotify(
        item.available
          ? `Artículo pausado: ${item.title}.`
          : `Artículo activado: ${item.title}.`,
      );
    } catch (err) {
      onNotify(sanitizeUiError(err), 'err');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDeleteItem = async () => {
    if (!deleteItemTarget) return;
    setDeleteItemSubmitting(true);
    try {
      await adminDeleteStoreItem(deleteItemTarget.id);
      onNotify(`Artículo eliminado: ${deleteItemTarget.title}.`);
      setDeleteItemTarget(null);
    } catch (err) {
      onNotify(sanitizeUiError(err), 'err');
    } finally {
      setDeleteItemSubmitting(false);
    }
  };

  const handleToggleOrderStatus = async (order: StoreOrder) => {
    setBusyId(order.id);
    const next = order.status === 'pending' ? 'delivered' : 'pending';
    try {
      await adminSetOrderStatus(order.id, next);
      onNotify(
        next === 'delivered'
          ? `Pedido de ${order.buyerName} marcado como entregado.`
          : `Pedido de ${order.buyerName} reabierto como pendiente.`,
      );
    } catch (err) {
      onNotify(sanitizeUiError(err), 'err');
    } finally {
      setBusyId(null);
    }
  };

  const openRotateKey = () => {
    setNewKeyDraft(generateSuperLongAdminKey());
    setNewKeySaved(false);
    setRotateError('');
    setRotateOpen(true);
  };

  const handleCopyNewKey = async () => {
    try {
      await navigator.clipboard.writeText(newKeyDraft);
      onNotify('Nueva llave copiada al portapapeles.');
    } catch {
      onNotify('No se pudo copiar automáticamente. Selecciónala manualmente.', 'err');
    }
  };

  const handleRotateKeySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRotateError('');
    if (newKeyDraft.replace(/\s+/g, '').trim().length < ADMIN_KEY_MIN_LENGTH) {
      setRotateError(
        `La llave debe tener al menos ${ADMIN_KEY_MIN_LENGTH} caracteres.`,
      );
      return;
    }
    if (!newKeySaved) {
      setRotateError('Confirma que guardaste la nueva llave antes de reemplazarla.');
      return;
    }
    setRotateSubmitting(true);
    try {
      const updated = await saveAdminKeyConfig(adminUid, newKeyDraft);
      onKeyConfigChange(updated);
      setRotateOpen(false);
      onNotify(
        `Llave de Dirección reemplazada. Próxima renovación en ${ADMIN_KEY_TTL_DAYS} días.`,
      );
    } catch (err) {
      setRotateError(sanitizeUiError(err));
    } finally {
      setRotateSubmitting(false);
    }
  };

  const keyDaysLeft = keyConfig ? getAdminKeyDaysRemaining(keyConfig) : null;
  const keyExpDate = keyConfig ? getAdminKeyExpirationDate(keyConfig) : null;

  return (
    <section className="bios-frame-single">
      <div className="bios-bar flex flex-wrap items-center justify-between gap-3 px-4 py-2">
        <h2 className="text-sm font-semibold">Panel de Dirección — Imperial Bank</h2>
        <div className="flex flex-wrap items-center gap-2">
          {keyDaysLeft !== null && (
            <span
              title={`Próxima renovación obligatoria: ${keyExpDate}`}
              className="text-xs font-medium tabular-nums"
            >
              Llave: {keyDaysLeft}d
            </span>
          )}
          <button
            type="button"
            onClick={openRotateKey}
            className="text-xs font-semibold px-2 py-1 border border-black/40 hover:bg-black/15 flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <KeyRound className="w-3.5 h-3.5 shrink-0" />
            Rotar llave
          </button>
          <button
            type="button"
            onClick={onLockAdmin}
            className="text-xs font-semibold px-2 py-1 border border-black/40 hover:bg-black/15 flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Lock className="w-3.5 h-3.5 shrink-0" />
            Bloquear
          </button>
        </div>
      </div>

      {/* Summary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 border-b border-[var(--bios-border-dim)]">
        <div className="px-5 py-3.5 sm:border-r border-b sm:border-b-0 border-[var(--bios-border-dim)]/50">
          <p className="text-xs text-[var(--bios-muted)]">Imperial Dollars en circulación</p>
          <p className="font-bios-display text-4xl leading-none text-[var(--bios-accent)] tabular-nums mt-1">
            <AnimatedEmpireAmount
              cents={totalCirculatingCents}
              showBalances={showBalances}
            />
          </p>
        </div>
        <div className="px-5 py-3.5 sm:border-r border-b sm:border-b-0 border-[var(--bios-border-dim)]/50">
          <p className="text-xs text-[var(--bios-muted)]">Cuentas de estudiantes</p>
          <p className="font-bios-display text-4xl leading-none text-[var(--bios-fg)] tabular-nums mt-1">
            {students.length}
          </p>
        </div>
        <div className="px-5 py-3.5">
          <p className="text-xs text-[var(--bios-muted)]">Pedidos pendientes</p>
          <p className="font-bios-display text-4xl leading-none text-[var(--bios-fg)] tabular-nums mt-1">
            {pendingOrdersCount}
          </p>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="p-4 border-b border-[var(--bios-border-dim)] flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap border border-[var(--bios-border)] w-fit">
          <button
            type="button"
            onClick={() => setSection('students')}
            className={`px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
              section === 'students' ? 'bios-selected' : 'hover:bg-white/10'
            }`}
          >
            Estudiantes ({students.length})
          </button>
          <button
            type="button"
            onClick={() => setSection('banknotes')}
            className={`px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
              section === 'banknotes' ? 'bios-selected' : 'hover:bg-white/10'
            }`}
          >
            Billetes ({Math.max(banknotes.length, totalBanknotesCount)})
          </button>
          <button
            type="button"
            onClick={() => setSection('store')}
            className={`px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
              section === 'store' ? 'bios-selected' : 'hover:bg-white/10'
            }`}
          >
            Tienda ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setSection('orders')}
            className={`px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
              section === 'orders' ? 'bios-selected' : 'hover:bg-white/10'
            }`}
          >
            Pedidos ({orders.length})
          </button>
          <button
            type="button"
            onClick={() => setSection('safety')}
            className={`px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
              section === 'safety' ? 'bios-selected' : 'hover:bg-black/10'
            }`}
          >
            Seguridad chat
          </button>
          <button
            type="button"
            onClick={() => setSection('interface')}
            className={`px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
              section === 'interface' ? 'bios-selected' : 'hover:bg-black/10'
            }`}
          >
            Interfaz
          </button>
        </div>

        {section === 'students' && (
          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            <input
              type="search"
              value={studentSearch}
              onChange={(e) => setStudentSearch(e.target.value)}
              placeholder="Buscar nombre, código o correo..."
              aria-label="Buscar estudiante"
              className="bios-input px-3 py-1.5 text-xs flex-1 md:w-64"
            />
            <button
              type="button"
              onClick={() => void openAllocationsViewer()}
              className="bios-btn-ghost px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Banknote className="w-3.5 h-3.5 shrink-0" />
              Mis billetes (IDs)
            </button>
          </div>
        )}

        {section === 'store' && (
          <button
            type="button"
            onClick={openCreateItem}
            className="bios-btn px-4 py-1.5 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap w-fit"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            Nuevo artículo
          </button>
        )}

        {section === 'orders' && (
          <select
            value={orderFilter}
            onChange={(e) => setOrderFilter(e.target.value as OrderFilter)}
            aria-label="Filtrar pedidos"
            className="bios-input px-2.5 py-1.5 text-xs w-fit"
          >
            <option value="all">Todos los pedidos</option>
            <option value="pending">Solo pendientes</option>
            <option value="delivered">Solo entregados</option>
          </select>
        )}
      </div>

      {/* Content */}
      {section === 'interface' ? (
        <AdminInterfacePanel uiMode={uiMode} onChangeUiMode={onChangeUiMode} />
      ) : section === 'safety' ? (
        <AdminChatReportsPanel onNotify={onNotify} />
      ) : section === 'banknotes' ? (
        <BanknotesStudio
          adminUid={adminUid}
          banknotes={banknotes}
          totalBanknotesCount={Math.max(banknotes.length, totalBanknotesCount)}
          hasMoreBanknotes={hasMoreBanknotes}
          loadingMoreBanknotes={loadingMoreBanknotes}
          onLoadMoreBanknotes={onLoadMoreBanknotes}
          onRefreshBanknotesCount={onRefreshBanknotesCount}
          onBanknoteUpdatedLocal={onBanknoteUpdatedLocal}
          onBanknoteDeletedLocal={onBanknoteDeletedLocal}
          autoMint={autoMint}
          onNotify={onNotify}
        />
      ) : loading ? (
        <div className="p-4 space-y-2">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-10 bg-white/10 border border-[var(--bios-border-dim)]"
            />
          ))}
        </div>
      ) : section === 'students' ? (
        filteredStudents.length === 0 ? (
          <div className="p-8 text-center text-sm text-[var(--bios-muted)]">
            {students.length === 0
              ? 'Aún no hay usuarios registrados en Imperial Bank.'
              : 'No se encontraron usuarios con ese filtro.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm border-collapse">
              <thead>
                <tr className="border-b border-[var(--bios-border-dim)] text-[var(--bios-accent)]">
                  <th className="text-left px-4 py-2.5 font-semibold whitespace-nowrap">
                    Estudiante
                  </th>
                  <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">
                    Código
                  </th>
                  <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap hidden xl:table-cell">
                    Correo
                  </th>
                  <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">
                    Saldo
                  </th>
                  <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">
                    Estado
                  </th>
                  <th className="text-right px-4 py-2.5 font-semibold whitespace-nowrap">
                    Acciones
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredStudents.map((student) => {
                  const busy = busyId === student.ownerId;
                  const cardCfg = cardConfigs[student.ownerId];
                  const isCardFrozen = cardCfg?.adminFrozen === true;
                  return (
                    <tr
                      key={student.ownerId}
                      className="border-b border-[var(--bios-border-dim)]/40 hover:bg-white/5"
                    >
                      <td className="px-4 py-2.5 max-w-[200px]">
                        <p className="font-semibold truncate">
                          {student.fullName || student.displayName}
                        </p>
                        {(student.age || student.gender) && (
                          <p className="text-[11px] text-[var(--bios-muted)] truncate tabular-nums">
                            {student.age ? `${student.age} años` : ''}
                            {student.age && student.gender ? ' · ' : ''}
                            {student.gender || ''}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums whitespace-nowrap text-[var(--bios-muted)]">
                        {student.accountCode}
                      </td>
                      <td className="px-3 py-2.5 hidden xl:table-cell text-[var(--bios-muted)] max-w-[200px] truncate">
                        {student.email}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-semibold whitespace-nowrap text-[var(--bios-accent)]">
                        <AnimatedEmpireAmount
                          cents={student.balanceCents}
                          showBalances={showBalances}
                          showDelta={false}
                          resetKey={student.ownerId}
                        />
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <p
                          className={`font-semibold ${
                            student.frozen
                              ? 'text-[var(--bios-negative)]'
                              : 'text-[var(--bios-positive)]'
                          }`}
                        >
                          {student.frozen ? 'Congelada' : 'Activa'}
                        </p>
                        <p
                          className={`text-[11px] ${
                            isCardFrozen
                              ? 'text-[var(--bios-negative)] font-semibold'
                              : 'text-[var(--bios-muted)]'
                          }`}
                        >
                          Tarjeta: {isCardFrozen ? 'Congelada' : 'Activa'}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => openFundDialog(student, 'mint')}
                            className="bios-btn px-2 py-1 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <Plus className="w-3 h-3 shrink-0" />
                            Emitir
                          </button>
                          <button
                            type="button"
                            disabled={busy || student.balanceCents === 0}
                            onClick={() => openFundDialog(student, 'debit')}
                            className="bios-btn-ghost px-2 py-1 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <Minus className="w-3 h-3 shrink-0" />
                            Descontar
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleToggleCardFrozen(student)}
                            title={
                              isCardFrozen
                                ? 'Descongelar tarjeta QR'
                                : 'Congelar tarjeta QR'
                            }
                            aria-label={
                              isCardFrozen
                                ? `Activar tarjeta de ${student.displayName}`
                                : `Congelar tarjeta de ${student.displayName}`
                            }
                            className={`px-2 py-1 text-xs font-semibold border flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                              isCardFrozen
                                ? 'border-[var(--bios-negative)] text-[var(--bios-negative)] hover:bg-white/10'
                                : 'border-[var(--bios-border-dim)] hover:bg-white/10'
                            }`}
                          >
                            <CreditCard className="w-3 h-3 shrink-0" />
                            {isCardFrozen ? 'Activar tarj.' : 'Congelar tarj.'}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleToggleFrozen(student)}
                            aria-label={
                              student.frozen
                                ? `Reactivar cuenta de ${student.displayName}`
                                : `Congelar cuenta de ${student.displayName}`
                            }
                            className="bios-btn-ghost px-2 py-1 text-xs cursor-pointer"
                          >
                            {student.frozen ? (
                              <Unlock className="w-3.5 h-3.5" />
                            ) : (
                              <Lock className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setDeleteStudentTarget(student)}
                            aria-label={`Quitar cuenta de ${student.displayName}`}
                            className="bios-btn-danger px-2 py-1 text-xs cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : section === 'store' ? (
        items.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm text-[var(--bios-muted)]">
              No hay artículos publicados en la Tienda Imperial Bank.
            </p>
            <button
              type="button"
              onClick={openCreateItem}
              className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Crear primer artículo
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm border-collapse">
              <thead>
                <tr className="border-b border-[var(--bios-border-dim)] text-[var(--bios-accent)]">
                  <th className="text-left px-4 py-2.5 font-semibold whitespace-nowrap">
                    Artículo
                  </th>
                  <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">
                    Categoría
                  </th>
                  <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">
                    Precio
                  </th>
                  <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">
                    Stock
                  </th>
                  <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">
                    Estado
                  </th>
                  <th className="text-right px-4 py-2.5 font-semibold whitespace-nowrap">
                    Acciones
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const busy = busyId === item.id;
                  return (
                    <tr
                      key={item.id}
                      className="border-b border-[var(--bios-border-dim)]/40 hover:bg-white/5"
                    >
                      <td className="px-4 py-2.5 max-w-[220px]">
                        <p className="font-semibold truncate">{item.title}</p>
                        {item.description && (
                          <p className="text-xs text-[var(--bios-muted)] truncate">
                            {item.description}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-[var(--bios-muted)]">
                        {item.category}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap font-semibold text-[var(--bios-accent)]">
                        {formatEmpire(item.priceCents)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                        {item.stock}
                      </td>
                      <td
                        className={`px-3 py-2.5 whitespace-nowrap font-semibold ${
                          item.available
                            ? 'text-[var(--bios-positive)]'
                            : 'text-[var(--bios-muted)]'
                        }`}
                      >
                        {item.available ? 'Disponible' : 'Pausado'}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {(item.imageDataUrl || item.imageUrl) && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                setBusyId(item.id);
                                try {
                                  const nextStatus =
                                    item.imageVerificationStatus === 'verified'
                                      ? 'rejected'
                                      : 'verified';
                                  await adminReviewItemImage(
                                    item.id,
                                    nextStatus,
                                    nextStatus === 'verified'
                                      ? 'Foto real aprobada por Dirección.'
                                      : 'Foto rechazada por Dirección. Sube una fotografía real.',
                                  );
                                  onNotify(
                                    nextStatus === 'verified'
                                      ? 'Foto marcada como verificada.'
                                      : 'Foto marcada como rechazada.',
                                  );
                                } catch (err) {
                                  onNotify(sanitizeUiError(err), 'err');
                                } finally {
                                  setBusyId(null);
                                }
                              }}
                              className={`bios-btn-ghost px-2 py-1 text-xs cursor-pointer whitespace-nowrap ${
                                item.imageVerificationStatus === 'verified'
                                  ? 'text-[var(--bios-negative)]'
                                  : 'text-[var(--bios-positive)]'
                              }`}
                            >
                              {item.imageVerificationStatus === 'verified'
                                ? 'Rechazar foto'
                                : 'Verificar foto'}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => openEditItem(item)}
                            className="bios-btn-ghost px-2 py-1 text-xs flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <Pencil className="w-3 h-3 shrink-0" />
                            Editar
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleToggleItemAvailable(item)}
                            className="bios-btn-ghost px-2.5 py-1 text-xs cursor-pointer whitespace-nowrap"
                          >
                            {item.available ? 'Pausar' : 'Activar'}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setDeleteItemTarget(item)}
                            aria-label={`Eliminar artículo ${item.title}`}
                            className="bios-btn-danger px-2 py-1 text-xs cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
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
          No hay pedidos para mostrar con este filtro.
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
                  Comprador
                </th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">
                  Artículo
                </th>
                <th className="text-right px-3 py-2.5 font-semibold whitespace-nowrap">
                  Total
                </th>
                <th className="text-left px-3 py-2.5 font-semibold whitespace-nowrap">
                  Estado
                </th>
                <th className="text-right px-4 py-2.5 font-semibold whitespace-nowrap">
                  Acción
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredOrders.map((order) => {
                const busy = busyId === order.id;
                return (
                  <tr
                    key={order.id}
                    className="border-b border-[var(--bios-border-dim)]/40 hover:bg-white/5"
                  >
                    <td className="px-4 py-2.5 tabular-nums whitespace-nowrap text-[var(--bios-muted)]">
                      {formatShortDate(order.createdAt ? order.createdAt.toDate() : null)}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      {order.buyerName}{' '}
                      <span className="text-[var(--bios-muted)] text-xs">
                        ({order.buyerAccountCode})
                      </span>
                    </td>
                    <td className="px-3 py-2.5 max-w-[220px]">
                      <p className="truncate">
                        {order.quantity}× {order.itemTitle}
                      </p>
                      {order.note && (
                        <p className="text-xs text-[var(--bios-muted)] truncate">
                          {order.note}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-semibold whitespace-nowrap text-[var(--bios-accent)]">
                      {maskEmpire(showBalances, order.totalCents)}
                    </td>
                    <td
                      className={`px-3 py-2.5 whitespace-nowrap font-semibold ${
                        order.status === 'delivered'
                          ? 'text-[var(--bios-positive)]'
                          : 'text-[var(--bios-accent)]'
                      }`}
                    >
                      {ORDER_STATUS_LABELS[order.status]}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleToggleOrderStatus(order)}
                        className={
                          order.status === 'pending'
                            ? 'bios-btn px-3 py-1 text-xs font-semibold cursor-pointer whitespace-nowrap'
                            : 'bios-btn-ghost px-3 py-1 text-xs font-semibold cursor-pointer whitespace-nowrap'
                        }
                      >
                        {order.status === 'pending'
                          ? 'Marcar entregado'
                          : 'Reabrir pendiente'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Emit / Debit Funds Dialog */}
      <BiosDialog
        open={fundDialog !== null}
        title={
          fundDialog
            ? fundDialog.kind === 'mint'
              ? `Emitir Imperial Dollars a ${fundDialog.student.displayName}`
              : `Descontar Imperial Dollars a ${fundDialog.student.displayName}`
            : ''
        }
        onClose={() => {
          if (!fundSubmitting) setFundDialog(null);
        }}
      >
        {fundDialog && (
          <form onSubmit={handleFundSubmit} className="space-y-4">
            <div className="border border-[var(--bios-border-dim)] p-3 text-xs space-y-1 tabular-nums">
              <p>
                <strong>Estudiante:</strong> {fundDialog.student.displayName} (
                {fundDialog.student.accountCode})
              </p>
              <p>
                <strong>Saldo actual:</strong>{' '}
                {maskEmpire(showBalances, fundDialog.student.balanceCents)}
              </p>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="admin-fund-amt" className="block text-xs font-semibold">
                Monto en Imperial Dollars (I$)
              </label>
              <input
                id="admin-fund-amt"
                type="text"
                inputMode="decimal"
                required
                autoFocus
                value={fundAmount}
                onChange={(e) => {
                  setFundAmount(e.target.value);
                  setFundError('');
                  setSelfEmitVerifiedCents(null);
                }}
                placeholder="0.00"
                className="bios-input w-full px-3 py-2 text-base font-semibold tabular-nums"
              />
              <div className="flex flex-wrap gap-2 pt-1">
                {(isSelfMint
                  ? [100, 500, 1000, 1000000]
                  : [10, 50, 100, 500]
                ).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => {
                      const prev = parseAmountToCents(fundAmount) ?? 0;
                      setFundAmount(((prev + v * 100) / 100).toFixed(2));
                      setFundError('');
                      setSelfEmitVerifiedCents(null);
                    }}
                    className="bios-btn-ghost px-2.5 py-1 text-xs tabular-nums cursor-pointer whitespace-nowrap"
                  >
                    +I$ {v.toLocaleString('es-MX')}
                  </button>
                ))}
              </div>
            </div>

            {isSelfMint && selfEmitPlan && (
              <div className="border border-[var(--bios-accent)] bg-[var(--bios-bg)] p-3 text-xs space-y-2 tabular-nums">
                <p className="font-semibold text-[var(--bios-accent)]">
                  Asignación de billetes con ID único ({selfEmitPlan.totalBills.toLocaleString('es-MX')} billetes)
                </p>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--bios-fg)]">
                  {([100, 50, 20, 10, 5, 1] as const)
                    .filter((d) => selfEmitPlan.counts[d] > 0)
                    .map((d) => (
                      <span key={d}>
                        <strong>{selfEmitPlan.counts[d].toLocaleString('es-MX')}×</strong>{' '}
                        {d} I$
                      </span>
                    ))}
                  {selfEmitPlan.fractionalCents > 0 && (
                    <span className="text-[var(--bios-muted)]">
                      + {formatEmpire(selfEmitPlan.fractionalCents)} fracción
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[var(--bios-muted)] leading-snug">
                  Se tomarán{' '}
                  <strong className="text-[var(--bios-positive)]">
                    {selfEmitPlan.reusedAvailable}
                  </strong>{' '}
                  billetes activos existentes y se generarán{' '}
                  <strong className="text-[var(--bios-fg)]">
                    {(
                      selfEmitPlan.newGeneratedCount +
                      selfEmitPlan.certifiedSeedCount
                    ).toLocaleString('es-MX')}
                  </strong>{' '}
                  nuevos con ID único propio.
                  {selfEmitPlan.certifiedSeedCount > 0 && (
                    <>
                      {' '}
                      (100 en bóveda principal +{' '}
                      {selfEmitPlan.certifiedSeedCount.toLocaleString('es-MX')}{' '}
                      IDs certificados descargables en CSV.)
                    </>
                  )}
                </p>
                <div className="pt-1">
                  <button
                    type="button"
                    disabled={fundSubmitting}
                    onClick={() => {
                      if (parsedFundCents !== null && parsedFundCents > 0) {
                        setSelfEmitVerifiedCents(parsedFundCents);
                        setFundError('');
                      }
                    }}
                    className={
                      isSelfEmitVerified
                        ? 'border border-[var(--bios-positive)] bg-[var(--bios-positive)]/15 text-[var(--bios-positive)] px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer w-full justify-center'
                        : 'bios-btn px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer w-full justify-center'
                    }
                  >
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    {isSelfEmitVerified
                      ? 'Verificado por Dirección ✓'
                      : 'Verificar emisión (Admin)'}
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="admin-fund-concept" className="block text-xs font-semibold">
                Concepto (opcional)
              </label>
              <input
                id="admin-fund-concept"
                type="text"
                maxLength={LIMITS.CONCEPT_MAX}
                value={fundConcept}
                onChange={(e) => setFundConcept(e.target.value)}
                placeholder={
                  fundDialog.kind === 'mint'
                    ? 'Ej. Premio participación, beca Imperial...'
                    : 'Ej. Ajuste, penalización, corrección...'
                }
                className="bios-input w-full px-3 py-2 text-sm"
              />
            </div>
            {fundError && (
              <p
                role="alert"
                className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
              >
                {fundError}
              </p>
            )}
            <div className="flex justify-end gap-3">
              <button
                type="button"
                disabled={fundSubmitting}
                onClick={() => setFundDialog(null)}
                className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={
                  fundSubmitting || (isSelfMint && !isSelfEmitVerified)
                }
                className={
                  fundDialog.kind === 'mint'
                    ? 'bios-btn px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap'
                    : 'bios-btn-danger px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap'
                }
              >
                {fundSubmitting
                  ? 'Asignando billetes...'
                  : isSelfMint
                    ? 'Emitir y asignar billetes'
                    : fundDialog.kind === 'mint'
                      ? 'Confirmar emisión'
                      : 'Confirmar descuento'}
              </button>
            </div>
          </form>
        )}
      </BiosDialog>

      {/* Delete Student Confirmation */}
      <BiosDialog
        open={deleteStudentTarget !== null}
        title="Quitar cuenta de estudiante"
        onClose={() => {
          if (!deleteStudentSubmitting) setDeleteStudentTarget(null);
        }}
      >
        {deleteStudentTarget && (
          <div className="space-y-4">
            <p className="text-sm leading-relaxed">
              ¿Seguro que deseas quitar la cuenta de{' '}
              <strong>{deleteStudentTarget.displayName}</strong> (
              {deleteStudentTarget.accountCode})? Su código dejará de aparecer en
              el directorio de pagos.
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                disabled={deleteStudentSubmitting}
                onClick={() => setDeleteStudentTarget(null)}
                className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleteStudentSubmitting}
                onClick={handleConfirmDeleteStudent}
                className="bios-btn-danger px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {deleteStudentSubmitting ? 'Quitando...' : 'Sí, quitar cuenta'}
              </button>
            </div>
          </div>
        )}
      </BiosDialog>

      {/* Create / Edit Store Item Dialog */}
      <BiosDialog
        open={itemDialogOpen}
        title={editingItem ? 'Editar artículo de tienda' : 'Nuevo artículo de tienda'}
        onClose={() => {
          if (!itemSubmitting) setItemDialogOpen(false);
        }}
      >
        <form onSubmit={handleSaveItem} className="space-y-3.5">
          <div className="space-y-1">
            <label htmlFor="item-title" className="block text-xs font-semibold">
              Nombre del artículo
            </label>
            <input
              id="item-title"
              type="text"
              required
              maxLength={LIMITS.ITEM_TITLE_MAX}
              value={itemForm.title}
              onChange={(e) => setItemForm({ ...itemForm, title: e.target.value })}
              className="bios-input w-full px-3 py-2 text-sm"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="item-desc" className="block text-xs font-semibold">
              Descripción (opcional)
            </label>
            <input
              id="item-desc"
              type="text"
              maxLength={LIMITS.ITEM_DESC_MAX}
              value={itemForm.description}
              onChange={(e) =>
                setItemForm({ ...itemForm, description: e.target.value })
              }
              className="bios-input w-full px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label htmlFor="item-category" className="block text-xs font-semibold">
                Categoría
              </label>
              <input
                id="item-category"
                type="text"
                maxLength={LIMITS.ITEM_CATEGORY_MAX}
                value={itemForm.category}
                onChange={(e) =>
                  setItemForm({ ...itemForm, category: e.target.value })
                }
                className="bios-input w-full px-3 py-2 text-sm"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="item-price" className="block text-xs font-semibold">
                Precio (I$)
              </label>
              <input
                id="item-price"
                type="text"
                inputMode="decimal"
                required
                value={itemForm.price}
                onChange={(e) =>
                  setItemForm({ ...itemForm, price: e.target.value })
                }
                placeholder="0.00"
                className="bios-input w-full px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="item-stock" className="block text-xs font-semibold">
                Stock
              </label>
              <input
                id="item-stock"
                type="number"
                min={0}
                max={LIMITS.STOCK_MAX}
                required
                value={itemForm.stock}
                onChange={(e) =>
                  setItemForm({ ...itemForm, stock: e.target.value })
                }
                className="bios-input w-full px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={itemForm.available}
              onChange={(e) =>
                setItemForm({ ...itemForm, available: e.target.checked })
              }
            />
            Visible y disponible para compra de estudiantes
          </label>
          {itemError && (
            <p
              role="alert"
              className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
            >
              {itemError}
            </p>
          )}
          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              disabled={itemSubmitting}
              onClick={() => setItemDialogOpen(false)}
              className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={itemSubmitting}
              className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              {itemSubmitting
                ? 'Guardando...'
                : editingItem
                  ? 'Guardar cambios'
                  : 'Publicar artículo'}
            </button>
          </div>
        </form>
      </BiosDialog>

      {/* Delete Store Item Confirmation */}
      <BiosDialog
        open={deleteItemTarget !== null}
        title="Eliminar artículo"
        onClose={() => {
          if (!deleteItemSubmitting) setDeleteItemTarget(null);
        }}
      >
        {deleteItemTarget && (
          <div className="space-y-4">
            <p className="text-sm leading-relaxed">
              ¿Deseas eliminar <strong>{deleteItemTarget.title}</strong> de la
              Tienda Imperial Bank?
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                disabled={deleteItemSubmitting}
                onClick={() => setDeleteItemTarget(null)}
                className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleteItemSubmitting}
                onClick={handleConfirmDeleteItem}
                className="bios-btn-danger px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {deleteItemSubmitting ? 'Eliminando...' : 'Sí, eliminar'}
              </button>
            </div>
          </div>
        )}
      </BiosDialog>
      {/* Rotate Admin Key Dialog */}
      <BiosDialog
        open={rotateOpen}
        title="Rotar Llave de Dirección"
        onClose={() => {
          if (!rotateSubmitting) setRotateOpen(false);
        }}
      >
        <form onSubmit={handleRotateKeySubmit} className="space-y-4">
          <p className="text-xs text-[var(--bios-muted)] leading-relaxed">
            Al guardar, la llave anterior dejará de funcionar de inmediato y solo se
            aceptará esta nueva llave ({newKeyDraft.replace(/\s+/g, '').length}{' '}
            caracteres).
          </p>
          <div className="space-y-2">
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setNewKeyDraft(generateSuperLongAdminKey());
                  setNewKeySaved(false);
                }}
                className="bios-btn-ghost px-2.5 py-1 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                Otra
              </button>
              <button
                type="button"
                onClick={handleCopyNewKey}
                className="bios-btn px-2.5 py-1 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                Copiar
              </button>
            </div>
            <textarea
              rows={3}
              required
              value={newKeyDraft}
              onChange={(e) => {
                setNewKeyDraft(e.target.value);
                setRotateError('');
              }}
              className="bios-input w-full px-3 py-2 text-xs font-semibold tracking-wide break-all resize-none"
            />
          </div>
          <label className="flex items-start gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={newKeySaved}
              onChange={(e) => setNewKeySaved(e.target.checked)}
              className="mt-0.5 shrink-0"
            />
            <span>Guardé esta nueva llave en un lugar seguro.</span>
          </label>
          {rotateError && (
            <p
              role="alert"
              className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
            >
              {rotateError}
            </p>
          )}
          <div className="flex justify-end gap-3">
            <button
              type="button"
              disabled={rotateSubmitting}
              onClick={() => setRotateOpen(false)}
              className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={rotateSubmitting || !newKeySaved}
              className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              {rotateSubmitting ? 'Guardando...' : 'Reemplazar llave'}
            </button>
          </div>
        </form>
      </BiosDialog>

      {/* Assigned Bill IDs Viewer */}
      <MintAllocationDialog
        open={allocDialogOpen}
        allocations={allocations}
        activeTxId={activeAllocTxId}
        loading={allocLoading}
        onSelectTxId={setActiveAllocTxId}
        onClose={() => setAllocDialogOpen(false)}
        onNotify={onNotify}
      />
    </section>
  );
}
