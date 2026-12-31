import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Pin,
  Trash2,
  SlidersHorizontal,
  ArrowLeft,
  FileText,
  CheckSquare,
  Square,
  ListChecks,
} from 'lucide-react';
import {
  deriveLoginKeys,
  generateId,
  importThreadKeyAndFingerprint,
  unwrapThreadKey,
} from '../lib/crypto';
import { apiGetSalt, apiLogin, resolveServerBase } from '../lib/api';
import FeatherLogo from './FeatherLogo';
import DuskBackdrop from './DuskBackdrop';

function formatRelativeDate(ts) {
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * Build the in-memory unlocked session object for either Owner or Contact.
 */
export async function buildUnlockedSession({ loginData, wrapKey, prefs }) {
  if (!loginData || !loginData.token || (loginData.role !== 'owner' && loginData.role !== 'contact')) {
    throw new Error('Unexpected login response from server. Verify Server URL and try again.');
  }
  if (loginData.role === 'owner') {
    const threadKeys = {};
    for (const c of loginData.contacts || []) {
      try {
        const { threadAesKey, safetyFingerprint } = await unwrapThreadKey(
          c.wrappedKeyDev,
          c.wrappedKeyDevIv,
          wrapKey,
          c.username,
          false
        );
        threadKeys[c.username] = { threadAesKey, safetyFingerprint };
      } catch (err) {
        console.warn('[WhisperNotes] Failed to unwrap developer key for contact:', c.username, err?.message);
      }
    }
    return {
      role: 'owner',
      username: loginData.username,
      displayName: loginData.displayName,
      token: loginData.token,
      devWrapKey: wrapKey,
      contacts: loginData.contacts || [],
      stats: loginData.stats || { totalContacts: 0, activeContacts: 0, totalMessages: 0 },
      threadKeys,
      prefs,
    };
  }

  if (!loginData.wrappedKeyContact || !loginData.wrappedKeyContactIv) {
    throw new Error('Contact encrypted thread key is missing from server response.');
  }
  const { threadAesKey, safetyFingerprint } = await unwrapThreadKey(
    loginData.wrappedKeyContact,
    loginData.wrappedKeyContactIv,
    wrapKey,
    loginData.username,
    false
  );
  return {
    role: 'contact',
    username: loginData.username,
    displayName: loginData.displayName,
    ownerDisplayName: loginData.ownerDisplayName || 'Owner',
    token: loginData.token,
    threadAesKey,
    safetyFingerprint,
    prefs,
  };
}

export async function buildFreshOwnerSession({ setupData, wrapKey, prefs }) {
  return {
    role: 'owner',
    username: setupData.username,
    displayName: setupData.displayName,
    token: setupData.token,
    devWrapKey: wrapKey,
    contacts: [],
    stats: setupData.stats || { totalContacts: 0, activeContacts: 0, totalMessages: 0 },
    threadKeys: {},
    prefs,
  };
}

export { importThreadKeyAndFingerprint };

export default function NotesDecoy({
  notes,
  onSaveNotes,
  syncPrefs,
  onOpenPreferences,
  onUnlocked,
}) {
  const [selectedId, setSelectedId] = useState(() => notes[0]?.id || null);
  const [mobileView, setMobileView] = useState('list');
  const [searchQuery, setSearchQuery] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [checklistView, setChecklistView] = useState(true);

  const sortedNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...notes]
      .filter((n) => !q || n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
  }, [notes, searchQuery]);

  const activeNote = useMemo(
    () => notes.find((n) => n.id === selectedId) || sortedNotes[0] || null,
    [notes, selectedId, sortedNotes]
  );

  function createNote() {
    const fresh = {
      id: `note-${generateId()}`,
      title: 'Untitled note',
      body: '',
      pinned: false,
      updatedAt: Date.now(),
    };
    onSaveNotes([fresh, ...notes]);
    setSelectedId(fresh.id);
    setMobileView('editor');
    setSearchQuery('');
  }

  function updateNote(id, patch) {
    onSaveNotes(
      notes.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: Date.now() } : n))
    );
  }

  function deleteNote(id) {
    const remaining = notes.filter((n) => n.id !== id);
    onSaveNotes(remaining);
    setSelectedId(remaining[0]?.id || null);
    setMobileView('list');
  }

  function toggleChecklistLine(lineIndex) {
    if (!activeNote) return;
    const lines = activeNote.body.split('\n');
    const line = lines[lineIndex];
    if (line.startsWith('- [ ] ')) {
      lines[lineIndex] = `- [x] ${line.slice(6)}`;
    } else if (line.startsWith('- [x] ')) {
      lines[lineIndex] = `- [ ] ${line.slice(6)}`;
    }
    updateNote(activeNote.id, { body: lines.join('\n') });
  }

  /**
   * Silent passphrase unlock:
   * Typing the secret passkey in Search notes... and pressing Enter verifies against
   * the connected account on the server. On mismatch or unpaired device, it stays silent.
   */
  async function handleSearchSubmit(e) {
    e.preventDefault();
    const candidate = searchQuery.trim();
    if (!candidate || !syncPrefs?.username || unlocking) {
      return;
    }

    setUnlocking(true);
    try {
      const serverUrl = resolveServerBase(syncPrefs.serverUrl);
      const saltInfo = await apiGetSalt({
        serverUrl,
        username: syncPrefs.username,
      });
      const { wrapKey, authVerifier } = await deriveLoginKeys(candidate, saltInfo.salt);
      const loginData = await apiLogin({
        serverUrl,
        username: syncPrefs.username,
        authVerifier,
      });
      const nextPrefs = {
        ...syncPrefs,
        serverUrl,
        username: loginData.username,
        role: loginData.role,
        salt: loginData.salt,
      };
      const session = await buildUnlockedSession({ loginData, wrapKey, prefs: nextPrefs });
      setSearchQuery('');
      onUnlocked(session, nextPrefs);
    } catch (err) {
      console.warn('[WhisperNotes SearchUnlock]', err?.message || 'Unlock failed');
      // Plausible deniability: behave identically to an ordinary note search
    } finally {
      setUnlocking(false);
    }
  }

  const hasChecklistLines = Boolean(
    activeNote?.body && activeNote.body.split('\n').some((l) => /^- \[[ x]\] /.test(l))
  );
  const wordCount = activeNote?.body
    ? activeNote.body.trim().split(/\s+/).filter(Boolean).length
    : 0;

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Desktop Far-Left Notebook Navigation Rail (strictly decoy-only at rest) */}
      <aside className="hidden h-full w-52 shrink-0 flex-col justify-between border-r border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 lg:flex">
        <div className="space-y-5">
          <div className="flex items-center gap-2.5 px-2 pt-1">
            <FeatherLogo className="h-8 w-8 shrink-0" />
            <span className="text-base font-semibold tracking-tight">WhisperNote</span>
          </div>

          <nav aria-label="Notebook sections" className="space-y-1">
            <div className="flex h-11 items-center gap-2.5 rounded-xl bg-[var(--accent-tint)] px-3 text-sm font-semibold text-[var(--text-primary)]">
              <FileText className="h-4 w-4 text-[var(--accent-glow)]" strokeWidth={1.75} />
              <span>Notes</span>
            </div>

            <button
              type="button"
              onClick={onOpenPreferences}
              aria-label="Notebook preferences"
              className="flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            >
              <SlidersHorizontal className="h-4 w-4" strokeWidth={1.75} />
              <span>Preferences</span>
            </button>
          </nav>
        </div>

        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2.5">
          <div className="text-xs font-semibold text-[var(--text-primary)]">Personal Pad</div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {notes.length} {notes.length === 1 ? 'note' : 'notes'} saved
          </div>
        </div>
      </aside>

      {/* Note List Column */}
      <section
        className={`${
          mobileView === 'editor' ? 'hidden md:flex' : 'flex'
        } relative h-full w-full shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] md:w-[300px] lg:w-[320px]`}
      >
        <header className="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <FeatherLogo className="h-7 w-7 shrink-0 lg:hidden" />
            <h1 className="text-lg font-semibold tracking-tight">Notes</h1>
          </div>
          <button
            type="button"
            onClick={onOpenPreferences}
            aria-label="Open preferences"
            className="flex h-11 w-11 items-center justify-center rounded-xl text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] lg:hidden"
          >
            <SlidersHorizontal className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </header>

        <form onSubmit={handleSearchSubmit} className="p-3 pb-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              strokeWidth={1.75}
            />
            <input
              type="search"
              enterKeyHint="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.keyCode === 13) {
                  e.preventDefault();
                  handleSearchSubmit(e);
                }
              }}
              placeholder="Search notes..."
              aria-label="Search notes"
              autoComplete="off"
              spellCheck={false}
              className="h-11 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] pl-10 pr-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-pine)] focus:outline-none"
            />
            <button type="submit" aria-hidden="true" tabIndex={-1} className="sr-only">
              Search
            </button>
          </div>
        </form>

        <nav aria-label="Saved notes" className="flex-1 space-y-1.5 overflow-y-auto px-3 pb-24 pt-1">
          {sortedNotes.length === 0 ? (
            <div className="px-3 py-10 text-center">
              <p className="text-sm font-medium text-[var(--text-secondary)]">No matching notes</p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Try another search term or create a new note.
              </p>
            </div>
          ) : (
            sortedNotes.map((note) => {
              const isSelected = activeNote?.id === note.id;
              const preview = note.body.replace(/- \[[ x]\] /g, '').replace(/\s+/g, ' ').trim() || 'Empty note';
              return (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(note.id);
                    setMobileView('editor');
                  }}
                  className={`w-full rounded-xl border px-3.5 py-3 text-left transition-colors ${
                    isSelected
                      ? 'border-[var(--accent-pine)]/60 bg-[var(--accent-tint)] text-[var(--text-primary)]'
                      : 'border-transparent bg-[var(--bg-elevated)]/70 text-[var(--text-primary)] hover:border-[var(--border-hairline)] hover:bg-[var(--bg-elevated)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold">
                      {note.title || 'Untitled note'}
                    </span>
                    {note.pinned && (
                      <Pin
                        className="h-3.5 w-3.5 shrink-0 text-[var(--accent-glow)]"
                        strokeWidth={1.75}
                      />
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">{preview}</p>
                  <p className="mt-1.5 text-[11px] font-medium tabular-nums text-[var(--text-muted)]">
                    {formatRelativeDate(note.updatedAt)}
                  </p>
                </button>
              );
            })
          )}
        </nav>

        {/* Floating Circular Violet New Note FAB */}
        <button
          type="button"
          onClick={createNote}
          aria-label="New note"
          className="absolute bottom-5 right-5 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-pine)] text-white transition-colors hover:bg-[var(--accent-pine-hover)]"
        >
          <Plus className="h-5 w-5" strokeWidth={2.25} />
        </button>
      </section>

      {/* Main Editor Pane */}
      <main
        className={`${
          mobileView === 'list' ? 'hidden md:flex' : 'flex'
        } relative h-full flex-1 flex-col bg-[var(--bg-canvas)]`}
      >
        <DuskBackdrop />

        {activeNote ? (
          <div className="relative z-10 flex h-full flex-col">
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/80 px-4 py-3 md:px-6">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMobileView('list')}
                  aria-label="Back to notes"
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] md:hidden"
                >
                  <ArrowLeft className="h-5 w-5" strokeWidth={1.75} />
                </button>
                <span className="text-xs font-medium tabular-nums text-[var(--text-muted)]">
                  Edited {formatRelativeDate(activeNote.updatedAt)} · {wordCount}{' '}
                  {wordCount === 1 ? 'word' : 'words'}
                </span>
              </div>

              <div className="flex items-center gap-1">
                {hasChecklistLines && (
                  <button
                    type="button"
                    onClick={() => setChecklistView((v) => !v)}
                    aria-label={checklistView ? 'Edit raw text' : 'Show checklist view'}
                    title={checklistView ? 'Edit text' : 'Checklist view'}
                    className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
                      checklistView
                        ? 'bg-[var(--accent-tint)] text-[var(--accent-glow)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
                    }`}
                  >
                    <ListChecks className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => updateNote(activeNote.id, { pinned: !activeNote.pinned })}
                  aria-label={activeNote.pinned ? 'Unpin note' : 'Pin note'}
                  className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
                    activeNote.pinned
                      ? 'bg-[var(--accent-tint)] text-[var(--accent-glow)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
                  }`}
                >
                  <Pin className="h-4 w-4" strokeWidth={1.75} />
                </button>

                <div className="ml-3 border-l border-[var(--border-hairline)] pl-3">
                  <button
                    type="button"
                    onClick={() => deleteNote(activeNote.id)}
                    aria-label="Delete note"
                    className="flex h-11 w-11 items-center justify-center rounded-xl text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--state-danger)]"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-6 md:px-10 md:py-8">
              <div className="mx-auto flex h-full max-w-[68ch] flex-col">
                <input
                  type="text"
                  value={activeNote.title}
                  onChange={(e) => updateNote(activeNote.id, { title: e.target.value })}
                  placeholder="Note title"
                  aria-label="Note title"
                  className="w-full bg-transparent text-2xl font-semibold tracking-tight text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                />

                {hasChecklistLines && checklistView ? (
                  <div className="mt-5 space-y-2.5">
                    {activeNote.body.split('\n').map((line, idx) => {
                      const isUnchecked = line.startsWith('- [ ] ');
                      const isChecked = line.startsWith('- [x] ');
                      if (!isUnchecked && !isChecked) {
                        return (
                          <p key={idx} className="text-[15px] leading-relaxed text-[var(--text-primary)]">
                            {line}
                          </p>
                        );
                      }
                      const label = line.slice(6);
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => toggleChecklistLine(idx)}
                          className="flex min-h-[36px] w-full items-center gap-3 rounded-lg px-1 py-1 text-left transition-colors hover:bg-[var(--bg-elevated)]/60"
                        >
                          {isChecked ? (
                            <CheckSquare className="h-5 w-5 shrink-0 text-[var(--accent-pine)]" strokeWidth={2} />
                          ) : (
                            <Square className="h-5 w-5 shrink-0 text-[var(--text-muted)]" strokeWidth={1.75} />
                          )}
                          <span
                            className={`text-[15px] ${
                              isChecked
                                ? 'text-[var(--text-muted)] line-through'
                                : 'text-[var(--text-primary)]'
                            }`}
                          >
                            {label}
                          </span>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setChecklistView(false)}
                      className="mt-4 inline-flex h-9 items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      Edit items
                    </button>
                  </div>
                ) : (
                  <textarea
                    value={activeNote.body}
                    onChange={(e) => updateNote(activeNote.id, { body: e.target.value })}
                    placeholder="Write a quick note, checklist (- [ ] item), or reminder..."
                    aria-label="Note content"
                    className="mt-4 w-full flex-1 resize-none bg-transparent text-[15px] leading-[1.7] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                  />
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="relative z-10 flex flex-1 flex-col items-center justify-center p-6 text-center">
            <p className="text-sm font-medium text-[var(--text-secondary)]">No note selected</p>
            <button
              type="button"
              onClick={createNote}
              className="mt-3 h-11 rounded-full bg-[var(--accent-pine)] px-6 text-sm font-semibold text-white hover:bg-[var(--accent-pine-hover)]"
            >
              Create your first note
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
