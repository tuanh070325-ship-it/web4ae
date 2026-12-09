import { ConciergeBell, Headphones, MessageCircle } from 'lucide-react';

interface ChatbotLauncherProps {
  onOpen: () => void;
}

export function ChatbotLauncher({ onOpen }: ChatbotLauncherProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group relative flex h-14 w-14 items-center justify-center rounded-full border border-[#2e333d] bg-[#111216] text-white shadow-[0_16px_50px_rgba(0,0,0,0.45),0_0_0_4px_rgba(230,57,70,0.12)] transition-all hover:-translate-y-1 hover:border-[#e63946]"
      aria-label="Mở hộp thoại hỗ trợ AkibaCore AI"
    >
      <span className="pointer-events-none invisible absolute right-full mr-3 hidden whitespace-nowrap rounded-lg bg-[#111216] px-3 py-2 text-xs font-black uppercase tracking-wide text-white opacity-0 shadow-xl ring-1 ring-[#2e333d] transition-all translate-x-1 group-hover:visible group-hover:translate-x-0 group-hover:opacity-100 group-hover:ring-[#e63946] group-focus-visible:visible group-focus-visible:translate-x-0 group-focus-visible:opacity-100 sm:block">
        AI Support
      </span>
      <span className="absolute -right-0.5 -top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-400 ring-4 ring-[#111216]">
        <Headphones className="h-3 w-3 text-[#111216]" />
      </span>
      <ConciergeBell className="h-6 w-6 text-[#e63946] transition-opacity group-hover:opacity-0" />
      <MessageCircle className="absolute h-6 w-6 text-[#e63946] opacity-0 transition-opacity group-hover:opacity-100" />
    </button>
  );
}
