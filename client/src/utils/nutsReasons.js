/**
 * Human labels for ledger reasons written by the server (economy.js,
 * audioIdentity.js, payments.js, dmChat.js, liveStreams.js, raceGame.js …).
 * Prefix rules first, exact names second, then a readable fallback.
 */
const EXACT = {
  daily_claim: { label: 'Daily bonus', icon: '🔥' },
  registration_bonus: { label: 'Welcome bonus', icon: '🎁' },
  activity_reward_3m: { label: 'Verified — welcome bonus', icon: '🎁' },
  hourly_active_reward: { label: 'Hourly activity reward', icon: '⏱️' },
  referral_bonus: { label: 'Referral bonus', icon: '🤝' },
  creator_provision_bonus: { label: 'Creator bonus', icon: '★' },
  creator_tip: { label: 'Tip sent', icon: '💸' },
  audio_gift_receive_bonus: { label: 'Gift bonus', icon: '✨' },
  audio_host_bonus: { label: 'Host bonus', icon: '🎙️' },
  audio_room_entry: { label: 'Voice room entry', icon: '🎙️' },
  audio_room_entry_host: { label: 'Room entry share', icon: '🎙️' },
  audio_room_entry_refund: { label: 'Room entry refunded', icon: '↩️' },
  group_video_entry: { label: 'Group video entry', icon: '🎥' },
  group_video_entry_host: { label: 'Group entry share', icon: '🎥' },
  group_video_entry_refund: { label: 'Group entry refunded', icon: '↩️' },
  group_video_configure: { label: 'Room options', icon: '🎥' },
  video_session_unlimited: { label: 'Video session', icon: '🎥' },
  extend: { label: 'Extended session', icon: '⏳' },
  race_entry: { label: 'Coin race entry', icon: '🏁' },
  race_refund: { label: 'Coin race refunded', icon: '↩️' },
  race_leave_refund: { label: 'Coin race refunded', icon: '↩️' },
  race_disconnect_refund: { label: 'Coin race refunded', icon: '↩️' },
  race_solo_heist: { label: 'Coin race win', icon: '🏁' },
  realm_specialize: { label: 'Realm upgrade', icon: '🔮' },
  wallet_migration_in: { label: 'Guest Nuts moved in', icon: '⇢' },
  wallet_migration_out: { label: 'Moved to voice wallet', icon: '⇢' },
  wallet_migration_rollback: { label: 'Move undone', icon: '↩️' },
  agency_adjust: { label: 'Agency adjustment', icon: '🏢' },
  agency_nuts_sale: { label: 'Agency sale', icon: '🏢' },
  admin_set_balance: { label: 'Balance adjusted', icon: '🛠️' },
};

const SPEND = {
  screenshare: 'Screen share',
  'room-boost': 'Room boost',
  '3d-emoji': '3D emoji',
  'media-share': 'Media share',
  'Premium Video Filter (60s)': 'Premium filter (60s)',
};

const PREFIX = [
  ['coin_pack_', () => ({ label: 'Nuts purchase', icon: '🛒' })],
  ['gift_all_refund_', () => ({ label: 'Gift refunded', icon: '↩️' })],
  ['gift_refund_', () => ({ label: 'Gift refunded', icon: '↩️' })],
  ['gift_all_', () => ({ label: 'Gift to everyone', icon: '🎁' })],
  ['gift_sent_', () => ({ label: 'Gift sent', icon: '🎁' })],
  ['gift_received_', () => ({ label: 'Gift received', icon: '💝' })],
  ['group_gift_', () => ({ label: 'Group gift', icon: '🎁' })],
  ['dm_gift_received:', () => ({ label: 'DM gift received', icon: '💌' })],
  ['dm_gift:', () => ({ label: 'DM gift sent', icon: '💌' })],
  ['live_gift:', () => ({ label: 'Live gift', icon: '📺' })],
  ['media_', () => ({ label: 'Media share', icon: '🖼️' })],
  ['spend_', (rest) => ({ label: SPEND[rest] || humanize(rest), icon: '🪙' })],
];

function humanize(s) {
  const t = String(s || '').replace(/[_:-]+/g, ' ').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : 'Adjustment';
}

export function describeReason(reason) {
  const r = String(reason || '');
  if (EXACT[r]) return EXACT[r];
  for (const [p, fn] of PREFIX) {
    if (r.startsWith(p)) return fn(r.slice(p.length));
  }
  return { label: humanize(r), icon: '🪙' };
}
