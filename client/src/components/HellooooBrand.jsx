/**
 * Helloooo brand v2 — chat-bubble icon + rounded "Helloooo" wordmark.
 * Palette: purple #6E2CF2, coral #FF5E5B, yellow #FFC800, plum #380E63.
 * The dark-UI variants carry an off-white sticker halo so the plum outline
 * still reads on midnight surfaces.
 */

export const HELLOOOO_LOGO = '/helloooo-logo.png';
export const HELLOOOO_ICON = '/helloooo-icon-dark.svg';
export const HELLOOOO_ICON_LIGHT = '/helloooo-icon.svg';
export const HELLOOOO_ICON_SIMPLE = '/favicon.svg';
export const HELLOOOO_WORDMARK = '/helloooo-wordmark.svg';
export const HELLOOOO_WORDMARK_DARK = '/helloooo-wordmark-dark.svg';
export const HELLOOOO_WORDMARK_COMPACT = '/helloooo-wordmark-compact.svg';
export const HELLOOOO_WORDMARK_COMPACT_DARK = '/helloooo-wordmark-compact-dark.svg';
export const HELLOOOO_TAGLINE = 'Meet beyond the scroll.';
export const HELLOOOO_EMOJI = '👋';

export function HellooooLogo({ size = 40, className = '', alt = 'Helloooo', variant = 'dark' }) {
  const src = size <= 28 ? HELLOOOO_ICON_SIMPLE : variant === 'light' ? HELLOOOO_ICON_LIGHT : HELLOOOO_ICON;
  return (
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      className={`helloooo-logo ${className}`.trim()}
      style={{ width: size, height: size, maxWidth: size, maxHeight: size }}
      decoding="async"
    />
  );
}

/** v2 wordmark. Small sizes use the letters-only cut so accents never turn to specks. */
export function HellooooBrand({ size = 'md', className = '', as: Tag = 'span', variant = 'dark', compact }) {
  const sizeClass = size === 'sm' ? 'helloooo-brand--sm' : size === 'lg' ? 'helloooo-brand--lg' : size === 'xl' ? 'helloooo-brand--xl' : '';
  const useCompact = compact ?? (size === 'sm' || size === 'md');
  const src = useCompact
    ? (variant === 'light' ? HELLOOOO_WORDMARK_COMPACT : HELLOOOO_WORDMARK_COMPACT_DARK)
    : (variant === 'light' ? HELLOOOO_WORDMARK : HELLOOOO_WORDMARK_DARK);
  return (
    <Tag className={`helloooo-brand helloooo-brand--mark ${sizeClass} ${className}`.trim()} aria-label="Helloooo">
      <img src={src} alt="Helloooo" className="helloooo-wordmark" decoding="async" />
    </Tag>
  );
}

/**
 * Circular Helloooo loader — orbit ring with brand core.
 */
export function HellooooLoader({
  label = 'Connecting…',
  hint = '',
  size = 148,
  className = '',
  transparent = false,
}) {
  const text = 'Helloooo · Helloooo · ';
  return (
    <div
      className={`helloooo-loader${transparent ? ' helloooo-loader--transparent' : ''} ${className}`.trim()}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <div className="helloooo-loader__ring" style={{ width: size, height: size }}>
        <div className="helloooo-loader__halo" aria-hidden />
        <svg className="helloooo-loader__svg" viewBox="0 0 100 100" aria-hidden>
          <defs>
            <path id="helloooo-circle" d="M 50,50 m -36,0 a 36,36 0 1,1 72,0 a 36,36 0 1,1 -72,0" />
          </defs>
          <text className="helloooo-loader__path-text">
            <textPath href="#helloooo-circle" startOffset="0%">
              {text}
            </textPath>
          </text>
        </svg>
        <div className="helloooo-loader__core">
          <HellooooLogo size={Math.max(28, Math.round(size * 0.28))} />
        </div>
      </div>
      {label ? <p className="helloooo-loader__label">{label}</p> : null}
      {hint ? <p className="helloooo-loader__hint">{hint}</p> : null}
      <div className="helloooo-loader__bar" aria-hidden>
        <span />
      </div>
    </div>
  );
}

export function HellooooLockup({ logoSize = 40, brandSize = 'lg', showTagline = false, className = '' }) {
  return (
    <div className={`helloooo-lockup ${className}`.trim()}>
      <HellooooLogo size={logoSize} className="helloooo-lockup__logo" />
      <div className="helloooo-lockup__text">
        <HellooooBrand size={brandSize} as="h1" />
        {showTagline && (
          <p className="helloooo-lockup__tagline">
            {HELLOOOO_TAGLINE}
          </p>
        )}
      </div>
    </div>
  );
}
