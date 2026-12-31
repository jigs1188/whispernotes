const NOTES_STORAGE_KEY = 'wn_personal_notes_v1';
const PREFS_STORAGE_KEY = 'wn_notebook_prefs_v1';

const DEFAULT_NOTES = [
  {
    id: 'note-weekly-groceries',
    title: 'Grocery List',
    body: `- [ ] Milk\n- [ ] Fruits (Banana, Apple)\n- [ ] Paneer\n- [ ] Oats\n- [ ] Dry Fruits\n- [x] Coffee`,
    pinned: true,
    updatedAt: Date.now() - 1000 * 60 * 35,
  },
  {
    id: 'note-work-tasks',
    title: 'Work Tasks',
    body: `- [ ] Finish sprint API docs\n- [ ] Review PR feedback before 4 PM\n- [x] Backup local project files`,
    pinned: false,
    updatedAt: Date.now() - 1000 * 60 * 95,
  },
  {
    id: 'note-reading-queue',
    title: 'Books to Read',
    body: `1. The Design of Everyday Things\n2. Four Thousand Weeks — Oliver Burkeman\n3. Atomic Habits`,
    pinned: false,
    updatedAt: Date.now() - 1000 * 60 * 60 * 24,
  },
  {
    id: 'note-gym-diet',
    title: 'Gym & Diet',
    body: `Morning: Oats + black coffee\nWorkout: Push day (45 min)\nEvening: High-protein meal + 3L water`,
    pinned: false,
    updatedAt: Date.now() - 1000 * 60 * 60 * 48,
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
 * Neutral non-sensitive pairing config (never stores passkeys or messages).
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
