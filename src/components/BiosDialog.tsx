import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface BiosDialogProps {
  open: boolean;
  title: string;
  maxWidthClass?: string;
  onClose: () => void;
  children: ReactNode;
}

export function BiosDialog({
  open,
  title,
  maxWidthClass = 'max-w-lg',
  onClose,
  children,
}: BiosDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`bios-frame-double w-full ${maxWidthClass}`}>
        <div className="bios-bar flex items-center justify-between gap-4 px-4 py-2">
          <h2 className="text-sm font-semibold truncate">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="p-1 hover:bg-black/15 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}
