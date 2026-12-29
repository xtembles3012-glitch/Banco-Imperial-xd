import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bluetooth,
  CheckCircle2,
  Clock,
  QrCode,
  RefreshCw,
  Send,
  Trash2,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import type { EmpireAccount } from '../types';
import { lookupDirectoryByCode, payStudentByCode } from '../lib/empireService';
import {
  CODE_PATTERN,
  formatEmpire,
  formatShortDate,
  LIMITS,
  maskEmpire,
  parseAmountToCents,
  sanitizeUiError,
} from '../lib/validation';
import {
  createSignedYappyPayment,
  decodeAndVerifyYappyVoucher,
  generateYappyQrDataUrl,
  isWebBluetoothSupported,
  loadYappyQueue,
  loadYappyReceipts,
  pairNearbyBluetoothDevice,
  saveYappyQueue,
  saveYappyReceipt,
  subscribeYappyQueueChanged,
  type YappyQueuedPayment,
  type YappyReceivedVoucher,
} from '../lib/yappyOffline';
import { QrCameraScanner } from './QrCameraScanner';
import { BiosDialog } from './BiosDialog';

interface YappyViewProps {
  account: EmpireAccount;
  showBalances: boolean;
  onSyncQueueNow: () => Promise<void>;
  onGoMovements: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

type YappySubMode = 'send' | 'receive';

export function YappyView({
  account,
  showBalances,
  onSyncQueueNow,
  onGoMovements,
  onNotify,
}: YappyViewProps) {
  const [subMode, setSubMode] = useState<YappySubMode>('send');
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [recipientCode, setRecipientCode] = useState('');
  const [amountRaw, setAmountRaw] = useState('');
  const [concept, setConcept] = useState('');
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');

  // Local queue & verified incoming vouchers
  const [queue, setQueue] = useState<YappyQueuedPayment[]>([]);
  const [receipts, setReceipts] = useState<YappyReceivedVoucher[]>([]);

  // Active signed QR voucher modal (shown immediately after creating offline/QR payment)
  const [voucherModal, setVoucherModal] = useState<{
    payment: YappyQueuedPayment;
    qrDataUrl: string;
  } | null>(null);

  // Camera scanner for receiving vouchers or scanning recipient ID
  const [scanOpen, setScanOpen] = useState(false);
  const [scanError, setScanError] = useState('');

  // Bluetooth helper state
  const [btStatus, setBtStatus] = useState<{
    busy: boolean;
    deviceName: string;
    note: string;
  }>({ busy: false, deviceName: '', note: '' });

  const btSupported = useMemo(() => isWebBluetoothSupported(), []);

  const refreshLocalLists = useCallback(async () => {
    const [q, r] = await Promise.all([
      loadYappyQueue(account.ownerId),
      Promise.resolve(loadYappyReceipts(account.ownerId)),
    ]);
    setQueue(q);
    setReceipts(r);
  }, [account.ownerId]);

  useEffect(() => {
    void refreshLocalLists();
    return subscribeYappyQueueChanged(() => {
      void refreshLocalLists();
    });
  }, [refreshLocalLists]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const pendingItems = useMemo(
    () => queue.filter((item) => item.status === 'pending' || item.status === 'failed'),
    [queue],
  );
  const pendingCentsTotal = useMemo(
    () =>
      queue
        .filter((item) => item.status === 'pending' || item.status === 'syncing')
        .reduce((acc, item) => acc + item.amountCents, 0),
    [queue],
  );

  const validateForm = (): {
    cleanCode: string;
    amountCents: number;
    cleanConcept: string;
  } | null => {
    setFormError('');
    setFormSuccess('');
    if (account.frozen) {
      setFormError('Tu cuenta está congelada. No puedes enviar pagos.');
      return null;
    }
    const cleanCode = recipientCode.trim().toUpperCase();
    if (!CODE_PATTERN.test(cleanCode)) {
      setFormError('Escribe un código válido de cuenta (ej. BE-8YQBFX).');
      return null;
    }
    if (cleanCode === account.accountCode.toUpperCase()) {
      setFormError('No puedes enviarte un Yappy a tu propia cuenta.');
      return null;
    }
    const amountCents = parseAmountToCents(amountRaw);
    if (amountCents === null || amountCents < LIMITS.AMOUNT_CENTS_MIN) {
      setFormError('Escribe un monto válido mayor a 0.00 I$.');
      return null;
    }
    if (amountCents > LIMITS.STUDENT_PAYMENT_MAX_CENTS) {
      setFormError(
        `El monto máximo por envío rápido es ${formatEmpire(LIMITS.STUDENT_PAYMENT_MAX_CENTS)}.`,
      );
      return null;
    }
    if (amountCents + pendingCentsTotal > account.balanceCents) {
      setFormError(
        `Saldo insuficiente considerando pagos pendientes (${formatEmpire(pendingCentsTotal)}).`,
      );
      return null;
    }
    return {
      cleanCode,
      amountCents,
      cleanConcept: concept.trim().slice(0, LIMITS.CONCEPT_MAX),
    };
  };

  const enqueueOfflinePayment = async (
    channel: 'offline_queue' | 'qr_voucher' | 'bluetooth',
    showQrAfter: boolean,
  ) => {
    const valid = validateForm();
    if (!valid) return;

    setBusy(true);
    try {
      const { payment, voucherText } = await createSignedYappyPayment({
        senderUid: account.ownerId,
        senderCode: account.accountCode,
        senderName: account.displayName,
        recipientCode: valid.cleanCode,
        amountCents: valid.amountCents,
        concept: valid.cleanConcept,
        channel,
      });

      const current = await loadYappyQueue(account.ownerId);
      const next = await saveYappyQueue(account.ownerId, [payment, ...current]);
      setQueue(next);
      setRecipientCode('');
      setAmountRaw('');
      setConcept('');

      if (showQrAfter) {
        const qrDataUrl = await generateYappyQrDataUrl(voucherText, 420);
        setVoucherModal({ payment, qrDataUrl });
      }

      const successText = isOnline
        ? 'Comprobante Yappy creado. Se enviará automáticamente al sincronizar.'
        : 'Sin conexión: pago guardado en cola y listo para enviarse cuando vuelva el internet.';
      setFormSuccess(successText);
      onNotify(successText);
    } catch (err) {
      setFormError(
        sanitizeUiError(err, 'No se pudo preparar el comprobante sin conexión.'),
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const valid = validateForm();
    if (!valid) return;

    // Offline path: queue securely and show signed QR voucher immediately
    if (!isOnline) {
      await enqueueOfflinePayment('offline_queue', true);
      return;
    }

    setBusy(true);
    try {
      const recipient = await lookupDirectoryByCode(valid.cleanCode);
      if (!recipient) {
        setFormError(`No existe ninguna cuenta con el código ${valid.cleanCode}.`);
        return;
      }
      const txId = await payStudentByCode(
        account.ownerId,
        recipient,
        valid.amountCents,
        valid.cleanConcept || 'Pago rápido Yappy',
      );
      setRecipientCode('');
      setAmountRaw('');
      setConcept('');
      const msg = `Yappy enviado a ${recipient.displayName} (${formatEmpire(valid.amountCents)}). Ref: ${txId.slice(-6).toUpperCase()}`;
      setFormSuccess(msg);
      onNotify(msg);
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err ?? '');
      // If network dropped right during send, seamlessly offer/queue offline
      if (/offline|unavailable|network|fetch/i.test(raw) || !navigator.onLine) {
        await enqueueOfflinePayment('offline_queue', true);
        return;
      }
      setFormError(sanitizeUiError(err, 'No se pudo completar el envío.'));
    } finally {
      setBusy(false);
    }
  };

  const handleBluetoothConnect = async () => {
    setBtStatus({ busy: true, deviceName: '', note: '' });
    try {
      const peer = await pairNearbyBluetoothDevice();
      setBtStatus({
        busy: false,
        deviceName: peer.name,
        note: `Dispositivo "${peer.name}" detectado. Como la web no permite recepción directa entre dos celulares por Bluetooth sin app nativa, usa el botón "Generar QR sin internet" para entregar el comprobante al instante.`,
      });
      onNotify(`Bluetooth vinculado con ${peer.name}.`);
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err ?? '');
      const cancelled = /cancel|abort|chosen/i.test(raw);
      setBtStatus({
        busy: false,
        deviceName: '',
        note: cancelled
          ? 'Búsqueda Bluetooth cancelada.'
          : raw || 'No se pudo conectar por Bluetooth. Usa el QR directo sin internet.',
      });
    }
  };

  const handleScanDetected = async (raw: string) => {
    setScanError('');
    try {
      const cleaned = raw.trim();
      // If user is on "Enviar" tab and scans a simple account ID (BE-XXXXXX), fill recipient field
      if (subMode === 'send') {
        const match = cleaned.toUpperCase().match(/BE-[A-Z0-9]{4,12}/);
        if (match) {
          setRecipientCode(match[0]);
          setScanOpen(false);
          onNotify(`Destinatario detectado: ${match[0]}`);
          return;
        }
      }

      // Otherwise verify signed offline Yappy QR voucher
      const voucher = await decodeAndVerifyYappyVoucher(cleaned);
      if (voucher.recipientCode !== account.accountCode.toUpperCase()) {
        setScanError(
          `Este comprobante está dirigido a ${voucher.recipientCode}, no a tu cuenta (${account.accountCode}).`,
        );
        return;
      }
      const updated = saveYappyReceipt(account.ownerId, voucher);
      setReceipts(updated);
      setScanOpen(false);
      onNotify(
        `Comprobante verificado de ${voucher.senderName} por ${formatEmpire(voucher.amountCents)}.`,
      );
    } catch (err) {
      setScanError(
        err instanceof Error
          ? err.message
          : 'No se pudo verificar el código QR escaneado.',
      );
    }
  };

  const handleSyncClick = async () => {
    if (!isOnline) {
      onNotify('Todavía no hay conexión a internet.', 'err');
      return;
    }
    setSyncing(true);
    try {
      await onSyncQueueNow();
      await refreshLocalLists();
    } finally {
      setSyncing(false);
    }
  };

  const handleRetryItem = async (id: string) => {
    const current = await loadYappyQueue(account.ownerId);
    const next = current.map((item) =>
      item.id === id ? { ...item, status: 'pending' as const, error: undefined } : item,
    );
    setQueue(await saveYappyQueue(account.ownerId, next));
    if (isOnline) {
      void handleSyncClick();
    }
  };

  const handleDeleteItem = async (id: string) => {
    const current = await loadYappyQueue(account.ownerId);
    const next = current.filter((item) => item.id !== id);
    setQueue(await saveYappyQueue(account.ownerId, next));
    onNotify('Elemento eliminado de la cola local.');
  };

  const handleShowItemQr = async (payment: YappyQueuedPayment) => {
    const { voucherText } = await createSignedYappyPayment({
      senderUid: payment.senderUid,
      senderCode: payment.senderCode,
      senderName: payment.senderName,
      recipientCode: payment.recipientCode,
      amountCents: payment.amountCents,
      concept: payment.concept,
      channel: payment.channel,
    });
    const qrDataUrl = await generateYappyQrDataUrl(voucherText, 420);
    setVoucherModal({ payment, qrDataUrl });
  };

  const projectedBalance = Math.max(0, account.balanceCents - pendingCentsTotal);

  return (
    <section className="space-y-4">
      {/* Header status strip */}
      <div className="bios-frame-single">
        <div className="bios-bar px-4 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 shrink-0" />
            <h2 className="text-sm font-semibold">
              Imperial Yappy — Pagos rápidos (en línea y sin internet)
            </h2>
          </div>
          <span
            className={`text-[11px] font-bold px-2 py-0.5 border inline-flex items-center gap-1 ${
              isOnline
                ? 'border-[var(--bios-positive)] text-[var(--bios-positive)] bg-[#072b19]'
                : 'border-[var(--bios-accent)] text-[var(--bios-accent)] bg-[#3a2800]'
            }`}
          >
            {isOnline ? (
              <>
                <Wifi className="w-3 h-3 shrink-0" />
                En línea
              </>
            ) : (
              <>
                <WifiOff className="w-3 h-3 shrink-0" />
                Modo sin internet
              </>
            )}
          </span>
        </div>

        <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs border-b border-[var(--bios-border-dim)]/60">
          <div>
            <p className="text-[var(--bios-muted)]">Saldo disponible</p>
            <p className="text-base sm:text-lg font-bold tabular-nums text-[var(--bios-accent)]">
              {maskEmpire(showBalances, account.balanceCents)}
            </p>
          </div>
          <div>
            <p className="text-[var(--bios-muted)]">En cola sin conexión</p>
            <p className="text-base sm:text-lg font-bold tabular-nums text-[var(--bios-fg)]">
              {pendingItems.length > 0
                ? `${maskEmpire(showBalances, pendingCentsTotal)} (${pendingItems.length})`
                : 'Ninguno'}
            </p>
          </div>
          <div>
            <p className="text-[var(--bios-muted)]">Saldo al sincronizar</p>
            <p className="text-base sm:text-lg font-bold tabular-nums text-[var(--bios-positive)]">
              {maskEmpire(showBalances, projectedBalance)}
            </p>
          </div>
        </div>

        {/* Sub-mode switcher */}
        <div className="flex border-b border-[var(--bios-border-dim)]/60">
          <button
            type="button"
            onClick={() => {
              setSubMode('send');
              setFormError('');
              setFormSuccess('');
              setScanOpen(false);
            }}
            className={`flex-1 px-4 py-2.5 text-xs sm:text-sm font-semibold cursor-pointer flex items-center justify-center gap-2 ${
              subMode === 'send'
                ? 'bios-selected'
                : 'hover:bg-white/5 text-[var(--bios-muted)]'
            }`}
          >
            <Send className="w-3.5 h-3.5 shrink-0" />
            Enviar Yappy
          </button>
          <button
            type="button"
            onClick={() => {
              setSubMode('receive');
              setScanError('');
              setScanOpen(false);
            }}
            className={`flex-1 px-4 py-2.5 text-xs sm:text-sm font-semibold cursor-pointer flex items-center justify-center gap-2 ${
              subMode === 'receive'
                ? 'bios-selected'
                : 'hover:bg-white/5 text-[var(--bios-muted)]'
            }`}
          >
            <QrCode className="w-3.5 h-3.5 shrink-0" />
            Cobrar / Escanear
          </button>
        </div>

        {subMode === 'send' ? (
          <form onSubmit={(e) => void handleSendSubmit(e)} className="p-4 sm:p-5 space-y-4">
            <p className="text-xs text-[var(--bios-muted)] leading-relaxed">
              {isOnline
                ? 'Envía Imperial Dollars al instante por código de cuenta. Si pierdes internet, el pago se guarda en cola y genera un comprobante QR firmado para enviarlo después.'
                : 'No hay conexión a internet. Tu pago se guardará seguro en este dispositivo, generará un comprobante QR firmado para mostrarle a la otra persona y se enviará automáticamente apenas vuelva la señal.'}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label
                  htmlFor="yappy-recipient"
                  className="block text-xs font-semibold"
                >
                  Código de quien recibe
                </label>
                <div className="flex gap-2">
                  <input
                    id="yappy-recipient"
                    type="text"
                    value={recipientCode}
                    onChange={(e) => setRecipientCode(e.target.value.toUpperCase())}
                    placeholder="BE-8YQBFX"
                    maxLength={16}
                    className="bios-input flex-1 px-3 py-2 text-sm uppercase tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setScanError('');
                      setScanOpen((v) => !v);
                    }}
                    title="Escanear código de cuenta"
                    className="bios-btn-ghost px-3 py-2 text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <QrCode className="w-4 h-4 shrink-0" />
                    QR
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="yappy-amount" className="block text-xs font-semibold">
                  Monto (I$)
                </label>
                <input
                  id="yappy-amount"
                  type="text"
                  inputMode="decimal"
                  value={amountRaw}
                  onChange={(e) => setAmountRaw(e.target.value)}
                  placeholder="Ej. 15.00"
                  className="bios-input w-full px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="yappy-concept" className="block text-xs font-semibold">
                Mensaje o motivo (opcional)
              </label>
              <input
                id="yappy-concept"
                type="text"
                maxLength={LIMITS.CONCEPT_MAX}
                value={concept}
                onChange={(e) => setConcept(e.target.value)}
                placeholder="Ej. Almuerzo, cuaderno, aporte..."
                className="bios-input w-full px-3 py-2 text-sm"
              />
            </div>

            {scanOpen && (
              <div className="border border-[var(--bios-border-dim)] bg-[var(--bios-inset-bg)] p-3 space-y-2">
                <QrCameraScanner
                  active={scanOpen}
                  helperText="Apunta al código QR de la cuenta o tarjeta del destinatario."
                  photoButtonLabel="Tomar foto del código"
                  onDetected={(txt) => void handleScanDetected(txt)}
                  onError={(m) => setScanError(m)}
                />
                {scanError && (
                  <p className="text-xs text-[var(--bios-danger-fg)] bg-[var(--bios-danger-bg)] border border-[var(--bios-negative)] px-2.5 py-1.5">
                    {scanError}
                  </p>
                )}
              </div>
            )}

            {formError && (
              <p
                role="alert"
                className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
              >
                {formError}
              </p>
            )}
            {formSuccess && (
              <p
                role="status"
                className="border border-[var(--bios-positive)] bg-[var(--bios-positive-bg)] text-[var(--bios-positive)] px-3 py-2 text-xs"
              >
                {formSuccess}
              </p>
            )}

            <div className="flex flex-wrap gap-2.5 pt-1">
              <button
                type="submit"
                disabled={busy}
                className="bios-btn px-5 py-2.5 text-xs sm:text-sm font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                {isOnline ? (
                  <>
                    <Send className="w-4 h-4 shrink-0" />
                    {busy ? 'Enviando...' : 'Enviar ahora'}
                  </>
                ) : (
                  <>
                    <Clock className="w-4 h-4 shrink-0" />
                    {busy ? 'Guardando...' : 'Guardar y generar QR'}
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void enqueueOfflinePayment('qr_voucher', true)}
                className="bios-btn-ghost px-4 py-2.5 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <QrCode className="w-4 h-4 shrink-0" />
                Generar QR sin internet
              </button>

              <button
                type="button"
                disabled={btStatus.busy}
                onClick={() => void handleBluetoothConnect()}
                className="bios-btn-ghost px-4 py-2.5 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <Bluetooth className="w-4 h-4 shrink-0" />
                {btStatus.busy ? 'Buscando...' : 'Conectar por Bluetooth'}
              </button>
            </div>

            {btStatus.note && (
              <p className="border border-[var(--bios-border-dim)] bg-[var(--bios-inset-bg)] px-3 py-2 text-[11px] text-[var(--bios-muted)] leading-relaxed">
                {btStatus.note}
              </p>
            )}
            {!btSupported && !btStatus.note && (
              <p className="text-[11px] text-[var(--bios-muted)]">
                Nota: algunos navegadores móviles no permiten Bluetooth directo desde la web. El modo{' '}
                <strong className="text-[var(--bios-fg)]">QR sin internet</strong> funciona en cualquier celular sin señal.
              </p>
            )}
          </form>
        ) : (
          <div className="p-4 sm:p-5 space-y-4">
            <div className="border border-[var(--bios-border-dim)] bg-[var(--bios-inset-bg)] p-3.5 text-xs space-y-1">
              <p className="text-[var(--bios-muted)]">Tu código Yappy para recibir pagos:</p>
              <p className="text-xl font-bold tracking-wider tabular-nums text-[var(--bios-accent)]">
                {account.accountCode}
              </p>
              <p className="text-[11px] text-[var(--bios-muted)]">
                {account.displayName} · Compártelo o escanea el comprobante QR de quien te paga (funciona sin internet).
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setScanError('');
                setScanOpen((v) => !v);
              }}
              className="bios-btn w-full sm:w-auto px-5 py-2.5 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <QrCode className="w-4 h-4 shrink-0" />
              {scanOpen ? 'Cerrar cámara' : 'Escanear comprobante Yappy'}
            </button>

