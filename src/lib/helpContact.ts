// Offline cache for the patient's help screen (I-02): the assigned caretaker's
// first name and phone, so "Call <caretaker>" works with no network. 911 is a
// constant and needs no cache. Nothing else about the patient is stored.
const KEY = 'ss_help_contact'

export interface HelpContact { full_name: string; phone?: string; email?: string }

export function saveHelpContact(c: { name: string; phone?: string }) {
  try { localStorage.setItem(KEY, JSON.stringify({ full_name: c.name, phone: c.phone })) } catch { /* storage full or blocked */ }
}

export function readHelpContact(): HelpContact | undefined {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as HelpContact) : undefined
  } catch {
    return undefined
  }
}

export function clearHelpContact() {
  localStorage.removeItem(KEY)
}
