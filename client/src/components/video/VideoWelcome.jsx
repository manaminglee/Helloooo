/**
 * VideoWelcome — the "Start Matching" screen shown before a 1:1 video search.
 *
 * Everything here is wired to real state owned by VideoChat: the preview is
 * the actual local stream, the mic/camera chips reflect the real tracks, the
 * region filter writes the same proMatchPrefs the find-partner payload reads,
 * and "Smart Match" decides whether the chosen interests are sent. There is no
 * nickname field on purpose — video stays anonymous — and no gender filter.
 */
import { useEffect, useState } from 'react';
import { HellooooBrand } from '../HellooooBrand';
import { MmIcon } from '../icons/MmIcon';
import { countryToFlag } from '../../utils/countryFlag';
import { InfoSheet } from './VideoInfoSheets';
import { PremiumSheet } from './PremiumSheet';

const REGION_OPTIONS = [
  { id: 'any', label: 'Anywhere', icon: 'globe' },
  { id: 'country', label: 'My country' },
  { id: 'region', label: 'My region' },
];

const MATCH_OPTIONS = [
  { id: 'smart', label: 'Smart Match', hint: 'Prefers people who share your interests' },
  { id: 'anyone', label: 'Anyone', hint: 'Fastest — no interest matching' },
];

export function VideoWelcome({
  bindVideo,
  hasPreview,
  mirror,
  muted,
  cameraOff,
  audioOnly,
  cameraError,
  connected,
  country,
  regionMode,
  onRegionChange,
  matchMode,
  onMatchModeChange,
  interestTags = [],
  selectedInterests = [],
  onToggleInterest,
  onToggleMute,
  onToggleCamera,
  onOpenDevices,
  onRetryCamera,
  onStart,
  onBack,
  onOpenSettings,
  isPro = false,
  suspended = false,
}) {
  const [sheet, setSheet] = useState(null);
  const [premiumOpen, setPremiumOpen] = useState(false);
  const flag = country ? countryToFlag(country) : '';
  const canStart = connected && !suspended;
  const camLive = hasPreview && !cameraOff && !audioOnly;

  useEffect(() => {
    if (!sheet && !premiumOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setSheet(null);
        setPremiumOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [sheet, premiumOpen]);

  return (
    <div className="hl-welcome">
      <header className="hl-welcome__top">
        <button type="button" className="hl-icon-btn hl-welcome__back" onClick={onBack} aria-label="Back to home">
          <MmIcon name="back" size={18} />
        </button>
        <HellooooBrand size="md" className="hl-welcome__brand" />
        <div className="hl-welcome__top-actions">
          <button type="button" className="hl-btn hl-btn--yellow hl-welcome__premium" onClick={() => setPremiumOpen(true)}>
            <MmIcon name="crown" size={16} />
            <span>{isPro ? 'Pro active' : 'Premium'}</span>
          </button>
          <button type="button" className="hl-icon-btn" onClick={onOpenSettings} aria-label="Settings">
            <MmIcon name="settings" size={18} />
          </button>
        </div>
      </header>

      <main className="hl-welcome__main">
        <section className="hl-welcome__preview" aria-label="Your camera preview">
          <div className={`hl-welcome__video${camLive ? '' : ' is-off'}`}>
            <video
              ref={bindVideo}
              autoPlay
              muted
              playsInline
              className={mirror ? '-scale-x-100' : ''}
              aria-hidden={!camLive}
            />
            {!camLive && (
              <div className="hl-welcome__video-off">
                <span className="hl-welcome__video-off-icon"><MmIcon name={cameraError ? 'cameraOff' : 'camera'} size={28} /></span>
                <p>{cameraError ? 'Camera or mic is blocked' : audioOnly ? 'No camera found — you can still match with audio' : !hasPreview ? 'Camera is off' : 'Camera paused'}</p>
                {(cameraError || !hasPreview) && (
                  <button type="button" className="hl-btn hl-btn--ghost" onClick={onRetryCamera}>
                    {cameraError ? 'Try again' : 'Turn on preview'}
                  </button>
                )}
              </div>
            )}
            <div className="hl-welcome__chips" aria-live="polite">
              <span className={`hl-pill${camLive ? ' hl-pill--ok' : ' hl-pill--warn'}`}>
                <MmIcon name={camLive ? 'camera' : 'cameraOff'} size={14} /><span>{camLive ? 'Camera on' : 'Camera off'}</span>
              </span>
              <span className={`hl-pill${!muted && hasPreview ? ' hl-pill--ok' : ' hl-pill--warn'}`}>
                <MmIcon name={muted || !hasPreview ? 'micOff' : 'mic'} size={14} /><span>{muted || !hasPreview ? 'Mic off' : 'Mic on'}</span>
              </span>
            </div>
            <span className="hl-welcome__you">You</span>
          </div>
          <div className="hl-welcome__devices">
            <button type="button" className={`hl-icon-btn ${muted ? 'is-off' : 'is-on'}`} onClick={onToggleMute} aria-pressed={!muted} aria-label={muted ? 'Turn microphone on' : 'Turn microphone off'} disabled={!hasPreview}>
              <MmIcon name={muted ? 'micOff' : 'mic'} size={20} />
            </button>
            <button type="button" className={`hl-icon-btn ${cameraOff ? 'is-off' : 'is-on'}`} onClick={onToggleCamera} aria-pressed={!cameraOff} aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'} disabled={!hasPreview || audioOnly}>
              <MmIcon name={cameraOff ? 'cameraOff' : 'camera'} size={20} />
            </button>
            <button type="button" className="hl-btn hl-btn--ghost" onClick={onOpenDevices} disabled={!hasPreview}>
              <MmIcon name="settings" size={16} /> Devices
            </button>
          </div>
          <ul className="hl-welcome__safety" aria-label="Safety">
            <li><MmIcon name="shield" size={15} /> 18+ only · moderated</li>
            <li><MmIcon name="user" size={15} /> Anonymous — no name needed</li>
            <li><MmIcon name="flag" size={15} /> Report or block anytime</li>
          </ul>
        </section>

        <section className="hl-welcome__panel" aria-labelledby="hl-welcome-title">
          <p className="hl-welcome__eyebrow">1:1 video chat</p>
          <h1 id="hl-welcome-title" className="hl-welcome__title">
            Meet someone new, <span>face to face.</span>
          </h1>
          <p className="hl-welcome__lede">Meet beyond the scroll. One click and you are talking — skip anytime.</p>

          <div className="hl-welcome__field">
            <span className="hl-welcome__label" id="hl-region-label">Who to meet</span>
            <div className="hl-seg" role="radiogroup" aria-labelledby="hl-region-label">
              {REGION_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={regionMode === opt.id}
                  className={`hl-seg__btn${regionMode === opt.id ? ' is-active' : ''}`}
                  onClick={() => onRegionChange(opt.id)}
                  disabled={opt.id !== 'any' && !country}
                >
                  {opt.id === 'any' ? <MmIcon name="globe" size={15} /> : opt.id === 'country' && flag ? <span aria-hidden>{flag}</span> : <MmIcon name="pin" size={15} />}
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="hl-welcome__field">
            <span className="hl-welcome__label" id="hl-match-label">Matching</span>
            <div className="hl-seg" role="radiogroup" aria-labelledby="hl-match-label">
              {MATCH_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={matchMode === opt.id}
                  className={`hl-seg__btn${matchMode === opt.id ? ' is-active' : ''}`}
                  onClick={() => onMatchModeChange(opt.id)}
                  title={opt.hint}
                >
                  {opt.id === 'smart' ? <MmIcon name="sparkle" size={15} /> : <MmIcon name="users" size={15} />}
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="hl-welcome__hint">{MATCH_OPTIONS.find((o) => o.id === matchMode)?.hint}</p>
          </div>

          {matchMode === 'smart' && (
            <div className="hl-welcome__field">
              <span className="hl-welcome__label" id="hl-interest-label">Interests <em>(optional)</em></span>
              <div className="hl-welcome__tags" role="group" aria-labelledby="hl-interest-label">
                {interestTags.map((tag) => {
                  const on = selectedInterests.includes(tag);
                  return (
                    <button key={tag} type="button" className={`hl-tag${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => onToggleInterest(tag)}>
                      #{tag}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="hl-welcome__cta">
            <button type="button" className="hl-btn hl-btn--primary hl-welcome__start" onClick={onStart} disabled={!canStart}>
              <MmIcon name="sparkle" size={20} />
              {connected ? 'Start Matching' : 'Connecting…'}
            </button>
            <p className="hl-welcome__keys">
              Press <kbd className="hl-kbd">Enter</kbd> or <kbd className="hl-kbd">Esc</kbd> to start. In a chat: <kbd className="hl-kbd">Esc</kbd> stops, <kbd className="hl-kbd">Esc</kbd><kbd className="hl-kbd">Esc</kbd> skips.
            </p>
          </div>
        </section>
      </main>

      <footer className="hl-welcome__foot">
        <nav aria-label="Help and policies">
          <button type="button" onClick={() => setSheet('safety')}>Safety</button>
          <button type="button" onClick={() => setSheet('privacy')}>Privacy</button>
          <button type="button" onClick={() => setSheet('terms')}>Terms</button>
          <button type="button" onClick={() => setSheet('help')}>Help</button>
        </nav>
      </footer>

      {sheet && <InfoSheet kind={sheet} onClose={() => setSheet(null)} />}
      {premiumOpen && <PremiumSheet isPro={isPro} onClose={() => setPremiumOpen(false)} />}
    </div>
  );
}

export default VideoWelcome;
