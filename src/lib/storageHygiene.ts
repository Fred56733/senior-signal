// Browser storage hygiene (owner's report, 2026-12-06).
// Before the move to Supabase, the prototype kept ALL its data in localStorage
// under "ss_<name>" keys (ss_patients, ss_notes, ss_checkins, ss_passwords, …).
// The current app never reads them, but they stay in any browser that ran the
// old version, readable by anyone at that computer. So:
//   • on every start: remove every "ss_" key the current app does not use;
//   • on sign-out: also remove the current app's own keys, except UI preferences.

/** The only "ss_" keys the current app writes. */
const CURRENT = ['ss_last_activity', 'ss_error_log', 'ss_help_contact']
const isPreference = (k: string) => k.startsWith('ss_notif_')   // notification toggles; no personal data

function ssKeys(): string[] {
  try {
    return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
      .filter((k): k is string => !!k && k.startsWith('ss_'))
  } catch {
    return []   // storage blocked
  }
}

/** Remove data left by the old localStorage version of the app. */
export function clearLegacyStorage(): void {
  for (const k of ssKeys()) if (!CURRENT.includes(k) && !isPreference(k)) localStorage.removeItem(k)
}

/** On sign-out: nothing personal stays behind for the next person at this computer. */
export function clearStorageOnSignOut(): void {
  for (const k of ssKeys()) if (!isPreference(k)) localStorage.removeItem(k)
}
