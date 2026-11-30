import React, { Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { BootScreen } from './components/BootScreen';
import { isChunkLoadError } from './utils/lazyRetry';
import { markIosPlatformClasses } from './utils/iosPlatform';
import { armIosMediaUnlock } from './utils/iosMediaUnlock';
import { bootIosNativeShell } from './utils/iosNativeBoot';
import './index.css';
import './styles/ui-redesign.css';
import './styles/landing-v4.css';
import './styles/ios-native.css';
import './styles/helloooo-tokens.css';
import './styles/helloooo-video-v2.css';
import './styles/helloooo-group-v2.css';
import './styles/helloooo-modes-v2.css';
import './styles/theme-light.css';
import { applyStoredTheme, onThemeChange } from './utils/theme';

// Theme: index.html already set data-theme before paint; keep it in sync
// with the stored choice, other tabs and (on "Auto") the OS setting.
applyStoredTheme();
onThemeChange(() => {});

markIosPlatformClasses();
armIosMediaUnlock();
void bootIosNativeShell();

// Admin is a separate route — never ship it in the main landing bundle.
const AdminDashboard = lazy(() =>
  import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);

const LegalPage = lazy(() => import('./legal/LegalPage'));

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, reloading: false };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error) {
    if (isChunkLoadError(error)) {
      try {
        if (!sessionStorage.getItem('helloooo_chunk_reload')) {
          sessionStorage.setItem('helloooo_chunk_reload', '1');
          this.setState({ reloading: true });
          window.location.reload();
        }
      } catch {
        /* ignore */
      }
    }
  }

  handleReload = () => {
    try {
      sessionStorage.removeItem('helloooo_chunk_reload');
    } catch {
      /* ignore */
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      const chunkErr = isChunkLoadError(this.state.error);
      let alreadyTriedReload = false;
      try {
        alreadyTriedReload = !!sessionStorage.getItem('helloooo_chunk_reload');
      } catch {
        /* ignore */
      }

      if (this.state.reloading) {
        return <BootScreen hint="Updating" />;
      }

      return (
        <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#0B0614', color: '#fff', fontFamily: 'system-ui,sans-serif', padding: 24, textAlign: 'center', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 18, color: chunkErr ? '#B897FF' : '#f87171' }}>
            {chunkErr ? 'App updated' : 'Something went wrong'}
          </h2>
          <p style={{ margin: 0, maxWidth: 360, color: 'rgba(255,255,255,0.55)', fontSize: 14, lineHeight: 1.5 }}>
            {chunkErr
              ? alreadyTriedReload
                ? 'Still failing after reload. Hard refresh (Ctrl+Shift+R) or clear site data for helloooo.site.'
                : 'A newer version of Helloooo is available. Reload to continue.'
              : 'An unexpected error occurred. Try reloading the page.'}
          </p>
          <button
            type="button"
            onClick={this.handleReload}
            style={{ marginTop: 8, padding: '10px 20px', borderRadius: 10, border: 'none', background: 'linear-gradient(135deg,#B897FF,#6E2CF2)', color: '#fff', fontWeight: 600, cursor: 'pointer' }}
          >
            Reload
          </button>
          {!chunkErr && (
            <pre style={{ marginTop: 16, maxWidth: '100%', overflow: 'auto', color: '#f87171', fontSize: 11, textAlign: 'left' }}>
              {String(this.state.error)}
            </pre>
          )}
        </div>
      );
    }
    return this.props.children;
  }
}

const path = window.location.pathname || '/';
const isAdminRoute = path.startsWith('/admin') || path === '/matrix-admin';
const legalDoc = path === '/terms' || path === '/terms/' ? 'terms' : path === '/privacy' || path === '/privacy/' ? 'privacy' : null;

// Service worker: versioned cache (bump CACHE in public/sw.js when deploying breaking changes)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
} else if ('serviceWorker' in navigator && import.meta.env.DEV) {
  navigator.serviceWorker.getRegistrations().then((regs) => {
    regs.forEach((reg) => reg.unregister());
  }).catch(() => {});
}

const bootFallback = <BootScreen hint="Loading" />;

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      {legalDoc ? (
        <Suspense fallback={bootFallback}>
          <LegalPage doc={legalDoc} />
        </Suspense>
      ) : isAdminRoute ? (
        <Suspense fallback={bootFallback}>
          <AdminDashboard />
        </Suspense>
      ) : (
        <App />
      )}
    </ErrorBoundary>
  </React.StrictMode>
);

try {
  window.__HELLOOOO_MOUNTED__?.();
} catch {
  /* ignore */
}
