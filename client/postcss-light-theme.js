/**
 * postcss-light-theme — generates [data-theme='light'] counterparts for the
 * legacy dark stylesheets (index.css, live.css, landing-*.css, ...), which
 * hard-code white text and midnight surfaces instead of using --hl-* tokens.
 *
 * For each rule in an allow-listed file it looks at literal colours:
 *   color: white-ish            -> plum ink (alpha mapped up for legibility)
 *   background(-color): dark    -> white surface (keeps the alpha)
 *   background: faint white     -> faint plum
 *   border(-color): faint white -> plum hairline
 * and emits `[data-theme='light'] <selector> { ... }` right after the rule
 * (same @media context). Rules that paint a solid accent / gradient fill, or
 * that style video stages, tiles and media overlays, are left alone so their
 * white-on-dark text stays readable. Hand-written fixes live in
 * src/styles/theme-light.css, which loads later and wins.
 */
const FILES = /[\\/](index\.css|ui-redesign\.css|landing-v4\.css|landing-motion\.css|mm-design-system\.css|helloooo-brand\.css|live\.css|ios-native\.css|video-overhaul\.css|gifts\.css)$/;
const SKIP_SELECTOR = /video|stage|tile|pip\b|camera|cam-|player|preview-video|webcam|remote|local-feed|lv4-card--video|scene|boot-screen|::?-webkit-scrollbar|::selection|::placeholder|keyframes|tooltip|toast|live-flag|badge--live|data-theme/i;
const TW_UTILITY = /^\.(?:[a-z0-9-]+\\?:)*-?(?:bg|text|border|from|via|to|ring|shadow|divide|placeholder|fill|stroke|outline|decoration|accent|caret)-/;

const INK = '30, 8, 56';
const HAIR = '56, 14, 99';

function parseColor(v) {
  const s = String(v).trim().toLowerCase();
  if (s === 'white' || s === '#fff' || s === '#ffffff') return { r: 255, g: 255, b: 255, a: 1 };
  let m = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/);
  if (m) {
    let h = m[1];
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
  }
  m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/);
  if (m) {
    let a = m[4] == null ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { r: +m[1], g: +m[2], b: +m[3], a };
  }
  return null;
}
const lum = ({ r, g, b }) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
const sat = ({ r, g, b }) => (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
const whiteish = (c) => c && lum(c) > 0.86 && sat(c) < 0.12;
const darkish = (c) => c && lum(c) < 0.16 && sat(c) < 0.3;

function hue({ r, g, b }) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!d) return 0;
  let h;
  if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
/** Pastel text meant for midnight -> a deep shade of the same family. */
function deepFor(c) {
  const h = hue(c);
  if (h >= 200 && h < 320) return '#5A1ED1';
  if (h >= 75 && h < 200) return '#0F7A50';
  if (h >= 40 && h < 75) return '#8A6500';
  return '#C2302D';
}
const pastel = (c) => c && lum(c) > 0.55 && sat(c) >= 0.12;

function inkFor(a) {
  if (a >= 0.85) return `rgb(${INK})`;
  if (a >= 0.6) return `rgba(${INK}, 0.76)`;
  if (a >= 0.4) return `rgba(${INK}, 0.64)`;
  return `rgba(${INK}, 0.56)`;
}

function prefix(sel) {
  return sel.split(',').map((s) => {
    const t = s.trim();
    if (/^(html|:root)\b/.test(t)) return t.replace(/^(html|:root)/, "html[data-theme='light']");
    return `[data-theme='light'] ${t}`;
  }).join(', ');
}

function plugin() {
  return {
    postcssPlugin: 'postcss-light-theme',
    Once(root, { Rule, Declaration }) {
      const file = root.source?.input?.file || '';
      const clones = [];
      root.walkRules((rule) => {
        const src = rule.source?.input?.file || file;
        if (!FILES.test(src)) return;
        if (rule.parent?.type === 'atrule' && /keyframes/i.test(rule.parent.name)) return;
        const sels = rule.selectors || [];
        if (!sels.length || sels.some((s) => SKIP_SELECTOR.test(s) || TW_UTILITY.test(s.trim()))) return;
        // Solid accent / gradient / image fill -> white text is intentional.
        let accentFill = false;
        rule.walkDecls(/^background(-color|-image)?$/, (d) => {
          const v = d.value.toLowerCase();
          if (/gradient|url\(/.test(v) && !/rgba\(\s*(110|255|184)[^)]*,\s*0?\.(0\d|1\d?)\s*\)/.test(v)) accentFill = true;
          const c = parseColor(v);
          if (c && c.a > 0.5 && sat(c) > 0.35) accentFill = true;
        });
        const out = [];
        rule.walkDecls((d) => {
          if (d.parent !== rule) return;
          const prop = d.prop.toLowerCase();
          const imp = d.important;
          if (prop === 'color') {
            if (accentFill) return;
            const c = parseColor(d.value);
            if (whiteish(c)) out.push(new Declaration({ prop, value: inkFor(c.a), important: imp }));
            else if (pastel(c)) out.push(new Declaration({ prop, value: deepFor(c), important: imp }));
          } else if (prop === 'background' || prop === 'background-color') {
            const c = parseColor(d.value);
            if (!c) return;
            if (darkish(c)) out.push(new Declaration({ prop: 'background-color', value: c.a >= 0.92 ? '#FFFFFF' : `rgba(255, 255, 255, ${Math.max(c.a, 0.7).toFixed(2)})`, important: imp }));
            else if (whiteish(c) && c.a <= 0.2) out.push(new Declaration({ prop: 'background-color', value: `rgba(${HAIR}, ${Math.min(c.a * 0.9 + 0.02, 0.16).toFixed(3)})`, important: imp }));
          } else if (/^border(-(top|right|bottom|left))?(-color)?$/.test(prop)) {
            const m = d.value.match(/rgba?\([^)]*\)|#[0-9a-f]{3,8}\b|\bwhite\b/i);
            if (!m) return;
            const c = parseColor(m[0]);
            if (whiteish(c) && c.a <= 0.4) out.push(new Declaration({ prop, value: d.value.replace(m[0], `rgba(${HAIR}, ${Math.min(c.a + 0.06, 0.3).toFixed(2)})`), important: imp }));
            else if (darkish(c)) out.push(new Declaration({ prop, value: d.value.replace(m[0], `rgba(${HAIR}, 0.14)`), important: imp }));
          }
        });
        if (out.length) clones.push([rule, out]);
      });
      for (const [rule, decls] of clones) {
        const r = new Rule({ selector: prefix(rule.selector) });
        decls.forEach((d) => r.append(d));
        rule.after(r);
      }
    },
  };
}
plugin.postcss = true;
export default plugin;
