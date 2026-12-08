import { useEffect } from 'react';
import { CheckCircle2, XCircle, Info, X } from 'lucide-react';

export interface ToastProps {
  type: 'success' | 'error' | 'info';
  title: string;
  message?: string;
  onClose: () => void;
  durationMs?: number;
}

export function Toast({ type, title, message, onClose, durationMs = 4500 }: ToastProps) {
  useEffect(() => {
    const timer = setTimeout(onClose, durationMs);
    return () => clearTimeout(timer);
  }, [onClose, durationMs]);

  const Icon = type === 'success' ? CheckCircle2 : type === 'error' ? XCircle : Info;
  const toneStyles =
    type === 'success'
      ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-100 shadow-[0_0_20px_rgba(16,185,129,0.3)]'
      : type === 'error'
      ? 'border-red-500/40 bg-red-950/90 text-red-100 shadow-[0_0_20px_rgba(239,68,68,0.3)]'
      : 'border-blue-500/40 bg-blue-950/90 text-blue-100 shadow-[0_0_20px_rgba(59,130,246,0.3)]';

  const iconColor =
    type === 'success' ? 'text-emerald-400' : type === 'error' ? 'text-red-400' : 'text-blue-400';

  return (
    <div
      role="alert"
      className={`fixed top-6 right-6 z-50 flex items-start gap-3.5 max-w-md w-full p-4 rounded-xl border backdrop-blur-md transition-all duration-300 animate-in fade-in slide-in-from-top-4 ${toneStyles}`}
    >
      <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${iconColor}`} />
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-sm leading-snug">{title}</p>
        {message && <p className="text-xs opacity-90 mt-1 leading-relaxed">{message}</p>}
      </div>
      <button
        onClick={onClose}
        className="shrink-0 p-1 rounded-md opacity-70 hover:opacity-100 transition-opacity"
        aria-label="Close notification"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}