            {scanOpen && (
              <div className="border border-[var(--bios-border-dim)] bg-[var(--bios-inset-bg)] p-3 space-y-2">
                <QrCameraScanner
                  active={scanOpen}
                  helperText="Apunta la cámara al comprobante QR Yappy en el celular del pagador. Se verifica localmente sin necesidad de internet."
                  photoButtonLabel="Tomar foto del comprobante"
                  onDetected={(txt) => void handleScanDetected(txt)}
                  onError={(m) => setScanError(m)}
                />
                {scanError && (
                  <p className="text-xs text-[var(--bios-danger-fg)] bg-[var(--bios-danger-bg)] border border-[var(--bios-negative)] px-2.5 py-1.5">
                    {scanError}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Outgoing offline / queued Yappy transfers */}
      <div className="bios-frame-single">
        <div className="bios-bar px-4 py-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs sm:text-sm font-semibold">
            Cola de envíos Yappy ({queue.length})
          </h3>
          <div className="flex items-center gap-2">
            {pendingItems.length > 0 && (
              <button
                type="button"
                disabled={!isOnline || syncing}
                onClick={() => void handleSyncClick()}
                className="bios-btn px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3 h-3 shrink-0 ${syncing ? 'animate-spin' : ''}`}
                />
                {syncing ? 'Sincronizando...' : 'Sincronizar ahora'}
              </button>
            )}
            <button
              type="button"
              onClick={onGoMovements}
              className="bios-btn-ghost px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
            >
              Ver movimientos
            </button>
          </div>
        </div>

        <div className="p-4">
          {queue.length === 0 ? (
            <p className="text-xs text-[var(--bios-muted)]">
              No tienes envíos Yappy pendientes en este dispositivo.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {queue.map((item) => (
                <li
                  key={item.id}
                  className="border border-[var(--bios-border-dim)] bg-[var(--bios-inset-bg)] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-semibold text-[var(--bios-fg)] tabular-nums">
                      Para {item.recipientName || item.recipientCode} ·{' '}
                      <span className="text-[var(--bios-accent)]">
                        {formatEmpire(item.amountCents)}
                      </span>
                    </p>
                    <p className="text-[11px] text-[var(--bios-muted)] truncate">
                      {item.concept || 'Pago rápido Yappy'} ·{' '}
                      {formatShortDate(new Date(item.createdAt))}
                    </p>
                    {item.error && (
                      <p className="text-[11px] text-[var(--bios-danger-fg)]">
                        {item.error}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {item.status === 'pending' && (
                      <span className="px-2 py-0.5 border border-[var(--bios-accent)] text-[var(--bios-accent)] text-[10px] font-bold uppercase">
                        Esperando internet
                      </span>
                    )}
                    {item.status === 'syncing' && (
                      <span className="px-2 py-0.5 border border-[var(--bios-accent)] text-[var(--bios-accent)] text-[10px] font-bold uppercase">
                        Enviando...
                      </span>
                    )}
                    {item.status === 'sent' && (
                      <span className="px-2 py-0.5 border border-[var(--bios-positive)] text-[var(--bios-positive)] text-[10px] font-bold uppercase inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        Enviado
                      </span>
                    )}
                    {item.status === 'failed' && (
                      <button
                        type="button"
                        onClick={() => void handleRetryItem(item.id)}
                        className="bios-btn px-2 py-1 text-[10px] font-semibold cursor-pointer"
                      >
                        Reintentar
                      </button>
                    )}
                    {(item.status === 'pending' || item.status === 'failed') && (
                      <button
                        type="button"
                        onClick={() => void handleShowItemQr(item)}
                        className="bios-btn-ghost px-2 py-1 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <QrCode className="w-3 h-3" />
                        QR
                      </button>
                    )}
                    {item.status !== 'syncing' && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteItem(item.id)}
                        aria-label="Eliminar de la cola"
                        className="bios-btn-ghost p-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Verified incoming offline vouchers */}
      {receipts.length > 0 && (
        <div className="bios-frame-single">
          <div className="bios-bar px-4 py-2">
            <h3 className="text-xs sm:text-sm font-semibold">
              Comprobantes Yappy recibidos sin conexión ({receipts.length})
            </h3>
          </div>
          <div className="p-4">
            <ul className="space-y-2">
              {receipts.map((r) => (
                <li
                  key={r.nonce}
                  className="border border-[var(--bios-positive)]/60 bg-[#072b19]/60 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-[var(--bios-positive)] tabular-nums">
                      De {r.senderName} ({r.senderCode}) · {formatEmpire(r.amountCents)}
                    </p>
                    <p className="text-[11px] text-[var(--bios-muted)]">
                      {r.concept || 'Pago rápido Yappy'} · Escaneado{' '}
                      {formatShortDate(new Date(r.scannedAt))}
                    </p>
                  </div>
                  <span className="text-[10px] font-bold uppercase border border-[var(--bios-positive)] text-[var(--bios-positive)] px-2 py-0.5">
                    Firma verificada
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Signed QR Voucher Modal */}
      <BiosDialog
        open={Boolean(voucherModal)}
        title="Comprobante Yappy sin internet"
        maxWidthClass="max-w-sm"
        onClose={() => setVoucherModal(null)}
      >
        {voucherModal && (
          <div className="space-y-3 text-center">
            <p className="text-xs text-[var(--bios-muted)] leading-relaxed">
              Muestra este QR a <strong className="text-[var(--bios-fg)]">{voucherModal.payment.recipientCode}</strong> para que lo escanee sin internet. El saldo se transferirá automáticamente cuando vuelva la conexión.
            </p>
            <div className="mx-auto w-56 h-56 bg-white border-4 border-[var(--bios-accent)] p-2 flex items-center justify-center">
              <img
                src={voucherModal.qrDataUrl}
                alt="Comprobante QR Yappy firmado"
                className="w-full h-full object-contain [image-rendering:pixelated]"
              />
            </div>
            <div className="border border-[var(--bios-border-dim)] bg-[var(--bios-inset-bg)] p-2.5 text-xs space-y-0.5">
              <p className="font-bold text-[var(--bios-accent)] text-base tabular-nums">
                {formatEmpire(voucherModal.payment.amountCents)}
              </p>
              <p className="text-[var(--bios-muted)]">
                De {voucherModal.payment.senderCode} → {voucherModal.payment.recipientCode}
              </p>
              {voucherModal.payment.concept && (
                <p className="text-[var(--bios-fg)]">{voucherModal.payment.concept}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setVoucherModal(null)}
              className="bios-btn w-full py-2 text-xs font-semibold cursor-pointer"
            >
              Listo
            </button>
          </div>
        )}
      </BiosDialog>
    </section>
  );
}
