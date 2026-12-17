import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

const STATUS_STYLES = {
  'STARTING SOON': 'bg-[#FBF3DF] text-[#9A6F14] border-[#ECD59B]',
  UPCOMING: 'bg-[#FBF3DF] text-[#9A6F14] border-[#ECD59B]',
  LIVE: 'bg-[#FBEAE9] text-[#B8322E] border-[#F2C7C5]',
  PAUSED: 'bg-amber-50 text-amber-800 border-amber-200',
  CANCELLED: 'bg-stone-100 text-stone-700 border-stone-300',
  'AT HOUSE': 'bg-[#FBEAE9] text-[#B8322E] border-[#F2C7C5]',
  MOVING: 'bg-[#FBF3DF] text-[#9A6F14] border-[#ECD59B]',
  BREAK: 'bg-amber-50 text-amber-800 border-amber-200',
  'COMPLETED FOR TODAY': 'bg-[#E4EFEA] text-[#0F3D2E] border-[#C1DDD0]',
  Current: 'bg-[#FBEAE9] text-[#B8322E] border-[#F2C7C5]',
  CURRENT: 'bg-[#FBEAE9] text-[#B8322E] border-[#F2C7C5]',
  Completed: 'bg-[#E4EFEA] text-[#0F3D2E] border-[#C1DDD0]',
  COMPLETED: 'bg-[#E4EFEA] text-[#0F3D2E] border-[#C1DDD0]',
  Scheduled: 'bg-[#FBF3DF] text-[#8A6211] border-[#ECD59B]',
  SCHEDULED: 'bg-[#FBF3DF] text-[#8A6211] border-[#ECD59B]',
  Skipped: 'bg-stone-100 text-stone-600 border-stone-200',
  SKIPPED: 'bg-stone-100 text-stone-600 border-stone-200',
  Rescheduled: 'bg-sky-50 text-sky-700 border-sky-200',
  RESCHEDULED: 'bg-sky-50 text-sky-700 border-sky-200',
  pending: 'bg-[#FBEAE9] text-[#B8322E] border-[#F2C7C5]',
  REQUESTED: 'bg-[#FBEAE9] text-[#B8322E] border-[#F2C7C5]',
  ACCEPTED: 'bg-[#FBF3DF] text-[#9A6F14] border-[#ECD59B]',
  IN_PROGRESS: 'bg-sky-50 text-sky-700 border-sky-200',
  handled: 'bg-[#E4EFEA] text-[#0F3D2E] border-[#C1DDD0]',
  ACTIVE: 'bg-[#E4EFEA] text-[#0F3D2E] border-[#C1DDD0]',
  HIDDEN: 'bg-amber-50 text-amber-800 border-amber-200',
  DELETED: 'bg-stone-100 text-stone-600 border-stone-300'
};

export function StatusBadge({ status, pulse = false }) {
  const cls = STATUS_STYLES[status] || 'bg-stone-100 text-stone-700 border-stone-200';
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold tracking-wide border ${cls}`}
    >
      {pulse && <span className="w-2 h-2 rounded-full bg-[#B8322E] live-pulse-dot" />}
      <span>{status}</span>
    </span>
  );
}

export function SectionHeader({ title, subtitle, action }) {
  return (
    <div className="flex items-start justify-between gap-3 mb-4">
      <div>
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#18211D] leading-tight">
          {title}
        </h2>
        {subtitle && <p className="text-sm text-[#4E5D56] mt-0.5">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function Modal({ open, onClose, title, subtitle, children, maxWidth = 'max-w-lg' }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B2E22]/55 backdrop-blur-sm p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`w-full ${maxWidth} bg-white rounded-t-3xl sm:rounded-2xl border border-[#E6DFD3] shadow-2xl max-h-[92vh] flex flex-col overflow-hidden`}
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#E6DFD3] bg-[#FAF7F2]">
          <div>
            <h3 className="font-display text-lg font-bold text-[#18211D]">{title}</h3>
            {subtitle && <p className="text-xs text-[#4E5D56] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl border border-[#E6DFD3] bg-white text-[#4E5D56] hover:text-[#18211D] grid place-items-center cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title = 'Confirm Action',
  description,
  confirmLabel = 'Confirm',
  confirmPhrase = '',
  requireReason = false,
  reasonLabel = 'Reason',
  danger = true,
  busy = false
}) {
  const [typedPhrase, setTypedPhrase] = useState('');
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (open) {
      setTypedPhrase('');
      setReason('');
    }
  }, [open]);

  const phraseMismatch = confirmPhrase && typedPhrase.trim() !== confirmPhrase;
  const reasonMissing = requireReason && reason.trim().length < 2;

  return (
    <Modal open={open} onClose={onClose} title={title} maxWidth="max-w-md">
      <div className="space-y-4">
        <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-[#FBEAE9]/70 border border-[#F2C7C5]">
          <AlertTriangle className="w-5 h-5 text-[#B8322E] shrink-0 mt-0.5" />
          <p className="text-sm text-[#18211D] leading-relaxed">{description}</p>
        </div>

        {requireReason && (
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#4E5D56] mb-1">
              {reasonLabel}
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Enter brief reason..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm"
            />
          </div>
        )}

        {confirmPhrase && (
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#4E5D56] mb-1">
              Type <span className="font-mono-tech text-[#B8322E]">{confirmPhrase}</span> to confirm
            </label>
            <input
              type="text"
              value={typedPhrase}
              onChange={(e) => setTypedPhrase(e.target.value)}
              placeholder={confirmPhrase}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm font-mono-tech"
            />
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-[#E6DFD3] bg-white text-xs font-bold text-[#4E5D56] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || Boolean(phraseMismatch) || Boolean(reasonMissing)}
            onClick={() => onConfirm?.({ reason: reason.trim(), confirmPhrase: typedPhrase.trim() })}
            className={`px-4 py-2.5 rounded-xl text-xs font-extrabold text-white cursor-pointer disabled:opacity-40 ${
              danger ? 'bg-[#B8322E] hover:bg-[#9E2824]' : 'bg-[#0F3D2E] hover:bg-[#175742]'
            }`}
          >
            {busy ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="text-center py-8 px-4 rounded-2xl border border-dashed border-[#E6DFD3] bg-[#FAF7F2]/60">
      {Icon && (
        <div className="w-11 h-11 rounded-2xl bg-[#E4EFEA] text-[#0F3D2E] grid place-items-center mx-auto mb-3">
          <Icon className="w-5 h-5" />
        </div>
      )}
      <p className="font-semibold text-[#18211D] text-sm">{title}</p>
      {description && <p className="text-xs text-[#4E5D56] mt-1 max-w-sm mx-auto">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
