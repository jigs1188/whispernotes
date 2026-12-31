const NOTES_STORAGE_KEY = 'wn_personal_notes_v1';
const PREFS_STORAGE_KEY = 'wn_notebook_prefs_v1';

const DEFAULT_NOTES = [
  {
    id: 'note-weekly-groceries',
    title: 'Weekend grocery & market list',
    body: `Fresh produce\n- Baby spinach & cherry tomatoes\n- Lemons, avocados, cilantro\n- Sourdough loaf from bakery\n\nPantry\n- Olive oil, sea salt, oat milk\n- Whole bean coffee (medium roast)`,
    pinned: true,
    updatedAt: Date.now() - 1000 * 60 * 55,
  },
  {
    id: 'note-reading-queue',
    title: 'Reading & weekend film notes',
    body: `Books to pick up:\n1. The Design of Everyday Things\n2. Four Thousand Weeks — Oliver Burkeman\n\nArticles:\n- Minimalist workspace lighting setup\n- Weekend train timetable to coast`,
    pinned: false,
    updatedAt: Date.now() - 1000 * 60 * 60 * 5,
  },
  {
    id: 'note-project-reminders',
    title: 'Sprint tasks & errands',
    body: `- Renew library card before Friday\n- Drop dry cleaning after 5:30 PM\n- Clean up desk cables and backup photos\n- Call dentist to confirm next Tuesday slot`,
    pinned: false,
    updatedAt: Date.now() - 1000 * 60 * 60 * 26,
  },
];

export function loadDecoyNotes() {
  try {
    const raw = localStorage.getItem(NOTES_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(DEFAULT_NOTES));
      return DEFAULT_NOTES;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_NOTES;
  } catch {
    return DEFAULT_NOTES;
  }
}

export function saveDecoyNotes(notes) {
  try {
    localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

/**
 * Neutral non-sensitive pairing config (never stores passphrase, keys, or messages).
 */
export function loadSyncPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.username !== 'string' || !parsed.username.trim()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveSyncPrefs(prefs) {
  try {
    if (!prefs) {
      localStorage.removeItem(PREFS_STORAGE_KEY);
    } else {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    }
  } catch {
    // Ignore
  }
}
