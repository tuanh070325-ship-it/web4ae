import { Minus, RotateCcw, ShieldCheck, X } from 'lucide-react';
import supportAvatar from '../../../img/coding.png';

interface ChatbotHeaderProps {
  minimized: boolean;
  canReset: boolean;
  onReset: () => void;
  onToggleMinimize: () => void;
  onClose: () => void;
}

export function ChatbotHeader({
  minimized,
  canReset,
  onReset,
  onToggleMinimize,
  onClose,
}: ChatbotHeaderProps) {
  return (
    <div className="flex h-[76px] items-center justify-between border-b border-[#2e333d] bg-[#171a20] px-4">
      <div className="flex min-w-0 items-center gap-3">
        <div className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-[#22252d] shadow-[0_0_26px_rgba(230,57,70,0.34)]">
          <img src={supportAvatar.src} alt="AkibaCore support" className="h-full w-full object-cover" />
          <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-[#171a20] bg-emerald-400" />
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-black uppercase tracking-wide text-white">
            AkibaCore AI Support
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-zinc-400">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            Tư vấn nhanh 24/7
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        {canReset && (
          <button
            type="button"
            onClick={onReset}
            className="flex h-9 w-9 items-center justify-center rounded border border-[#2e333d] text-zinc-300 transition-colors hover:border-[#e63946] hover:text-white"
            aria-label="Bắt đầu cuộc trò chuyện mới"
            title="Cuộc trò chuyện mới"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          onClick={onToggleMinimize}
          className="flex h-9 w-9 items-center justify-center rounded border border-[#2e333d] text-zinc-300 transition-colors hover:border-[#e63946] hover:text-white"
          aria-label={minimized ? 'Mở rộng khung chat' : 'Thu gọn khung chat'}
        >
          <Minus className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onClose}
          className="flex h-9 w-9 items-center justify-center rounded border border-[#2e333d] text-zinc-300 transition-colors hover:border-[#e63946] hover:text-white"
          aria-label="Đóng khung chat"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
