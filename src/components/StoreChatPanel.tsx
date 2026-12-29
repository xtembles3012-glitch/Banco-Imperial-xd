import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  Timestamp,
  where,
} from 'firebase/firestore';
import {
  Ban,
  Flag,
  MessageSquare,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type {
  ChatReportReason,
  EmpireAccount,
  StoreChat,
  StoreChatMessage,
} from '../types';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  CHAT_MESSAGE_MAX_LENGTH,
  CHAT_REPORT_REASON_LABELS,
  checkMessageSafety,
} from '../lib/chatSafety';
import {
  adminRedactChatMessage,
  getOrCreateStoreChat,
  reportChatMessage,
  sendSafeChatMessage,
  toggleChatBlock,
} from '../lib/chatService';
import { lookupDirectoryByCode } from '../lib/empireService';
import { formatShortDate, sanitizeUiError } from '../lib/validation';
import { BiosDialog } from './BiosDialog';

interface StoreChatPanelProps {
  account: EmpireAccount | null;
  isAdmin: boolean;
  initialChatId?: string | null;
  onClearInitialChat?: () => void;
  onGoOpenAccount: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function StoreChatPanel({
  account,
  isAdmin,
  initialChatId = null,
  onClearInitialChat,
  onGoOpenAccount,
  onNotify,
}: StoreChatPanelProps) {
  const [chats, setChats] = useState<StoreChat[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(initialChatId);
  const [messages, setMessages] = useState<StoreChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [loadingChats, setLoadingChats] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [startingChat, setStartingChat] = useState(false);

  // Report dialog
  const [reportTarget, setReportTarget] = useState<StoreChatMessage | null>(null);
  const [reportChatOnly, setReportChatOnly] = useState(false);
  const [reportReason, setReportReason] = useState<ChatReportReason>('acoso');
  const [reportDetails, setReportDetails] = useState('');
  const [reportSubmitting, setReportSubmitting] = useState(false);

  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialChatId) {
      setActiveChatId(initialChatId);
      onClearInitialChat?.();
    }
  }, [initialChatId, onClearInitialChat]);

  useEffect(() => {
    if (!account) {
      setChats([]);
      return;
    }
    setLoadingChats(true);
    const chatsQ = isAdmin
      ? query(collection(db, 'storeChats'), limit(50))
      : query(
          collection(db, 'storeChats'),
          where('participants', 'array-contains', account.ownerId),
          limit(50),
        );

    const unsub = onSnapshot(
      chatsQ,
      (snap) => {
        const list: StoreChat[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            participants: Array.isArray(data.participants)
              ? data.participants.map(String)
              : [],
            userAId: String(data.userAId ?? ''),
            userAName: String(data.userAName ?? ''),
            userACode: String(data.userACode ?? ''),
            userBId: String(data.userBId ?? ''),
            userBName: String(data.userBName ?? ''),
            userBCode: String(data.userBCode ?? ''),
            itemId: String(data.itemId ?? ''),
            itemTitle: String(data.itemTitle ?? ''),
            lastMessagePreview: String(data.lastMessagePreview ?? ''),
            lastSenderId: String(data.lastSenderId ?? ''),
            lastMessageAt: (data.lastMessageAt as Timestamp | null) ?? null,
            blockedBy: Array.isArray(data.blockedBy)
              ? data.blockedBy.map(String)
              : [],
            createdAt: (data.createdAt as Timestamp | null) ?? null,
            updatedAt: (data.updatedAt as Timestamp | null) ?? null,
          };
        });
        list.sort((a, b) => {
          const aT = a.updatedAt ? a.updatedAt.toMillis() : 0;
          const bT = b.updatedAt ? b.updatedAt.toMillis() : 0;
          return bT - aT;
        });
        setChats(list);
        setLoadingChats(false);
      },
      (err) => {
        setLoadingChats(false);
        try {
          handleFirestoreError(err, OperationType.LIST, 'storeChats');
        } catch {
          // Ignore transient listener error UI crash
        }
      },
    );
    return unsub;
  }, [account, isAdmin]);

  useEffect(() => {
    if (!activeChatId || !account) {
      setMessages([]);
      return;
    }
    const msgsQ = query(
      collection(db, 'storeChats', activeChatId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(60),
    );
    const unsub = onSnapshot(
      msgsQ,
      (snap) => {
        const list: StoreChatMessage[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            chatId: String(data.chatId ?? activeChatId),
            senderId: String(data.senderId ?? ''),
            senderName: String(data.senderName ?? ''),
            senderCode: String(data.senderCode ?? ''),
            text: String(data.text ?? ''),
            safetyFlag: data.safetyFlag === 'flagged' ? 'flagged' : 'clean',
            deletedByAdmin: data.deletedByAdmin === true,
            createdAt: (data.createdAt as Timestamp | null) ?? null,
          };
        });
        setMessages(list);
        window.setTimeout(() => {
          endRef.current?.scrollIntoView({ behavior: 'smooth' });
        }, 60);
      },
      () => {
        // Keep chat usable if transient error occurs
      },
    );
    return unsub;
  }, [account, activeChatId]);

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId) ?? null,
    [activeChatId, chats],
  );

  const liveSafety = useMemo(() => {
    if (!draft.trim()) return null;
    return checkMessageSafety(draft);
  }, [draft]);

  if (!account) {
    return (
      <div className="p-8 text-center space-y-3">
        <ShieldCheck className="w-8 h-8 mx-auto text-[var(--bios-accent)]" />
        <p className="text-sm text-[var(--bios-muted)]">
          Abre tu cuenta Imperial Bank para usar el chat seguro con otros
          usuarios.
        </p>
        <button
          type="button"
          onClick={onGoOpenAccount}
          className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
        >
          Abrir mi cuenta
        </button>
      </div>
    );
  }

  const getOtherParticipant = (chat: StoreChat) => {
    if (chat.userAId === account.ownerId) {
      return {
        id: chat.userBId,
        name: chat.userBName,
        code: chat.userBCode,
      };
    }
    return {
      id: chat.userAId,
      name: chat.userAName,
      code: chat.userACode,
    };
  };

  const handleStartByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newCode.trim().toUpperCase();
    if (!cleaned) return;
    setStartingChat(true);
    try {
      const target = await lookupDirectoryByCode(cleaned);
      if (!target) {
        onNotify('No se encontró ninguna cuenta con ese código BE-.', 'err');
        return;
      }
      const chatId = await getOrCreateStoreChat(account, {
        userId: target.ownerId,
        displayName: target.displayName,
        accountCode: target.accountCode,
      });
      setNewCode('');
      setActiveChatId(chatId);
      onNotify(`Chat seguro abierto con ${target.displayName}.`);
    } catch (err) {
      onNotify(sanitizeUiError(err), 'err');
    } finally {
      setStartingChat(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChat) return;
    setSendError('');
    setSending(true);
    try {
      await sendSafeChatMessage(account, activeChat, draft);
      setDraft('');
    } catch (err) {
      setSendError(sanitizeUiError(err));
    } finally {
      setSending(false);
    }
  };

  const handleToggleBlock = async () => {
    if (!activeChat) return;
    const isBlockedByMe = activeChat.blockedBy.includes(account.ownerId);
    try {
      await toggleChatBlock(activeChat.id, account.ownerId, isBlockedByMe);
      onNotify(
        isBlockedByMe
          ? 'Conversación desbloqueada.'
          : 'Usuario bloqueado en este chat.',
      );
    } catch (err) {
      onNotify(sanitizeUiError(err), 'err');
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChat) return;
    const other = getOtherParticipant(activeChat);
    setReportSubmitting(true);
    try {
      await reportChatMessage({
        reporterId: account.ownerId,
        reporterName: account.displayName,
        reportedUserId: reportTarget ? reportTarget.senderId : other.id,
        reportedUserName: reportTarget ? reportTarget.senderName : other.name,
        chatId: activeChat.id,
        messageId: reportTarget ? reportTarget.id : '',
        messageExcerpt: reportTarget ? reportTarget.text : activeChat.lastMessagePreview,
        reason: reportReason,
        details: reportDetails,
      });
      setReportTarget(null);
      setReportChatOnly(false);
      setReportDetails('');
      setReportReason('acoso');
      onNotify('Reporte enviado a Dirección para revisión de seguridad.');
    } catch (err) {
      onNotify(sanitizeUiError(err), 'err');
    } finally {
      setReportSubmitting(false);
    }
  };

  const handleAdminRedact = async (msg: StoreChatMessage) => {
    if (!isAdmin) return;
    try {
      await adminRedactChatMessage(msg.chatId, msg.id);
      onNotify('Mensaje ocultado por seguridad.');
    } catch (err) {
      onNotify(sanitizeUiError(err), 'err');
    }
  };

  const otherActive = activeChat ? getOtherParticipant(activeChat) : null;
  const blockedByMe = activeChat
    ? activeChat.blockedBy.includes(account.ownerId)
    : false;
  const blockedByOther = activeChat && otherActive
    ? activeChat.blockedBy.includes(otherActive.id)
    : false;

  return (
    <div className="p-4 space-y-4">
      {/* Always-visible safety banner */}
      <div className="border border-[var(--bios-accent)] bg-[var(--bios-inset-bg)] px-3.5 py-2.5 text-xs flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-[var(--bios-accent)] shrink-0 mt-0.5" />
        <div className="space-y-0.5 leading-snug">
          <p className="font-bold text-[var(--bios-accent)]">
            Chat protegido de Imperial Bank
          </p>
          <p className="text-[11px] text-[var(--bios-fg)]/90">
            Por tu seguridad, este chat bloquea enlaces, teléfonos, correos,
            insultos, redes externas y pedidos de dinero real o contraseñas.
            Usa <strong>Reportar</strong> o <strong>Bloquear</strong> si algo te
            incomoda.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Conversation List */}
        <aside className="lg:col-span-4 border border-[var(--bios-border-dim)] bg-[var(--bios-bg)] flex flex-col">
          <form
            onSubmit={handleStartByCode}
            className="p-3 border-b border-[var(--bios-border-dim)] space-y-2"
          >
            <label
              htmlFor="chat-new-code"
              className="block text-[11px] font-semibold text-[var(--bios-muted)]"
            >
              Nuevo chat por código de cuenta
            </label>
            <div className="flex gap-1.5">
              <input
                id="chat-new-code"
                type="text"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                placeholder="BE-XXXXXX"
                maxLength={16}
                className="bios-input flex-1 px-2.5 py-1.5 text-xs uppercase font-mono"
              />
              <button
                type="submit"
                disabled={startingChat || !newCode.trim()}
                className="bios-btn px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <UserPlus className="w-3.5 h-3.5 shrink-0" />
                Abrir
              </button>
            </div>
          </form>

          <div className="divide-y divide-[var(--bios-border-dim)]/60 max-h-[380px] overflow-y-auto">
            {loadingChats ? (
              <p className="p-4 text-xs text-[var(--bios-muted)]">
                Cargando chats...
              </p>
            ) : chats.length === 0 ? (
              <p className="p-4 text-xs text-[var(--bios-muted)] leading-relaxed">
                Aún no tienes conversaciones. Pulsa{' '}
                <strong>Chatear con vendedor</strong> en cualquier producto o
                ingresa un código <strong>BE-</strong> arriba.
              </p>
            ) : (
              chats.map((chat) => {
                const other = getOtherParticipant(chat);
                const isSelected = chat.id === activeChatId;
                return (
                  <button
                    key={chat.id}
                    type="button"
                    onClick={() => {
                      setActiveChatId(chat.id);
                      setSendError('');
                    }}
                    className={`w-full text-left p-3 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bios-selected'
                        : 'hover:bg-white/10 text-[var(--bios-fg)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold truncate">
                        {other.name}
                      </span>
                      <span className="text-[10px] font-mono opacity-80 shrink-0">
                        {other.code}
                      </span>
                    </div>
                    {chat.itemTitle && (
                      <p className="text-[10px] opacity-85 truncate mt-0.5">
                        Producto: {chat.itemTitle}
                      </p>
                    )}
                    <p className="text-[11px] opacity-75 truncate mt-1">
                      {chat.blockedBy.length > 0
                        ? '[Chat bloqueado]'
                        : chat.lastMessagePreview || 'Sin mensajes todavía'}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Active Conversation */}
        <div className="lg:col-span-8 border border-[var(--bios-border-dim)] bg-[var(--bios-bg)] flex flex-col min-h-[380px]">
          {!activeChat || !otherActive ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-2 text-[var(--bios-muted)]">
              <MessageSquare className="w-8 h-8 opacity-60" />
              <p className="text-sm">
                Selecciona una conversación para hablar de forma segura.
              </p>
            </div>
          ) : (
            <>
              <div className="px-4 py-2.5 border-b border-[var(--bios-border-dim)] flex flex-wrap items-center justify-between gap-2 bg-[var(--bios-inset-bg)]">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[var(--bios-fg)] truncate">
                    {otherActive.name}{' '}
                    <span className="text-[11px] font-mono text-[var(--bios-muted)]">
                      ({otherActive.code})
                    </span>
                  </p>
                  {activeChat.itemTitle && (
                    <p className="text-[11px] text-[var(--bios-accent)] truncate">
                      Sobre: {activeChat.itemTitle}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleToggleBlock()}
                    className="bios-btn-ghost px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Ban className="w-3 h-3 shrink-0" />
                    {blockedByMe ? 'Desbloquear' : 'Bloquear'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setReportTarget(null);
                      setReportChatOnly(true);
                    }}
                    className="bios-btn-ghost px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap text-[var(--bios-negative)]"
                  >
                    <Flag className="w-3 h-3 shrink-0" />
                    Reportar
                  </button>
                </div>
              </div>

              <div className="flex-1 p-4 space-y-2.5 overflow-y-auto max-h-[340px]">
                {messages.length === 0 ? (
                  <p className="text-xs text-[var(--bios-muted)] text-center py-6">
                    Inicia la conversación con un saludo respetuoso para
                    coordinar la entrega dentro de la comunidad.
                  </p>
                ) : (
                  messages.map((msg) => {
                    const isMine = msg.senderId === account.ownerId;
                    const created = msg.createdAt ? msg.createdAt.toDate() : null;
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[85%] border px-3 py-2 text-xs space-y-1 ${
                            msg.deletedByAdmin
                              ? 'border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] italic'
                              : isMine
                                ? 'border-[var(--bios-accent)] bg-[var(--bios-positive-bg)] text-[var(--bios-fg)]'
                                : 'border-[var(--bios-border-dim)] bg-[var(--bios-inset-bg)] text-[var(--bios-fg)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-[10px] font-semibold text-[var(--bios-accent)]">
                              {isMine ? 'Tú' : msg.senderName}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {created && (
                                <span className="text-[10px] text-[var(--bios-muted)]">
                                  {formatShortDate(created)}
                                </span>
                              )}
                              {!isMine && !msg.deletedByAdmin && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReportTarget(msg);
                                    setReportChatOnly(false);
                                  }}
                                  aria-label="Reportar este mensaje"
                                  title="Reportar mensaje"
                                  className="text-[var(--bios-muted)] hover:text-[var(--bios-negative)] cursor-pointer"
                                >
                                  <Flag className="w-3 h-3 shrink-0" />
                                </button>
                              )}
                              {isAdmin && !msg.deletedByAdmin && (
                                <button
                                  type="button"
                                  onClick={() => void handleAdminRedact(msg)}
                                  aria-label="Ocultar mensaje por seguridad"
                                  title="Ocultar por seguridad"
                                  className="text-[var(--bios-muted)] hover:text-[var(--bios-negative)] cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3 shrink-0" />
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="leading-relaxed break-words whitespace-pre-wrap">
                            {msg.text}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={endRef} />
              </div>

              {blockedByMe || blockedByOther ? (
                <div className="px-4 py-3 border-t border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] text-xs text-center">
                  {blockedByMe
                    ? 'Bloqueaste este chat. Pulsa Desbloquear si deseas volver a escribir.'
                    : 'El otro usuario bloqueó esta conversación.'}
                </div>
              ) : (
                <form
                  onSubmit={handleSend}
                  className="p-3 border-t border-[var(--bios-border-dim)] space-y-2"
                >
                  {liveSafety && !liveSafety.ok && (
                    <p
                      role="alert"
                      className="text-[11px] text-[var(--bios-negative)] flex items-start gap-1.5"
                    >
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{liveSafety.reason}</span>
                    </p>
                  )}
                  {sendError && (
                    <p
                      role="alert"
                      className="text-[11px] text-[var(--bios-negative)] flex items-start gap-1.5"
                    >
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{sendError}</span>
                    </p>
                  )}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={draft}
                      maxLength={CHAT_MESSAGE_MAX_LENGTH}
                      onChange={(e) => {
                        setDraft(e.target.value);
                        setSendError('');
                      }}
                      placeholder="Escribe un mensaje respetuoso (sin teléfonos ni enlaces)..."
                      aria-label="Mensaje de chat seguro"
                      className="bios-input flex-1 px-3 py-2 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={
                        sending ||
                        !draft.trim() ||
                        Boolean(liveSafety && !liveSafety.ok)
                      }
                      className="bios-btn px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5 shrink-0" />
                      Enviar
                    </button>
                  </div>
                  <div className="flex justify-between text-[10px] text-[var(--bios-muted)] tabular-nums">
                    <span>Filtro de seguridad activo · enfriamiento 3s</span>
                    <span>
                      {draft.length}/{CHAT_MESSAGE_MAX_LENGTH}
                    </span>
                  </div>
                </form>
              )}
            </>
          )}
        </div>
      </div>

      {/* Report Dialog */}
      <BiosDialog
        open={reportTarget !== null || reportChatOnly}
        title="Reportar por seguridad"
        onClose={() => {
          if (!reportSubmitting) {
            setReportTarget(null);
            setReportChatOnly(false);
          }
        }}
      >
        <form onSubmit={handleSubmitReport} className="space-y-4">
          <p className="text-xs text-[var(--bios-muted)] leading-relaxed">
            Dirección recibirá este reporte de forma privada para proteger a la
            comunidad.
          </p>
          {reportTarget && (
            <div className="border border-[var(--bios-border-dim)] p-2.5 text-xs break-words">
              <strong>Mensaje reportado:</strong> “{reportTarget.text}”
            </div>
          )}
          <div className="space-y-1.5">
            <label htmlFor="report-reason" className="block text-xs font-semibold">
              Motivo
            </label>
            <select
              id="report-reason"
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value as ChatReportReason)}
              className="bios-input w-full px-3 py-2 text-xs"
            >
              {Object.entries(CHAT_REPORT_REASON_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="report-details" className="block text-xs font-semibold">
              Detalle adicional (opcional)
            </label>
            <textarea
              id="report-details"
              rows={3}
              maxLength={240}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Describe brevemente qué ocurrió..."
              className="bios-input w-full px-3 py-2 text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={reportSubmitting}
              onClick={() => {
                setReportTarget(null);
                setReportChatOnly(false);
              }}
              className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={reportSubmitting}
              className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              {reportSubmitting ? 'Enviando...' : 'Enviar reporte'}
            </button>
          </div>
        </form>
      </BiosDialog>
    </div>
  );
}
