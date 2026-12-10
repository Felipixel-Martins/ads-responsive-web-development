import { AlertCircle, CheckCircle2, Clock, Scissors, X } from 'lucide-react';
import React from 'react';
import { APPOINTMENT_STATUS_LABELS } from '../../shared/appointments.ts';
import type { AppointmentStatus } from '../../shared/types.ts';

export const StatusLabel: React.FC<{ status: AppointmentStatus }> = ({ status }) => {
  const map: Record<AppointmentStatus, { color: string; icon: React.ReactNode }> = {
    pending_approval: {
      color: 'text-amber-700',
      icon: <Clock className="h-3.5 w-3.5 shrink-0" />,
    },
    confirmed: {
      color: 'text-emerald-700',
      icon: <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />,
    },
    in_progress: {
      color: 'text-sky-700',
      icon: <Scissors className="h-3.5 w-3.5 shrink-0" />,
    },
    completed: {
      color: 'text-zinc-800',
      icon: <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />,
    },
    rejected: {
      color: 'text-red-700',
      icon: <X className="h-3.5 w-3.5 shrink-0" />,
    },
    cancelled: {
      color: 'text-zinc-500',
      icon: <X className="h-3.5 w-3.5 shrink-0" />,
    },
    no_show: {
      color: 'text-red-700',
      icon: <AlertCircle className="h-3.5 w-3.5 shrink-0" />,
    },
    expired: {
      color: 'text-zinc-500',
      icon: <Clock className="h-3.5 w-3.5 shrink-0" />,
    },
  };
  const cfg = map[status];
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${cfg.color}`}>
      {cfg.icon}
      <span>{APPOINTMENT_STATUS_LABELS[status]}</span>
    </span>
  );
};

export const SafeImage: React.FC<{
  src?: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
}> = ({ src, alt, className = '', fallbackTitle }) => {
  const [failed, setFailed] = React.useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-zinc-900 text-zinc-300 ${className}`}
      >
        <Scissors className="h-7 w-7 text-[#9A6B2F]" />
        {fallbackTitle && (
          <span className="mt-2 px-4 text-center text-xs font-medium text-zinc-400">
            {fallbackTitle}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidth?: string;
}> = ({ open, onClose, title, children, maxWidth = 'max-w-lg' }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
      <div
        className={`w-full ${maxWidth} rounded-xl border border-zinc-200 bg-white p-6 shadow-xl my-8`}
      >
        <div className="flex items-center justify-between gap-4 border-b border-zinc-100 pb-4">
          <h3 className="text-lg font-semibold text-zinc-900">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 cursor-pointer"
            aria-label="Fechar janela"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
};

export const AlertBanner: React.FC<{
  type: 'error' | 'success' | 'info' | 'warning';
  message: string;
  onDismiss?: () => void;
}> = ({ type, message, onDismiss }) => {
  const styles = {
    error: 'border-red-200 bg-red-50 text-red-900',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    info: 'border-zinc-200 bg-zinc-50 text-zinc-800',
    warning: 'border-amber-200 bg-amber-50 text-amber-900',
  }[type];

  return (
    <div
      role="alert"
      className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${styles}`}
    >
      <div className="flex items-start gap-2.5">
        {type === 'success' ? (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
        ) : (
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
        )}
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="rounded p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
          aria-label="Dispensar aviso"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
};
