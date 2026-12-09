import type { ReactNode } from 'react';
import { isTextUIPart, isToolUIPart, type UIMessage } from 'ai';
import { Link } from 'react-router-dom';

interface ChatbotMessageBubbleProps {
  message: UIMessage;
}

function stripThinking(value: string): string {
  return value
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<\/?think>/gi, '')
    .trim();
}

function renderInlineFormattedText(line: string, lineKey: string): ReactNode[] {
  const tokenPattern = /(\[[^\]]+\]\(\/[^\s)]+\)|\*\*[^*]+\*\*)/g;
  const segments = line.split(tokenPattern);

  return segments.map((segment, index) => {
    const key = `${lineKey}-${index}`;
    const linkMatch = /^\[([^\]]+)\]\((\/[^\s)]+)\)$/.exec(segment);
    if (linkMatch) {
      return (
        <Link
          key={key}
          to={linkMatch[2]}
          className="font-bold text-[#ff6b77] underline decoration-[#ff6b77]/60 underline-offset-2 transition-colors hover:text-white"
        >
          {linkMatch[1]}
        </Link>
      );
    }

    const boldMatch = /^\*\*([^*]+)\*\*$/.exec(segment);
    if (boldMatch) {
      return (
        <strong key={key} className="font-extrabold text-white">
          {boldMatch[1]}
        </strong>
      );
    }

    return <span key={key}>{segment}</span>;
  });
}

function renderRichMessage(text: string): ReactNode {
  const lines = text.split('\n');
  return lines.map((line, index) => (
    <span key={`line-${index}`} className="block">
      {line.trim() ? renderInlineFormattedText(line, `l-${index}`) : <br />}
    </span>
  ));
}

export function ChatbotMessageBubble({ message }: ChatbotMessageBubbleProps) {
  const isUser = message.role === 'user';
  const rawText = message.parts
    .filter(isTextUIPart)
    .map((part) => part.text)
    .join('');
  const cleanText = stripThinking(rawText);

  const hasPendingTool = message.parts.some(
    (part) => isToolUIPart(part) && part.state !== 'output-available' && part.state !== 'output-error',
  );

  if (!cleanText && !hasPendingTool) {
    return null;
  }

  return (
    <div className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
      <span className="mb-1 px-1 text-[10px] font-black uppercase tracking-wide text-zinc-500">
        {isUser ? 'Bạn' : 'AkibaCore AI'}
      </span>
      <div
        className={`max-w-[86%] rounded-2xl px-4 py-3 text-sm font-medium leading-6 shadow-[0_12px_28px_rgba(0,0,0,0.16)] ${
          isUser
            ? 'rounded-br-md bg-[#e63946] font-semibold text-white'
            : 'rounded-bl-md border border-[#343d43] bg-white/[0.06] text-zinc-100 backdrop-blur'
        }`}
      >
        {cleanText ? (
          <div className="space-y-1 break-words">{renderRichMessage(cleanText)}</div>
        ) : (
          <span className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-300">
            <span className="h-2 w-2 animate-pulse rounded-full bg-[#e63946]" />
            Đang tìm thông tin phù hợp cho bạn...
          </span>
        )}
      </div>
    </div>
  );
}
