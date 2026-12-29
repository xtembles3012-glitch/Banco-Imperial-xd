import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  MessageSquare,
  Minus,
  Package,
  Pencil,
  Plus,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Store,
  Tag,
  Trash2,
} from 'lucide-react';
import type { EmpireAccount, StoreItem, StoreOrder } from '../types';
import {
  deleteStudentStoreItem,
  publishStudentStoreItem,
  purchaseStoreItem,
  sellerSetOrderDelivered,
  updateStudentStoreItem,
} from '../lib/empireService';
import { getOrCreateStoreChat } from '../lib/chatService';
import { getStoreItemImageSrc } from '../lib/realImageVerifier';
import {
  formatEmpire,
  formatShortDate,
  LIMITS,
  maskEmpire,
  ORDER_STATUS_LABELS,
  parseAmountToCents,
  sanitizeUiError,
} from '../lib/validation';
import { BiosDialog } from './BiosDialog';
import { AnimatedEmpireAmount } from './AnimatedEmpireAmount';
import {
  EMPTY_PHOTO_DRAFT,
  RealPhotoField,
  type RealPhotoDraft,
} from './RealPhotoField';
import { StoreChatPanel } from './StoreChatPanel';

interface StoreViewProps {
  account: EmpireAccount | null;
  items: StoreItem[];
  orders?: StoreOrder[];
  sellerOrders?: StoreOrder[];
  loading: boolean;
  showBalances: boolean;
  isAdmin: boolean;
  onGoAdmin: () => void;
  onGoOpenAccount: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

type StoreTab = 'catalog' | 'my-items' | 'orders' | 'chat';
type SortOption = 'alpha' | 'price-asc' | 'price-desc';
type OrdersSubFilter = 'bought' | 'sold';

interface ListingFormState {
  title: string;
  description: string;
  category: string;
  price: string;
  stock: string;
  available: boolean;
  photo: RealPhotoDraft;
}

const EMPTY_LISTING_FORM: ListingFormState = {
  title: '',
  description: '',
  category: 'General',
  price: '',
  stock: '1',
  available: true,
  photo: EMPTY_PHOTO_DRAFT,
};

const SOURCE_LABELS: Record<string, string> = {
  camera: 'Cámara del dispositivo',
  upload: 'Foto real subida',
  url: 'Enlace HTTPS a foto real',
  none: 'Sin fotografía',
};

export function StoreView({
  account,
  items,
  orders = [],
  sellerOrders = [],
  loading,
  showBalances,
  isAdmin,
  onGoAdmin,
  onGoOpenAccount,
  onNotify,
}: StoreViewProps) {
  const [subTab, setSubTab] = useState<StoreTab>('catalog');
  const [ordersSubFilter, setOrdersSubFilter] = useState<OrdersSubFilter>('bought');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('Todas');
  const [sortBy, setSortBy] = useState<SortOption>('alpha');
  const [activeChatId, setActiveChatId] = useState<string | null>(null);

  // Buy modal
  const [buyingItem, setBuyingItem] = useState<StoreItem | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Verification certificate modal
  const [inspectItem, setInspectItem] = useState<StoreItem | null>(null);

  // Publish / Edit own listing modal
  const [listingDialogOpen, setListingDialogOpen] = useState(false);
  const [editingListing, setEditingListing] = useState<StoreItem | null>(null);
  const [listingForm, setListingForm] =
    useState<ListingFormState>(EMPTY_LISTING_FORM);
  const [listingError, setListingError] = useState('');
  const [listingSubmitting, setListingSubmitting] = useState(false);

  // Delete listing confirmation
  const [deleteTarget, setDeleteTarget] = useState<StoreItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  const categories = useMemo(() => {
    const set = new Set<string>();
    items.forEach((item) => {
      if (item.available || isAdmin || item.sellerId === account?.ownerId) {
        set.add(item.category);
      }
    });
    return ['Todas', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'es'))];
  }, [account?.ownerId, isAdmin, items]);

  const availableCount = useMemo(
    () => items.filter((item) => item.available && item.stock > 0).length,
    [items],
  );

  const myListings = useMemo(
    () =>
      account
        ? items.filter((item) => item.sellerId === account.ownerId)
        : [],
    [account, items],
  );

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = items.filter((item) => {
      if (!item.available && !isAdmin && item.sellerId !== account?.ownerId) {
        return false;
      }
      if (category !== 'Todas' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.sellerName ?? '').toLowerCase().includes(q)
      );
    });

    const sorted = [...filtered];
    if (sortBy === 'price-asc') {
      sorted.sort((a, b) => a.priceCents - b.priceCents);
    } else if (sortBy === 'price-desc') {
      sorted.sort((a, b) => b.priceCents - a.priceCents);
    } else {
      sorted.sort((a, b) => a.title.localeCompare(b.title, 'es'));
    }
    return sorted;
  }, [account?.ownerId, category, isAdmin, items, search, sortBy]);

  const sortedBoughtOrders = useMemo(() => {
    return [...orders].sort((a, b) => {
      const aTime = a.createdAt ? a.createdAt.toMillis() : 0;
      const bTime = b.createdAt ? b.createdAt.toMillis() : 0;
      return bTime - aTime;
    });
  }, [orders]);

  const sortedSellerOrders = useMemo(() => {
    return [...sellerOrders].sort((a, b) => {
      const aTime = a.createdAt ? a.createdAt.toMillis() : 0;
      const bTime = b.createdAt ? b.createdAt.toMillis() : 0;
      return bTime - aTime;
    });
  }, [sellerOrders]);

  const pendingOrdersCount = useMemo(
    () =>
      orders.filter((o) => o.status === 'pending').length +
      sellerOrders.filter((o) => o.status === 'pending').length,
    [orders, sellerOrders],
  );

  const openBuy = (item: StoreItem) => {
    setBuyingItem(item);
    setQuantity(1);
    setNote('');
    setError('');
  };

  const openNewListing = () => {
    if (!account) {
      onGoOpenAccount();
      return;
    }
    setEditingListing(null);
    setListingForm(EMPTY_LISTING_FORM);
    setListingError('');
    setListingDialogOpen(true);
  };

  const openEditListing = (item: StoreItem) => {
    setEditingListing(item);
    setListingForm({
      title: item.title,
      description: item.description,
      category: item.category,
      price: (item.priceCents / 100).toFixed(2),
      stock: String(item.stock),
      available: item.available,
      photo: {
        imageUrl: item.imageUrl ?? '',
        imageDataUrl: item.imageDataUrl ?? '',
        imageSource: item.imageSource ?? 'none',
        imageVerified: item.imageVerified === true,
        imageVerificationStatus: item.imageVerificationStatus ?? 'review',
        imageVerificationNote: item.imageVerificationNote ?? '',
        imageSha256: item.imageSha256 ?? '',
      },
    });
    setListingError('');
    setListingDialogOpen(true);
  };

  const handleSaveListing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!account) return;
    setListingError('');

    const priceCents = parseAmountToCents(listingForm.price);
    if (priceCents === null || priceCents < 1) {
      setListingError('Ingresa un precio válido mayor a 0.00 I$.');
      return;
    }
    const stock = Math.trunc(Number(listingForm.stock));
    if (!Number.isInteger(stock) || stock < 0 || stock > LIMITS.STOCK_MAX) {
      setListingError('La cantidad de copias debe estar entre 0 y 100,000.');
      return;
    }
    if (!listingForm.photo.imageDataUrl && !listingForm.photo.imageUrl) {
      setListingError(
        'Debes agregar una fotografía real verificada de tu producto (sin IA).',
      );
      return;
    }

    setListingSubmitting(true);
    try {
      const payload = {
        title: listingForm.title,
        description: listingForm.description,
        category: listingForm.category,
        priceCents,
        stock,
        available: listingForm.available,
        ...listingForm.photo,
      };
      if (editingListing) {
        await updateStudentStoreItem(editingListing.id, payload);
        onNotify(`Producto actualizado: ${listingForm.title.trim()}.`);
      } else {
        await publishStudentStoreItem(account, payload);
        onNotify(`Producto publicado en la tienda: ${listingForm.title.trim()}.`);
      }
      setListingDialogOpen(false);
      setSubTab('my-items');
    } catch (err) {
      setListingError(sanitizeUiError(err));
    } finally {
      setListingSubmitting(false);
    }
  };

  const handleDeleteListing = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteStudentStoreItem(deleteTarget.id);
      onNotify(`Producto eliminado: ${deleteTarget.title}.`);
      setDeleteTarget(null);
    } catch (err) {
      onNotify(sanitizeUiError(err), 'err');
    } finally {
      setDeleting(false);
    }
  };

  const handleChatWithSeller = async (item: StoreItem) => {
    if (!account) {
      onGoOpenAccount();
      return;
    }
    if (!item.sellerId || item.sellerId === 'BANKEMPIRE') return;
    try {
      const chatId = await getOrCreateStoreChat(account, {
        userId: item.sellerId,
        displayName: item.sellerName || 'Vendedor',
        accountCode: item.sellerAccountCode || 'BE-0000',
        itemId: item.id,
        itemTitle: item.title,
      });
      setActiveChatId(chatId);
      setSubTab('chat');
    } catch (err) {
      onNotify(sanitizeUiError(err), 'err');
    }
  };

  const handleMarkDelivered = async (order: StoreOrder) => {
    setBusyOrderId(order.id);
    try {
      const nextStatus = order.status === 'delivered' ? 'pending' : 'delivered';
      await sellerSetOrderDelivered(order.id, nextStatus);
      onNotify(
        nextStatus === 'delivered'
          ? `Pedido ${order.id} marcado como entregado.`
          : `Pedido ${order.id} reabierto como pendiente.`,
      );
    } catch (err) {
      onNotify(sanitizeUiError(err), 'err');
    } finally {
      setBusyOrderId(null);
    }
  };

  const maxBuyQty = buyingItem
    ? Math.max(1, Math.min(LIMITS.QTY_MAX, buyingItem.stock))
    : 1;

  const updateQty = (next: number) => {
    const clamped = Math.max(1, Math.min(maxBuyQty, next));
    setQuantity(clamped);
    setError('');
  };

  const isBuyingPeerItem = Boolean(
    buyingItem?.sellerId && buyingItem.sellerId !== 'BANKEMPIRE',
  );
  const maxOrderCents = isBuyingPeerItem
    ? LIMITS.STUDENT_PAYMENT_MAX_CENTS
    : LIMITS.STUDENT_PURCHASE_MAX_CENTS;

  const handleConfirmPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!account || !buyingItem) return;
    setError('');

    const total = buyingItem.priceCents * quantity;
    if (total > maxOrderCents) {
      setError(`El máximo por pedido es ${formatEmpire(maxOrderCents)}.`);
      return;
    }
    if (total > account.balanceCents) {
      setError('Saldo I$ insuficiente para esta compra.');
      return;
    }

    setSubmitting(true);
    try {
      const orderId = await purchaseStoreItem(
        account.ownerId,
        buyingItem.id,
        quantity,
        note,
      );
      setBuyingItem(null);
      onNotify(
        `Compra confirmada: ${quantity}× ${buyingItem.title} · Pedido ${orderId}.`,
      );
    } catch (err) {
      setError(sanitizeUiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const totalCost = buyingItem ? buyingItem.priceCents * quantity : 0;
  const remainingBalance = account ? account.balanceCents - totalCost : 0;
  const exceedsMaxOrder = totalCost > maxOrderCents;
  const insufficientBalance = Boolean(account && totalCost > account.balanceCents);

  const renderVerificationBadge = (item: StoreItem, clickable = true) => {
    const status = item.imageVerificationStatus ?? (item.imageVerified ? 'verified' : 'review');
    const src = getStoreItemImageSrc(item);
    if (!src) return null;

    const badgeClasses =
      status === 'verified'
        ? 'border-[var(--bios-positive)] bg-[var(--bios-positive-bg)] text-[var(--bios-positive)]'
        : status === 'rejected'
          ? 'border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-negative)]'
          : 'border-[var(--bios-accent)] bg-[var(--bios-inset-bg)] text-[var(--bios-accent)]';

    const label =
      status === 'verified'
        ? 'Foto real verificada'
        : status === 'rejected'
          ? 'Foto rechazada'
          : 'Revisión pendiente';

    const content = (
      <>
        {status === 'rejected' ? (
          <ShieldAlert className="w-3 h-3 shrink-0" />
        ) : (
          <ShieldCheck className="w-3 h-3 shrink-0" />
        )}
        <span>{label}</span>
      </>
    );

    if (!clickable) {
      return (
        <span
          className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold border ${badgeClasses}`}
        >
          {content}
        </span>
      );
    }

    return (
      <button
        type="button"
        onClick={() => setInspectItem(item)}
        title="Ver certificado de verificación real"
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold border cursor-pointer hover:brightness-125 ${badgeClasses}`}
      >
        {content}
      </button>
    );
  };

  return (
    <section className="bios-frame-single">
      <div className="bios-bar flex flex-wrap items-center justify-between gap-3 px-4 py-2">
        <div className="flex items-center gap-2">
          <Store className="w-4 h-4 shrink-0" />
          <h2 className="text-sm font-semibold">Tienda Imperial Bank</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={openNewListing}
            className="bios-btn px-2.5 py-1 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            Publicar producto
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={onGoAdmin}
              className="text-xs font-semibold underline underline-offset-2 hover:text-[var(--bios-accent)] cursor-pointer whitespace-nowrap"
            >
              Panel Admin
            </button>
          )}
        </div>
      </div>

      {/* Store Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 border-b border-[var(--bios-border-dim)] bg-[var(--bios-bg)]/60">
        <div className="px-4 py-3 border-b sm:border-b-0 sm:border-r border-[var(--bios-border-dim)] flex items-center justify-between sm:block">
          <p className="text-[11px] text-[var(--bios-muted)]">Artículos activos</p>
          <p className="text-base font-bold text-[var(--bios-fg)] tabular-nums mt-0.5">
            {availableCount}
          </p>
        </div>
        <div className="px-4 py-3 border-b sm:border-b-0 sm:border-r border-[var(--bios-border-dim)] flex items-center justify-between sm:block">
          <p className="text-[11px] text-[var(--bios-muted)]">Tu saldo disponible</p>
          <p className="text-base font-bold text-[var(--bios-accent)] tabular-nums mt-0.5">
            {account ? maskEmpire(showBalances, account.balanceCents) : 'Sin cuenta'}
          </p>
        </div>
        <div className="px-4 py-3 flex items-center justify-between sm:block">
          <p className="text-[11px] text-[var(--bios-muted)]">Pedidos pendientes</p>
          <p className="text-base font-bold text-[var(--bios-fg)] tabular-nums mt-0.5">
            {pendingOrdersCount}
          </p>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="px-4 pt-3 border-b border-[var(--bios-border-dim)] flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setSubTab('catalog')}
          className={`px-3 py-2 text-xs font-semibold border border-b-0 flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
            subTab === 'catalog'
              ? 'border-[var(--bios-border)] bg-[var(--bios-bg)] text-[var(--bios-accent)]'
              : 'border-transparent text-[var(--bios-muted)] hover:text-[var(--bios-fg)]'
          }`}
        >
          <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
          Catálogo ({visibleItems.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('my-items')}
          className={`px-3 py-2 text-xs font-semibold border border-b-0 flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
            subTab === 'my-items'
              ? 'border-[var(--bios-border)] bg-[var(--bios-bg)] text-[var(--bios-accent)]'
              : 'border-transparent text-[var(--bios-muted)] hover:text-[var(--bios-fg)]'
          }`}
        >
          <Tag className="w-3.5 h-3.5 shrink-0" />
          Mis productos ({myListings.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('orders')}
          className={`px-3 py-2 text-xs font-semibold border border-b-0 flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
            subTab === 'orders'
              ? 'border-[var(--bios-border)] bg-[var(--bios-bg)] text-[var(--bios-accent)]'
              : 'border-transparent text-[var(--bios-muted)] hover:text-[var(--bios-fg)]'
          }`}
        >
          <Package className="w-3.5 h-3.5 shrink-0" />
          Mis pedidos ({orders.length + sellerOrders.length})
          {pendingOrdersCount > 0 && (
            <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[var(--bios-accent)] text-[var(--bios-accent-ink)] tabular-nums leading-none">
              {pendingOrdersCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setSubTab('chat')}
          className={`px-3 py-2 text-xs font-semibold border border-b-0 flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
            subTab === 'chat'
              ? 'border-[var(--bios-border)] bg-[var(--bios-bg)] text-[var(--bios-accent)]'
              : 'border-transparent text-[var(--bios-muted)] hover:text-[var(--bios-fg)]'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5 shrink-0" />
          Chat seguro
        </button>
      </div>

      {subTab === 'catalog' && (
        <>
          {/* Filters */}
          <div className="p-4 border-b border-[var(--bios-border-dim)] flex flex-col gap-3">
            <div className="flex flex-wrap gap-1.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`px-3 py-1.5 text-xs font-semibold border border-[var(--bios-border)] cursor-pointer whitespace-nowrap ${
                    category === cat
                      ? 'bios-selected'
                      : 'hover:bg-white/10 text-[var(--bios-fg)]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar producto, vendedor o categoría..."
                aria-label="Buscar en tienda"
                className="bios-input px-3 py-1.5 text-xs w-full sm:flex-1"
              />
              <label className="flex items-center gap-2 text-xs text-[var(--bios-muted)] shrink-0">
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span className="sr-only">Ordenar artículos</span>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  aria-label="Ordenar artículos"
                  className="bios-input px-2.5 py-1.5 text-xs cursor-pointer"
                >
                  <option value="alpha">Orden: A–Z</option>
                  <option value="price-asc">Menor precio</option>
                  <option value="price-desc">Mayor precio</option>
                </select>
              </label>
            </div>
          </div>

          {loading ? (
            <div className="p-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-64 bg-white/10 border border-[var(--bios-border-dim)]"
                />
              ))}
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm text-[var(--bios-muted)]">
                {items.length === 0
                  ? 'Todavía no hay productos publicados. ¡Sé el primero en vender con foto real verificada!'
                  : 'No se encontraron artículos con ese filtro.'}
              </p>
              <button
                type="button"
                onClick={openNewListing}
                className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Publicar primer producto
              </button>
            </div>
          ) : (
            <div className="p-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {visibleItems.map((item) => {
                const imgSrc = getStoreItemImageSrc(item);
                const outOfStock = item.stock <= 0;
                const lowStock = !outOfStock && item.stock <= 5;
                const unavailable = !item.available;
                const isOwnItem = Boolean(
                  account && item.sellerId === account.ownerId,
                );
                const isPeerItem = Boolean(
                  item.sellerId && item.sellerId !== 'BANKEMPIRE',
                );
                const cannotAfford = Boolean(
                  account && showBalances && account.balanceCents < item.priceCents,
                );
                const canBuy =
                  Boolean(account) &&
                  !account?.frozen &&
                  !outOfStock &&
                  !unavailable &&
                  !isOwnItem;

                return (
                  <article
                    key={item.id}
                    className={`border bg-[var(--bios-bg)] flex flex-col justify-between transition-colors ${
                      unavailable || outOfStock
                        ? 'border-[var(--bios-border-dim)]/60 opacity-85'
                        : 'border-[var(--bios-border-dim)] hover:border-[var(--bios-border)]'
                    }`}
                  >
                    {/* Real Image Preview (natural size, no hover animation, no overlays) */}
                    {imgSrc ? (
                      <div className="bg-[var(--bios-media-bg)] border-b border-[var(--bios-border-dim)]">
                        <img
                          src={imgSrc}
                          alt={item.title}
                          loading="lazy"
                          onClick={() => setInspectItem(item)}
                          className="w-full h-auto block cursor-pointer"
                        />
                      </div>
                    ) : (
                      <div className="py-6 bg-[var(--bios-media-bg)] border-b border-[var(--bios-border-dim)] flex flex-col items-center justify-center text-[var(--bios-muted)] gap-1 text-[11px] px-4 text-center">
                        <Store className="w-6 h-6 opacity-50" />
                        <span>Artículo oficial sin foto adjunta</span>
                      </div>
                    )}

                    <div className="p-4 flex flex-col justify-between flex-1 gap-4">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          {imgSrc ? (
                            renderVerificationBadge(item, true)
                          ) : (
                            <span />
                          )}
                          {unavailable ? (
                            <span className="px-1.5 py-0.5 text-[10px] font-semibold border border-[var(--bios-border-dim)] text-[var(--bios-muted)]">
                              Pausado
                            </span>
                          ) : outOfStock ? (
                            <span className="px-1.5 py-0.5 text-[10px] font-semibold border border-[var(--bios-negative)] text-[var(--bios-negative)]">
                              Agotado
                            </span>
                          ) : lowStock ? (
                            <span className="px-1.5 py-0.5 text-[10px] font-semibold border border-[var(--bios-accent)] text-[var(--bios-accent)]">
                              {item.stock} copia(s)
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 text-[10px] font-medium border border-[var(--bios-border-dim)] text-[var(--bios-fg)] tabular-nums">
                              {item.stock} copias
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[var(--bios-muted)] flex items-center justify-between gap-2">
                          <span>{item.category}</span>
                          <span className="truncate">
                            {isPeerItem
                              ? `Por ${item.sellerName || 'Usuario'}`
                              : 'Imperial Bank Oficial'}
                          </span>
                        </p>
                        <h3 className="text-base font-semibold text-[var(--bios-fg)] break-words leading-snug">
                          {item.title}
                        </h3>
                        {item.description && (
                          <p className="text-xs leading-relaxed text-[var(--bios-muted)]">
                            {item.description}
                          </p>
                        )}
                      </div>

                      <div className="space-y-2.5 pt-3 border-t border-[var(--bios-border-dim)]/50">
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="font-bios-display text-3xl leading-none text-[var(--bios-accent)] tabular-nums">
                            {formatEmpire(item.priceCents)}
                          </p>
                          {cannotAfford && !unavailable && !outOfStock && !isOwnItem && (
                            <span className="text-[10px] text-[var(--bios-negative)] font-medium">
                              Saldo insuficiente
                            </span>
                          )}
                        </div>

                        {!account ? (
                          <button
                            type="button"
                            onClick={onGoOpenAccount}
                            className="bios-btn-ghost w-full px-3 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Abre tu cuenta para comprar
                          </button>
                        ) : (
                          <div className="flex flex-col gap-1.5">
                            <button
                              type="button"
                              disabled={!canBuy}
                              onClick={() => openBuy(item)}
                              className="bios-btn w-full px-3 py-2 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                              {isOwnItem
                                ? 'Tu producto publicado'
                                : unavailable
                                  ? 'Pausado'
                                  : outOfStock
                                    ? 'Agotado'
                                    : account.frozen
                                      ? 'Cuenta congelada'
                                      : 'Comprar ahora'}
                            </button>
                            {isPeerItem && !isOwnItem && (
                              <button
                                type="button"
                                onClick={() => void handleChatWithSeller(item)}
                                className="bios-btn-ghost w-full px-3 py-1.5 text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                              >
                                <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                                Chatear con vendedor
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {subTab === 'my-items' && (
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[var(--bios-fg)]">
                Tus productos en venta
              </h3>
              <p className="text-xs text-[var(--bios-muted)]">
                Publica artículos con foto real verificada, define cuántas
                copias existen y fija el precio en I$.
              </p>
            </div>
            <button
              type="button"
              onClick={openNewListing}
              className="bios-btn px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              Nuevo producto
            </button>
          </div>

          {!account ? (
            <div className="p-8 text-center space-y-3 border border-[var(--bios-border-dim)]">
              <p className="text-sm text-[var(--bios-muted)]">
                Abre tu cuenta Imperial Bank para empezar a vender.
              </p>
              <button
                type="button"
                onClick={onGoOpenAccount}
                className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Abrir mi cuenta
              </button>
            </div>
          ) : myListings.length === 0 ? (
            <div className="p-8 text-center space-y-3 border border-[var(--bios-border-dim)]">
              <p className="text-sm text-[var(--bios-muted)]">
                Todavía no has publicado ningún producto propio.
              </p>
              <button
                type="button"
                onClick={openNewListing}
                className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Publicar mi primer producto
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {myListings.map((item) => {
                const imgSrc = getStoreItemImageSrc(item);
                return (
                  <article
                    key={item.id}
                    className="border border-[var(--bios-border-dim)] bg-[var(--bios-bg)] p-3.5 flex gap-3"
                  >
                    {imgSrc && (
                      <img
                        src={imgSrc}
                        alt={item.title}
                        className="w-24 h-24 object-cover border border-[var(--bios-border)] shrink-0 bg-black/30"
                      />
                    )}
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold truncate">
                          {item.title}
                        </h4>
                        <span className="text-[10px] font-semibold text-[var(--bios-muted)]">
                          {item.available ? 'Activo' : 'Pausado'}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--bios-accent)] font-bold tabular-nums">
                        {formatEmpire(item.priceCents)} · {item.stock} copia(s)
                      </p>
                      {renderVerificationBadge(item, true)}
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => openEditListing(item)}
                          className="bios-btn-ghost px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3 shrink-0" />
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(item)}
                          className="bios-btn-ghost px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1 cursor-pointer text-[var(--bios-negative)]"
                        >
                          <Trash2 className="w-3 h-3 shrink-0" />
                          Eliminar
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {subTab === 'orders' && (
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setOrdersSubFilter('bought')}
              className={`px-3 py-1.5 text-xs font-semibold border border-[var(--bios-border)] cursor-pointer ${
                ordersSubFilter === 'bought'
                  ? 'bios-selected'
                  : 'hover:bg-white/10 text-[var(--bios-fg)]'
              }`}
            >
              Mis compras ({sortedBoughtOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setOrdersSubFilter('sold')}
              className={`px-3 py-1.5 text-xs font-semibold border border-[var(--bios-border)] cursor-pointer ${
                ordersSubFilter === 'sold'
                  ? 'bios-selected'
                  : 'hover:bg-white/10 text-[var(--bios-fg)]'
              }`}
            >
              Ventas recibidas ({sortedSellerOrders.length})
            </button>
          </div>

          {ordersSubFilter === 'bought' ? (
            sortedBoughtOrders.length === 0 ? (
              <div className="py-10 text-center space-y-3">
                <p className="text-sm text-[var(--bios-muted)]">
                  Aún no tienes compras en la Tienda Imperial Bank.
                </p>
                <button
                  type="button"
                  onClick={() => setSubTab('catalog')}
                  className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Explorar catálogo
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {sortedBoughtOrders.map((order) => {
                  const isDelivered = order.status === 'delivered';
                  const createdDate = order.createdAt
                    ? order.createdAt.toDate()
                    : null;
                  return (
                    <article
                      key={order.id}
                      className="border border-[var(--bios-border-dim)] bg-[var(--bios-bg)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-[var(--bios-fg)] break-words">
                            {order.quantity}× {order.itemTitle}
                          </h3>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold border whitespace-nowrap ${
                              isDelivered
                                ? 'border-[var(--bios-positive)] text-[var(--bios-positive)]'
                                : 'border-[var(--bios-accent)] text-[var(--bios-accent)]'
                            }`}
                          >
                            {isDelivered ? (
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                            ) : (
                              <Clock className="w-3 h-3 shrink-0" />
                            )}
                            {ORDER_STATUS_LABELS[order.status]}
                          </span>
                        </div>
                        <p className="text-[11px] font-mono text-[var(--bios-muted)] break-all">
                          Pedido {order.id} · {formatShortDate(createdDate)}
                          {order.sellerName ? ` · Vendedor: ${order.sellerName}` : ''}
                        </p>
                        {order.note && (
                          <p className="text-xs text-[var(--bios-fg)]/85 break-words">
                            Nota: {order.note}
                          </p>
                        )}
                      </div>
                      <div className="sm:text-right shrink-0">
                        <p className="text-xs text-[var(--bios-muted)]">Total</p>
                        <p className="font-bios-display text-2xl leading-none text-[var(--bios-accent)] tabular-nums">
                          {maskEmpire(showBalances, order.totalCents)}
                        </p>
                      </div>
                    </article>
                  );
                })}
              </div>
            )
          ) : sortedSellerOrders.length === 0 ? (
            <p className="py-10 text-center text-sm text-[var(--bios-muted)]">
              Aún no has recibido compras de tus productos publicados.
            </p>
          ) : (
            <div className="space-y-3">
              {sortedSellerOrders.map((order) => {
                const isDelivered = order.status === 'delivered';
                const createdDate = order.createdAt
                  ? order.createdAt.toDate()
                  : null;
                return (
                  <article
                    key={order.id}
                    className="border border-[var(--bios-border-dim)] bg-[var(--bios-bg)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-[var(--bios-fg)] break-words">
                          {order.quantity}× {order.itemTitle}
                        </h3>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold border whitespace-nowrap ${
                            isDelivered
                              ? 'border-[var(--bios-positive)] text-[var(--bios-positive)]'
                              : 'border-[var(--bios-accent)] text-[var(--bios-accent)]'
                          }`}
                        >
                          {ORDER_STATUS_LABELS[order.status]}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--bios-muted)] break-words">
                        Comprador: <strong>{order.buyerName}</strong> (
                        {order.buyerAccountCode}) · {formatShortDate(createdDate)}
                      </p>
                      {order.note && (
                        <p className="text-xs text-[var(--bios-fg)]/85 break-words">
                          Nota: {order.note}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-col sm:items-end gap-2 shrink-0">
                      <p className="font-bios-display text-2xl leading-none text-[var(--bios-positive)] tabular-nums">
                        +{maskEmpire(showBalances, order.totalCents)}
                      </p>
                      <button
                        type="button"
                        disabled={busyOrderId === order.id}
                        onClick={() => void handleMarkDelivered(order)}
                        className="bios-btn-ghost px-2.5 py-1 text-[11px] font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        {isDelivered ? 'Reabrir pedido' : 'Marcar entregado'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {subTab === 'chat' && (
        <StoreChatPanel
          account={account}
          isAdmin={isAdmin}
          initialChatId={activeChatId}
          onClearInitialChat={() => setActiveChatId(null)}
          onGoOpenAccount={onGoOpenAccount}
          onNotify={onNotify}
        />
      )}

      {/* Purchase Dialog */}
      <BiosDialog
        open={buyingItem !== null}
        title={buyingItem ? `Comprar: ${buyingItem.title}` : ''}
        onClose={() => {
          if (!submitting) setBuyingItem(null);
        }}
      >
        {buyingItem && account && (
          <form onSubmit={handleConfirmPurchase} className="space-y-4">
            <div className="border border-[var(--bios-border-dim)] p-3 text-xs space-y-1 tabular-nums">
              <p>
                <strong>Vendedor:</strong>{' '}
                {isBuyingPeerItem
                  ? `${buyingItem.sellerName || 'Usuario'} (${buyingItem.sellerAccountCode || ''})`
                  : 'Imperial Bank Oficial'}
              </p>
              <p>
                <strong>Precio unitario:</strong>{' '}
                {formatEmpire(buyingItem.priceCents)}
              </p>
              <p>
                <strong>Copias disponibles:</strong> {buyingItem.stock}
              </p>
              <p>
                <strong>Tu saldo actual:</strong>{' '}
                <AnimatedEmpireAmount
                  cents={account.balanceCents}
                  showBalances={showBalances}
                  showDelta={false}
                  resetKey={account.ownerId}
                />
              </p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="buy-qty" className="block text-xs font-semibold">
                Cantidad de copias
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => updateQty(quantity - 1)}
                  disabled={quantity <= 1 || submitting}
                  aria-label="Disminuir cantidad"
                  className="bios-btn-ghost px-3 py-2 text-sm cursor-pointer disabled:opacity-40"
                >
                  <Minus className="w-4 h-4 shrink-0" />
                </button>
                <input
                  id="buy-qty"
                  type="number"
                  min={1}
                  max={maxBuyQty}
                  value={quantity}
                  onChange={(e) => updateQty(Number(e.target.value) || 1)}
                  className="bios-input flex-1 px-3 py-2 text-center text-sm font-semibold tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => updateQty(quantity + 1)}
                  disabled={quantity >= maxBuyQty || submitting}
                  aria-label="Aumentar cantidad"
                  className="bios-btn-ghost px-3 py-2 text-sm cursor-pointer disabled:opacity-40"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="buy-note" className="block text-xs font-semibold">
                Nota o detalle (opcional)
              </label>
              <input
                id="buy-note"
                type="text"
                maxLength={LIMITS.NOTE_MAX}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ej. Horario o punto de entrega en clase..."
                className="bios-input w-full px-3 py-2 text-sm"
              />
            </div>

            <div className="border-t border-[var(--bios-border-dim)] pt-3 space-y-2 text-xs tabular-nums">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--bios-muted)]">
                  Total ({quantity}× {formatEmpire(buyingItem.priceCents)})
                </span>
                <span className="text-base font-bold text-[var(--bios-accent)]">
                  <AnimatedEmpireAmount
                    cents={totalCost}
                    durationMs={350}
                    showDelta={false}
                  />
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--bios-muted)]">
                  Saldo restante después de comprar
                </span>
                <span
                  className={`font-semibold ${
                    insufficientBalance
                      ? 'text-[var(--bios-negative)]'
                      : 'text-[var(--bios-positive)]'
                  }`}
                >
                  {showBalances ? formatEmpire(remainingBalance) : 'I$ ••••••'}
                </span>
              </div>
            </div>

            {(insufficientBalance || exceedsMaxOrder) && (
              <p
                role="alert"
                className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
              >
                {exceedsMaxOrder
                  ? `El máximo por pedido es ${formatEmpire(maxOrderCents)}.`
                  : 'Tu saldo actual no alcanza para cubrir este pedido.'}
              </p>
            )}

            {error && (
              <p
                role="alert"
                className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
              >
                {error}
              </p>
            )}

            <div className="flex justify-end gap-3 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setBuyingItem(null)}
                className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting || insufficientBalance || exceedsMaxOrder}
                className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {submitting ? 'Procesando...' : 'Confirmar pago'}
              </button>
            </div>
          </form>
        )}
      </BiosDialog>

      {/* Publish / Edit Listing Dialog */}
      <BiosDialog
        open={listingDialogOpen}
        title={editingListing ? 'Editar mi producto' : 'Publicar producto en la tienda'}
        onClose={() => {
          if (!listingSubmitting) setListingDialogOpen(false);
        }}
      >
        <form onSubmit={handleSaveListing} className="space-y-3.5 max-h-[75vh] overflow-y-auto pr-1">
          <div className="space-y-1">
            <label htmlFor="pub-title" className="block text-xs font-semibold">
              Nombre del producto
            </label>
            <input
              id="pub-title"
              type="text"
              required
              minLength={LIMITS.ITEM_TITLE_MIN}
              maxLength={LIMITS.ITEM_TITLE_MAX}
              value={listingForm.title}
              onChange={(e) =>
                setListingForm((prev) => ({ ...prev, title: e.target.value }))
              }
              placeholder="Ej. Cuaderno de apuntes, pulsera, sticker..."
              className="bios-input w-full px-3 py-2 text-xs"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="pub-desc" className="block text-xs font-semibold">
              Descripción
            </label>
            <textarea
              id="pub-desc"
              rows={2}
              maxLength={LIMITS.ITEM_DESC_MAX}
              value={listingForm.description}
              onChange={(e) =>
                setListingForm((prev) => ({
                  ...prev,
                  description: e.target.value,
                }))
              }
              placeholder="Estado, detalles y cómo entregarlo..."
              className="bios-input w-full px-3 py-2 text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="space-y-1">
              <label htmlFor="pub-cat" className="block text-xs font-semibold">
                Categoría
              </label>
              <input
                id="pub-cat"
                type="text"
                maxLength={LIMITS.ITEM_CATEGORY_MAX}
                value={listingForm.category}
                onChange={(e) =>
                  setListingForm((prev) => ({
                    ...prev,
                    category: e.target.value,
                  }))
                }
                placeholder="Útiles, Arte, Comida..."
                className="bios-input w-full px-2.5 py-2 text-xs"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="pub-price" className="block text-xs font-semibold">
                Precio (I$)
              </label>
              <input
                id="pub-price"
                type="text"
                inputMode="decimal"
                required
                value={listingForm.price}
                onChange={(e) =>
                  setListingForm((prev) => ({ ...prev, price: e.target.value }))
                }
                placeholder="Ej. 15.00"
                className="bios-input w-full px-2.5 py-2 text-xs tabular-nums"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="pub-stock" className="block text-xs font-semibold">
                Copias disponibles
              </label>
              <input
                id="pub-stock"
                type="number"
                required
                min={0}
                max={LIMITS.STOCK_MAX}
                value={listingForm.stock}
                onChange={(e) =>
                  setListingForm((prev) => ({ ...prev, stock: e.target.value }))
                }
                className="bios-input w-full px-2.5 py-2 text-xs tabular-nums"
              />
            </div>
          </div>

          <RealPhotoField
            value={listingForm.photo}
            onChange={(photo) =>
              setListingForm((prev) => ({ ...prev, photo }))
            }
            required
          />

          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={listingForm.available}
              onChange={(e) =>
                setListingForm((prev) => ({
                  ...prev,
                  available: e.target.checked,
                }))
              }
            />
            Visible y disponible para comprar ahora
          </label>

          {listingError && (
            <p
              role="alert"
              className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
            >
              {listingError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={listingSubmitting}
              onClick={() => setListingDialogOpen(false)}
              className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={listingSubmitting}
              className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              {listingSubmitting
                ? 'Publicando...'
                : editingListing
                  ? 'Guardar cambios'
                  : 'Publicar producto'}
            </button>
          </div>
        </form>
      </BiosDialog>

      {/* Real Image Verification Certificate Dialog */}
      <BiosDialog
        open={inspectItem !== null}
        title="Verificación de fotografía real"
        onClose={() => setInspectItem(null)}
      >
        {inspectItem && (
          <div className="space-y-4">
            {getStoreItemImageSrc(inspectItem) && (
              <img
                src={getStoreItemImageSrc(inspectItem) ?? ''}
                alt={inspectItem.title}
                className="w-full max-h-72 object-contain border border-[var(--bios-border)] bg-[var(--bios-media-bg)]"
              />
            )}
            <div className="space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-sm">{inspectItem.title}</strong>
                {renderVerificationBadge(inspectItem, false)}
              </div>
              <p>
                <strong>Origen:</strong>{' '}
                {SOURCE_LABELS[inspectItem.imageSource ?? 'none'] ?? 'Desconocido'}
              </p>
              <p>
                <strong>Detalle de verificación:</strong>{' '}
                {inspectItem.imageVerificationNote ||
                  'Subida verificada en el catálogo.'}
              </p>
              {inspectItem.imageSha256 && (
                <p className="font-mono text-[11px] break-all text-[var(--bios-muted)]">
                  <strong>Huella SHA-256:</strong> {inspectItem.imageSha256}
                </p>
              )}
              <p className="text-[11px] text-[var(--bios-muted)]">
                Publicado por:{' '}
                {inspectItem.sellerId && inspectItem.sellerId !== 'BANKEMPIRE'
                  ? `${inspectItem.sellerName ?? 'Usuario'} (${inspectItem.sellerAccountCode ?? ''})`
                  : 'Imperial Bank Oficial'}
              </p>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setInspectItem(null)}
                className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        )}
      </BiosDialog>

      {/* Delete Own Listing Dialog */}
      <BiosDialog
        open={deleteTarget !== null}
        title="Eliminar producto"
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed">
              ¿Seguro que deseas eliminar{' '}
              <strong>{deleteTarget.title}</strong> de la tienda? Los pedidos
              anteriores seguirán en tu historial.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleDeleteListing()}
                className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer bg-[var(--bios-negative)] text-white border-[var(--bios-negative)]"
              >
                {deleting ? 'Eliminando...' : 'Sí, eliminar'}
              </button>
            </div>
          </div>
        )}
      </BiosDialog>
    </section>
  );
}
