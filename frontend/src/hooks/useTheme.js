import { useCallback, useEffect, useState } from 'react';

export const SCHEMES = [
  { id: '', label: 'Azure' },
  { id: 'navy', label: 'Navy' },
  { id: 'petrol', label: 'Petrol' },
  { id: 'iris', label: 'Iris' },
  { id: 'ink', label: 'Ink' },
];

/** Whole-app designs. '' is the original design and is never changed by the others. */
export const DESIGNS = [
  { id: '', label: '1 · Standard' },
  { id: 'classic', label: '2 · Classic ERP' },
  { id: 'soft', label: '3 · Soft cards' },
  { id: 'topnav', label: '4 · Top menu' },
  { id: 'minimal', label: '5 · Minimal' },
  { id: 'bold', label: '6 · Bold' },
  { id: 'erp', label: '7 · Agentic-ERP' },
  { id: 'command', label: '8 · Command Center' },
  { id: 'triage', label: '9 · Vibrant' },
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

  const [design, setDesign] = useState(() => {
    const v = read('uiDesign', '');
    return DESIGNS.some((d) => d.id === v) ? v : '';
  });
  useEffect(() => {
    const d = document.documentElement;
    if (design) d.dataset.ui = design; else delete d.dataset.ui;
    try { localStorage.setItem('uiDesign', design); } catch { /* storage blocked */ }
  }, [design]);

  const toggle = useCallback(() => setThemeState((t) => (t === 'dark' ? 'light' : 'dark')), []);
  return { theme, toggle, scheme, setScheme: setSchemeState, design, setDesign };
}
