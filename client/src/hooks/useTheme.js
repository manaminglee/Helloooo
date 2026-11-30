import { useEffect, useState } from 'react';
import { getThemeChoice, resolveTheme, setThemeChoice, onThemeChange } from '../utils/theme';

/** [choice, resolved, setChoice] — choice is 'dark' | 'light' | 'system'. */
export function useTheme() {
  const [state, setState] = useState(() => ({ choice: getThemeChoice(), resolved: resolveTheme() }));
  useEffect(() => onThemeChange((choice, resolved) => setState({ choice, resolved })), []);
  return [state.choice, state.resolved, setThemeChoice];
}
