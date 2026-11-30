const PREFS_KEY = 'mm_pro_match_prefs';

// Gender matching was removed. Older saved prefs may still carry
// matchGender / gender — they are read past and dropped on the next save.
const EMPTY = {
  matchCountryOnly: false,
  matchRegionOnly: false,
};

export function loadProMatchPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...EMPTY };
    const data = JSON.parse(raw);
    return {
      matchCountryOnly: !!data.matchCountryOnly,
      matchRegionOnly: !!data.matchRegionOnly,
    };
  } catch {
    return { ...EMPTY };
  }
}

export function saveProMatchPrefs(prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({
      matchCountryOnly: !!prefs.matchCountryOnly,
      matchRegionOnly: !!prefs.matchRegionOnly,
    }));
  } catch { /* ignore */ }
}
