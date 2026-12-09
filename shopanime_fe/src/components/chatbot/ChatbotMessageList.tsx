import { useEffect, useRef } from 'react';
import type { UIMessage } from 'ai';
import supportAvatar from '../../../img/coding.png';
import { STARTER_QUESTIONS } from './chatbot.constants';
import { ChatbotMessageBubble } from './ChatbotMessageBubble';
import { ChatbotQuickQuestions } from './ChatbotQuickQuestions';

interface ChatbotMessageListProps {
  messages: UIMessage[];
  isBusy: boolean;
  onSelectQuestion: (question: string) => void;
}

export function ChatbotMessageList({
  messages,
  isBusy,
  onSelectQuestion,
}: ChatbotMessageListProps) {
  const scrollAnchorRef = useRef<HTMLDivElement | null>(null);
  const hasUserMessage = messages.some((message) => message.role === 'user');
  const lastMessage = messages[messages.length - 1];
  const showTypingPlaceholder = isBusy && (!lastMessage || lastMessage.role === 'user');

  useEffect(() => {
    scrollAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, isBusy]);

  return (
    <div className="flex-1 space-y-4 overflow-y-auto px-4 py-5">
      {!hasUserMessage && (
        <div className="flex min-h-[260px] flex-col justify-center">
          <div className="mx-auto max-w-[310px] text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-[#22252d] shadow-[0_12px_30px_rgba(0,0,0,0.28)]">
              <img src={supportAvatar.src} alt="AkibaCore support" className="h-full w-full object-cover" />
            </div>
            <div className="text-lg font-black text-white">Xin chào từ AkibaCore!</div>
            <p className="mt-1 text-xs font-semibold leading-5 text-zinc-400">
              Mình có thể gợi ý manga hợp gu, kiểm tra ưu đãi, phí ship hoặc hỗ trợ đơn hàng ngay cho bạn.
            </p>
          </div>
        </div>
      )}

      {messages.map((message) => (
        <ChatbotMessageBubble key={message.id} message={message} />
      ))}

      {showTypingPlaceholder && (
        <div className="flex justify-start">
          <div className="inline-flex items-center gap-2 rounded-2xl border border-[#2e333d] bg-white/[0.06] px-3.5 py-2.5 text-xs font-semibold text-zinc-300">
            <span className="h-2 w-2 animate-pulse rounded-full bg-[#e63946]" />
            AkibaCore AI đang trả lời...
          </div>
        </div>
      )}

      {!hasUserMessage && (
        <ChatbotQuickQuestions
          questions={STARTER_QUESTIONS}
          variant="grid"
          disabled={isBusy}
          onSelect={onSelectQuestion}
        />
      )}

      <div ref={scrollAnchorRef} />
    </div>
  );
}
