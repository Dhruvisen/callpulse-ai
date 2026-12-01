import { useCallback, useEffect, useState } from 'react';

export const SCHEMES = [
  { id: '', label: 'Azure' },
  { id: 'navy', label: 'Navy' },
  { id: 'petrol', label: 'Petrol' },
  { id: 'iris', label: 'Iris' },
  { id: 'ink', label: 'Ink' },
];

const read = (k, fallback) => {
  try { return localStorage.getItem(k) ?? fallback; } catch { return fallback; }
};

/** Same storage keys as Agentic ERP ('theme', 'colorScheme') so the two apps feel the same. */
export function useTheme() {
  const [theme, setThemeState] = useState(() => read('theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  const [scheme, setSchemeState] = useState(() => read('colorScheme', 'navy'));

  useEffect(() => {
    const d = document.documentElement;
    d.classList.toggle('dark', theme === 'dark');
    d.dataset.theme = theme;
    try { localStorage.setItem('theme', theme); } catch { /* storage blocked */ }
  }, [theme]);

  useEffect(() => {
    const d = document.documentElement;
    if (scheme) d.dataset.scheme = scheme; else delete d.dataset.scheme;
    try { localStorage.setItem('colorScheme', scheme); } catch { /* storage blocked */ }
  }, [scheme]);

  const toggle = useCallback(() => setThemeState((t) => (t === 'dark' ? 'light' : 'dark')), []);
  return { theme, toggle, scheme, setScheme: setSchemeState };
}
