'use client';

import { useMemo, useRef, useState } from 'react';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';
import { apiUrl, getAuthToken } from '../../lib/api';
import {
  FOLLOW_UP_SUGGESTIONS,
  getChatbotSessionId,
  resetChatbotSessionId,
} from './chatbot.constants';
import { ChatbotComposer } from './ChatbotComposer';
import { ChatbotHeader } from './ChatbotHeader';
import { ChatbotLauncher } from './ChatbotLauncher';
import { ChatbotMessageList } from './ChatbotMessageList';
import { ChatbotQuickQuestions } from './ChatbotQuickQuestions';

export function ChatbotWidget() {
  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [input, setInput] = useState('');
  const [sessionId, setSessionId] = useState(() => getChatbotSessionId());
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: apiUrl('/chatbot/stream'),
        headers: (): Record<string, string> => {
          const token = getAuthToken();
          return token ? { Authorization: `Bearer ${token}` } : {};
        },
        body: () => ({
          sessionId,
          pageUrl:
            typeof window !== 'undefined'
              ? `${window.location.pathname}${window.location.search}`
              : '/',
        }),
      }),
    [sessionId],
  );

  const { messages, sendMessage, status, stop, error, setMessages, clearError } = useChat({
    id: sessionId,
    transport,
  });

  const isBusy = status === 'submitted' || status === 'streaming';
  const hasConversation = messages.length > 0;

  const focusInput = () => {
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleOpen = () => {
    setOpen(true);
    setMinimized(false);
    focusInput();
  };

  const handleSendText = (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isBusy) {
      return;
    }
    setInput('');
    clearError();
    void sendMessage({ text: trimmed });
    focusInput();
  };

  const handleReset = () => {
    if (isBusy) {
      stop();
    }
    clearError();
    setMessages([]);
    setSessionId(resetChatbotSessionId());
    focusInput();
  };

  return (
    <div className="fixed bottom-4 right-4 z-[70] sm:bottom-6 sm:right-6">
      {open && (
        <section
          className={`mb-4 w-[calc(100vw-2rem)] max-w-[420px] overflow-hidden rounded-2xl border border-[#2e333d] bg-[#101217] text-white shadow-[0_28px_90px_rgba(0,0,0,0.58)] transition-all sm:w-[420px] ${
            minimized ? 'h-[76px]' : 'h-[min(660px,calc(100vh-8rem))]'
          }`}
          aria-label="AkibaCore AI customer support chat"
        >
          <ChatbotHeader
            minimized={minimized}
            canReset={hasConversation}
            onReset={handleReset}
            onToggleMinimize={() => setMinimized((current) => !current)}
            onClose={() => setOpen(false)}
          />

          {!minimized && (
            <div className="flex h-[calc(100%-76px)] flex-col bg-[radial-gradient(circle_at_50%_20%,rgba(230,57,70,0.12),transparent_32%),linear-gradient(180deg,#101217_0%,#111216_55%,#151119_100%)]">
              <ChatbotMessageList
                messages={messages}
                isBusy={isBusy}
                onSelectQuestion={handleSendText}
              />

              <div className="border-t border-[#2e333d] bg-[#15171d]/95 p-4 backdrop-blur">
                {hasConversation && !isBusy && (
                  <ChatbotQuickQuestions
                    questions={FOLLOW_UP_SUGGESTIONS}
                    variant="chips"
                    disabled={isBusy}
                    onSelect={handleSendText}
                  />
                )}

                {error && (
                  <div className="mb-3 rounded-lg border border-[#e63946]/30 bg-[#e63946]/10 px-3 py-2 text-xs font-semibold text-[#ff9aa8]">
                    {error.message || 'Trợ lý AI tạm thời chưa phản hồi được, bạn vui lòng thử lại nhé.'}
                  </div>
                )}

                <ChatbotComposer
                  input={input}
                  inputRef={inputRef}
                  isBusy={isBusy}
                  onInputChange={setInput}
                  onSubmit={() => handleSendText(input)}
                  onStop={stop}
                />
              </div>
            </div>
          )}
        </section>
      )}

      {!open && <ChatbotLauncher onOpen={handleOpen} />}
    </div>
  );
}
