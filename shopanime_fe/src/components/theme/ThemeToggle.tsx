import { Moon, Sun } from 'lucide-react';
import { useTheme } from './ThemeProvider';

interface ThemeToggleProps {
  compact?: boolean;
  className?: string;
}

export function ThemeToggle({ compact = true, className = '' }: ThemeToggleProps) {
  const { resolvedTheme, toggleTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      data-testid="theme-toggle"
      aria-label={isDark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
      title={isDark ? 'Chế độ Sáng (Light Mode)' : 'Chế độ Tối (Dark Mode)'}
      className={`inline-flex items-center justify-center gap-2 rounded-full border border-[#2e333d] bg-[#1a1b22] text-zinc-200 transition-colors hover:border-[#e63946] hover:text-white ${
        compact ? 'h-9 w-9' : 'px-3 py-1.5 text-xs font-bold'
      } ${className}`}
    >
      {isDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-sky-500" />}
      {!compact && <span>{isDark ? 'Light' : 'Dark'}</span>}
    </button>
  );
}
