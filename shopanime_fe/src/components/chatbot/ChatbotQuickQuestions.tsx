interface ChatbotQuickQuestionsProps {
  questions: string[];
  variant: 'grid' | 'chips';
  disabled?: boolean;
  onSelect: (question: string) => void;
}

export function ChatbotQuickQuestions({
  questions,
  variant,
  disabled = false,
  onSelect,
}: ChatbotQuickQuestionsProps) {
  if (questions.length === 0) {
    return null;
  }

  if (variant === 'chips') {
    return (
      <div className="mb-3 flex flex-wrap gap-1.5">
        {questions.map((question) => (
          <button
            type="button"
            key={question}
            disabled={disabled}
            onClick={() => onSelect(question)}
            className="rounded-full border border-[#343d43] bg-[#101217] px-3 py-1.5 text-xs font-semibold text-zinc-300 transition-colors hover:border-[#e63946] hover:bg-[#e63946]/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {question}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div>
      <div className="mb-2 text-[11px] font-black uppercase tracking-wide text-zinc-500">
        Gợi ý câu hỏi nhanh
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {questions.map((question) => (
          <button
            type="button"
            key={question}
            disabled={disabled}
            onClick={() => onSelect(question)}
            className="min-h-12 rounded-xl border border-[#343d43] bg-white/[0.08] px-3 py-2 text-left text-xs font-bold leading-4 text-zinc-200 transition-colors hover:border-[#e63946] hover:bg-[#e63946]/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {question}
          </button>
        ))}
      </div>
    </div>
  );
}
