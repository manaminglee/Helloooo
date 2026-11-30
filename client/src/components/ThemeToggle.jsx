import { useTheme } from '../hooks/useTheme';

const OPTIONS = [
  { id: 'dark', label: 'Dark', icon: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></svg>
  ) },
  { id: 'light', label: 'Light', icon: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
  ) },
  { id: 'system', label: 'Auto', icon: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></svg>
  ) },
];

/** Segmented Dark / Light / Auto switch used in Settings and the side menu. */
export function ThemeToggle({ className = '', compact = false }) {
  const [choice, , setChoice] = useTheme();
  return (
    <div className={`hl-theme-toggle${compact ? ' hl-theme-toggle--compact' : ''} ${className}`.trim()} role="radiogroup" aria-label="Theme">
      {OPTIONS.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={choice === o.id}
          className={`hl-theme-toggle__opt${choice === o.id ? ' is-on' : ''}`}
          onClick={() => setChoice(o.id)}
          title={o.id === 'system' ? 'Follow your device setting' : `${o.label} theme`}
        >
          {o.icon}
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export default ThemeToggle;
