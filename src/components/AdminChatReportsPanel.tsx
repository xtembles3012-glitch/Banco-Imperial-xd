import { useEffect, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  query,
  Timestamp,
} from 'firebase/firestore';
import { CheckCircle2, Eye, ShieldAlert, Trash2 } from 'lucide-react';
import type { ChatReport, ChatReportReason, ChatReportStatus } from '../types';
import { db } from '../lib/firebase';
import { CHAT_REPORT_REASON_LABELS } from '../lib/chatSafety';
import {
  adminRedactChatMessage,
  adminUpdateReportStatus,
} from '../lib/chatService';
import { formatShortDate, sanitizeUiError } from '../lib/validation';

interface AdminChatReportsPanelProps {
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

const STATUS_LABELS: Record<ChatReportStatus, string> = {
  open: 'Abierto',
  reviewed: 'En revisión',
  resolved: 'Resuelto',
};

export function AdminChatReportsPanel({ onNotify }: AdminChatReportsPanelProps) {
  const [reports, setReports] = useState<ChatReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'chatReports'), limit(100)),
      (snap) => {
        const list: ChatReport[] = snap.docs.map((d) => {
          const data = d.data();
          const rawReason = String(data.reason ?? 'otro');
          const reason: ChatReportReason =
            rawReason in CHAT_REPORT_REASON_LABELS
              ? (rawReason as ChatReportReason)
              : 'otro';
          const rawStatus = String(data.status ?? 'open');
          const status: ChatReportStatus =
            rawStatus === 'reviewed' || rawStatus === 'resolved'
              ? rawStatus
              : 'open';
          return {
            id: d.id,
            reporterId: String(data.reporterId ?? ''),
            reporterName: String(data.reporterName ?? ''),
            reportedUserId: String(data.reportedUserId ?? ''),
            reportedUserName: String(data.reportedUserName ?? ''),
            chatId: String(data.chatId ?? ''),
            messageId: String(data.messageId ?? ''),
            messageExcerpt: String(data.messageExcerpt ?? ''),
            reason,
            details: String(data.details ?? ''),
            status,
            createdAt: (data.createdAt as Timestamp | null) ?? null,
            updatedAt: (data.updatedAt as Timestamp | null) ?? null,
          };
        });
        list.sort((a, b) => {
          const aT = a.createdAt ? a.createdAt.toMillis() : 0;
          const bT = b.createdAt ? b.createdAt.toMillis() : 0;
          return bT - aT;
        });
        setReports(list);
        setLoading(false);
      },
      () => {
        setLoading(false);
      },
    );
    return unsub;
  }, []);

  const handleSetStatus = async (report: ChatReport, status: ChatReportStatus) => {
    setBusyId(report.id);
    try {
      await adminUpdateReportStatus(report.id, status);
      onNotify(`Reporte ${report.id} marcado como ${STATUS_LABELS[status]}.`);
    } catch (err) {
      onNotify(sanitizeUiError(err), 'err');
    } finally {
      setBusyId(null);
    }
  };

  const handleRedact = async (report: ChatReport) => {
    if (!report.messageId) return;
    setBusyId(report.id);
    try {
      await adminRedactChatMessage(report.chatId, report.messageId);
      await adminUpdateReportStatus(report.id, 'resolved');
      onNotify('Mensaje ocultado por seguridad y reporte resuelto.');
    } catch (err) {
      onNotify(sanitizeUiError(err), 'err');
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-xs text-[var(--bios-muted)]">
        Cargando reportes de seguridad del chat...
      </div>
    );
  }

  if (reports.length === 0) {
    return (
      <div className="p-8 text-center space-y-2">
        <CheckCircle2 className="w-7 h-7 mx-auto text-[var(--bios-positive)]" />
        <p className="text-sm text-[var(--bios-fg)] font-semibold">
          Sin reportes pendientes
        </p>
        <p className="text-xs text-[var(--bios-muted)]">
          Los reportes enviados desde el chat seguro de la tienda aparecerán
          aquí para revisión de Dirección.
        </p>
      </div>
    );
  }

  return (
    <div className="p-4 space-y-3">
      {reports.map((report) => {
        const busy = busyId === report.id;
        const created = report.createdAt ? report.createdAt.toDate() : null;
        return (
          <article
            key={report.id}
            className="border border-[var(--bios-border-dim)] bg-[var(--bios-bg)] p-4 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-[var(--bios-negative)] shrink-0" />
                <span className="text-xs font-bold">
                  {CHAT_REPORT_REASON_LABELS[report.reason]}
                </span>
              </div>
              <span
                className={`px-2 py-0.5 text-[10px] font-bold border ${
                  report.status === 'resolved'
                    ? 'border-[var(--bios-positive)] text-[var(--bios-positive)]'
                    : report.status === 'reviewed'
                      ? 'border-[var(--bios-accent)] text-[var(--bios-accent)]'
                      : 'border-[var(--bios-negative)] text-[var(--bios-negative)]'
                }`}
              >
                {STATUS_LABELS[report.status]}
              </span>
            </div>

            <p className="text-xs text-[var(--bios-muted)]">
              Reportado por <strong>{report.reporterName}</strong> contra{' '}
              <strong>{report.reportedUserName}</strong> ·{' '}
              {formatShortDate(created)}
            </p>

            {report.messageExcerpt && (
              <p className="border border-[var(--bios-border-dim)] bg-[var(--bios-inset-bg)] px-3 py-2 text-xs break-words">
                “{report.messageExcerpt}”
              </p>
            )}

            {report.details && (
              <p className="text-xs text-[var(--bios-fg)]/90 break-words">
                <strong>Detalle:</strong> {report.details}
              </p>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              {report.messageId && report.status !== 'resolved' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRedact(report)}
                  className="bios-btn px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1 cursor-pointer bg-[var(--bios-negative)] border-[var(--bios-negative)] text-white"
                >
                  <Trash2 className="w-3 h-3 shrink-0" />
                  Ocultar mensaje y resolver
                </button>
              )}
              {report.status === 'open' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSetStatus(report, 'reviewed')}
                  className="bios-btn-ghost px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Eye className="w-3 h-3 shrink-0" />
                  Marcar en revisión
                </button>
              )}
              {report.status !== 'resolved' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSetStatus(report, 'resolved')}
                  className="bios-btn-ghost px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1 cursor-pointer text-[var(--bios-positive)]"
                >
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                  Marcar resuelto
                </button>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
