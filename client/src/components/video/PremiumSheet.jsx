/**
 * Premium — a thin shell around the existing Pro flow (ProFeaturesMenu,
 * /api/pro/activate and startPayment('pro')). No new checkout, no prices
 * invented here; video coin pricing stays governed by VIDEO_PAYMENTS_ENABLED.
 */
import { useEffect, useRef } from 'react';
import { MmIcon } from '../icons/MmIcon';
import { ProFeaturesMenu } from '../ProFeaturesMenu';

export function PremiumSheet({ isPro = false, onClose, onActivated }) {
  const closeRef = useRef(null);
  useEffect(() => { closeRef.current?.focus(); }, []);
  return (
    <div className="hl-sheet" role="dialog" aria-modal="true" aria-labelledby="hl-premium-title" onClick={onClose}>
      <div className="hl-sheet__card hl-card hl-sheet__card--premium" onClick={(e) => e.stopPropagation()}>
        <div className="hl-sheet__head">
          <span className="hl-sheet__icon hl-sheet__icon--yellow"><MmIcon name="crown" size={20} /></span>
          <h2 id="hl-premium-title">Helloooo Pro</h2>
          <button ref={closeRef} type="button" className="hl-icon-btn" onClick={onClose} aria-label="Close">
            <MmIcon name="close" size={18} />
          </button>
        </div>
        <ProFeaturesMenu inline isProUser={isPro} onActivated={onActivated} />
      </div>
    </div>
  );
}

export default PremiumSheet;
