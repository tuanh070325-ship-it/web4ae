import type { FormEvent, KeyboardEvent, RefObject } from 'react';
import { Send, Square } from 'lucide-react';
import { CHATBOT_MAX_INPUT_LENGTH } from './chatbot.constants';

interface ChatbotComposerProps {
  input: string;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  isBusy: boolean;
  onInputChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
}

export function ChatbotComposer({
  input,
  inputRef,
  isBusy,
  onInputChange,
  onSubmit,
  onStop,
}: ChatbotComposerProps) {
  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      onSubmit();
    }
  };

  return (
    <form onSubmit={handleFormSubmit} className="flex items-end gap-2">
      <div className="relative flex-1">
        <textarea
          ref={inputRef}
          value={input}
          onChange={(event) => onInputChange(event.target.value)}
          onKeyDown={handleKeyDown}
          rows={1}
          maxLength={CHATBOT_MAX_INPUT_LENGTH}
          placeholder="Hỏi về manga, khuyến mãi, phí ship, đơn hàng..."
          className="max-h-24 min-h-12 w-full resize-none rounded-xl border border-[#343d43] bg-[#0f1115] px-4 py-3 text-sm text-white outline-none transition-colors placeholder:text-zinc-500 focus:border-[#e63946]"
        />
        {input.length > CHATBOT_MAX_INPUT_LENGTH - 150 && (
          <span className="pointer-events-none absolute bottom-1.5 right-3 text-[10px] font-semibold text-zinc-500">
            {input.length}/{CHATBOT_MAX_INPUT_LENGTH}
          </span>
        )}
      </div>

      {isBusy ? (
        <button
          type="button"
          onClick={onStop}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#343d43] bg-[#1e222b] text-white transition-colors hover:border-[#e63946] hover:bg-[#e63946]/20"
          aria-label="Dừng phản hồi"
          title="Dừng"
        >
          <Square className="h-4 w-4 fill-current" />
        </button>
      ) : (
        <button
          type="submit"
          disabled={!input.trim()}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#e63946] text-white transition-colors hover:bg-[#ff4d5a] disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-500"
          aria-label="Gửi tin nhắn"
        >
          <Send className="h-4 w-4" />
        </button>
      )}
    </form>
  );
}
