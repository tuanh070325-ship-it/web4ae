import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { apiGet } from '../../lib/api';
import {
  applyThemeToDocument,
  getStoredTheme,
  isValidThemeMode,
  resolveTheme,
  saveStoredTheme,
} from '../../lib/theme';
import type { ApiResponse, PublicSettings, ThemeMode } from '../../lib/types';

interface ThemeContextValue {
  theme: ThemeMode;
  resolvedTheme: 'dark' | 'light';
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() => getStoredTheme() ?? 'dark');
  const [resolvedTheme, setResolvedTheme] = useState<'dark' | 'light'>(() =>
    resolveTheme(getStoredTheme() ?? 'dark'),
  );

  // Sync DOM class whenever theme state changes
  useEffect(() => {
    const nextResolved = applyThemeToDocument(theme);
    setResolvedTheme(nextResolved);

    if (theme !== 'system' || typeof window === 'undefined' || !window.matchMedia) {
      return;
    }

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => {
      setResolvedTheme(applyThemeToDocument('system'));
    };
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, [theme]);

  // If user has no explicit local override, honor public default_theme from /api/settings
  useEffect(() => {
    if (getStoredTheme() !== null) {
      return;
    }
    let active = true;
    apiGet<ApiResponse<PublicSettings>>('/settings', { suppressUnauthorizedEvent: true })
      .then((res) => {
        if (!active) {
          return;
        }
        const serverDefault = res.data?.default_theme;
        if (isValidThemeMode(serverDefault)) {
          setThemeState(serverDefault);
        }
      })
      .catch(() => {
        // Keep dark default silently if backend is unreachable
      });

    return () => {
      active = false;
    };
  }, []);

  const setTheme = useCallback((mode: ThemeMode) => {
    saveStoredTheme(mode);
    setThemeState(mode);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((current) => {
      const currentResolved = resolveTheme(current);
      const next: ThemeMode = currentResolved === 'dark' ? 'light' : 'dark';
      saveStoredTheme(next);
      return next;
    });
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return ctx;
}
