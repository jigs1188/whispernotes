import React, { useState } from 'react';
import {
  UserPlus,
  KeyRound,
  Ban,
  CheckCircle2,
  Trash2,
  Copy,
  Check,
  Download,
  Eraser,
  ArrowLeft,
  Code2,
  Users,
  Server,
} from 'lucide-react';
import {
  decryptThreadMessage,
  deriveLoginKeys,
  generateRawThreadKey,
  generateSaltBase64,
  importThreadKeyAndFingerprint,
  unwrapThreadKey,
  wrapThreadKey,
} from '../lib/crypto';
import {
  apiAdminClearMessages,
  apiAdminCreateContact,
  apiAdminDeleteContact,
  apiAdminResetPassword,
  apiAdminUpdateContact,
  apiFetchThreadMessages,
  resolveServerBase,
} from '../lib/api';

function formatTime(ts) {
  if (!ts) return 'Never';
  return new Date(ts).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function DeveloperConsole({
  session,
  contacts,
  stats,
  apkInfo,
  threadKeys,
  onContactsUpdated,
  onThreadKeyAdded,
  onOpenChat,
  onBack,
}) {
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPasskey, setNewPasskey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [latestInvite, setLatestInvite] = useState(null);
  const [copiedKey, setCopiedKey] = useState('');

  const [resetTarget, setResetTarget] = useState(null);
  const [resetPasskey, setResetPasskey] = useState('');

  const originUrl = resolveServerBase(session.prefs?.serverUrl) || window.location.origin;

  async function handleCreateContact(e) {
    e.preventDefault();
    setError('');
    setStatusMsg('');
    const cleanUser = newUsername
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '');
    if (cleanUser.length < 2) {
      return setError('Username must be at least 2 characters (a-z, 0-9, ., _, -).');
    }
    if (!newDisplayName.trim()) return setError('Display name is required.');
    if (newPasskey.trim().length < 4) return setError('Passkey must be at least 4 characters.');

    setBusy(true);
    try {
      const salt = generateSaltBase64();
      const { wrapKey: contactWrapKey, authVerifier } = await deriveLoginKeys(newPasskey, salt);
      const rawThreadKey = generateRawThreadKey();

      const { wrappedB64: wrappedKeyContact, ivB64: wrappedKeyContactIv } =
        await wrapThreadKey(rawThreadKey, contactWrapKey);
      const { wrappedB64: wrappedKeyDev, ivB64: wrappedKeyDevIv } = await wrapThreadKey(
        rawThreadKey,
        session.devWrapKey
      );

      const { threadAesKey, safetyFingerprint } = await importThreadKeyAndFingerprint(
        rawThreadKey,
        cleanUser
      );
      rawThreadKey.fill(0);

      const res = await apiAdminCreateContact({
        serverUrl: session.prefs?.serverUrl,
        token: session.token,
        payload: {
          username: cleanUser,
          displayName: newDisplayName.trim(),
          salt,
          authVerifier,
          wrappedKeyContact,
          wrappedKeyContactIv,
          wrappedKeyDev,
          wrappedKeyDevIv,
        },
      });

      onThreadKeyAdded(cleanUser, { threadAesKey, safetyFingerprint });
      onContactsUpdated((prev) => [res.contact, ...prev], res.stats);

      setLatestInvite({
        username: cleanUser,
        displayName: newDisplayName.trim(),
        passkey: newPasskey.trim(),
        webUrl: originUrl,
        apkUrl: apkInfo?.apkAvailable ? `${originUrl}/api/app/download` : null,
      });
      setNewUsername('');
      setNewDisplayName('');
      setNewPasskey('');
      setStatusMsg(`Provisioned @${cleanUser}.`);
    } catch (err) {
      setError(err.message || 'Could not create contact.');
    } finally {
      setBusy(false);
    }
  }

  async function handleResetPassword(e) {
    e.preventDefault();
    if (!resetTarget || resetPasskey.trim().length < 4) {
      return setError('New passkey must be at least 4 characters.');
    }
    setError('');
    setStatusMsg('');
    setBusy(true);
    try {
      const contact = contacts.find((c) => c.username === resetTarget);
      if (!contact) throw new Error('Contact not found');

      const { rawBytes } = await unwrapThreadKey(
        contact.wrappedKeyDev,
        contact.wrappedKeyDevIv,
        session.devWrapKey,
        contact.username,
        true
      );

      const newSalt = generateSaltBase64();
      const { wrapKey: newContactWrapKey, authVerifier } = await deriveLoginKeys(
        resetPasskey,
        newSalt
      );
      const { wrappedB64: wrappedKeyContact, ivB64: wrappedKeyContactIv } =
        await wrapThreadKey(rawBytes, newContactWrapKey);
      rawBytes.fill(0);

      const res = await apiAdminResetPassword({
        serverUrl: session.prefs?.serverUrl,
        token: session.token,
        username: contact.username,
        payload: {
          salt: newSalt,
          authVerifier,
          wrappedKeyContact,
          wrappedKeyContactIv,
        },
      });

      onContactsUpdated(res.contacts);
      setStatusMsg(
        `Passkey reset for @${contact.username}. Old sessions revoked; chat history preserved.`
      );
      setResetTarget(null);
      setResetPasskey('');
    } catch (err) {
      setError(err.message || 'Failed to reset passkey.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleStatus(contact) {
    setError('');
    setStatusMsg('');
    const nextStatus = contact.status === 'active' ? 'suspended' : 'active';
    try {
      const res = await apiAdminUpdateContact({
        serverUrl: session.prefs?.serverUrl,
        token: session.token,
        username: contact.username,
        patch: { status: nextStatus },
      });
      onContactsUpdated(res.contacts, res.stats);
      setStatusMsg(
        nextStatus === 'suspended'
          ? `@${contact.username} suspended and disconnected.`
          : `@${contact.username} reactivated.`
      );
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleClearHistory(username) {
    setError('');
    try {
      const res = await apiAdminClearMessages({
        serverUrl: session.prefs?.serverUrl,
        token: session.token,
        username,
      });
      onContactsUpdated(res.contacts, res.stats);
      setStatusMsg(`Cleared message history for @${username}.`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteContact(username) {
    setError('');
    try {
      const res = await apiAdminDeleteContact({
        serverUrl: session.prefs?.serverUrl,
        token: session.token,
        username,
      });
      onContactsUpdated(res.contacts, res.stats);
      setStatusMsg(`Removed @${username} and all thread data.`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleExportThread(contact) {
    setError('');
    try {
      const keyEntry = threadKeys[contact.username];
      if (!keyEntry?.threadAesKey) {
        throw new Error('Thread key unavailable.');
      }
      const data = await apiFetchThreadMessages({
        serverUrl: session.prefs?.serverUrl,
        contactUsername: contact.username,
        token: session.token,
      });
      const decrypted = await Promise.all(
        (data.messages || []).map(async (row) => {
          try {
            const p = await decryptThreadMessage({
              threadAesKey: keyEntry.threadAesKey,
              contactUsername: contact.username,
              senderRole: row.senderRole,
              msgId: row.id,
              ciphertext: row.ciphertext,
              iv: row.iv,
            });
            return {
              id: row.id,
              sender: row.senderRole,
              time: new Date(row.createdAt).toISOString(),
              type: row.msgType,
              text: p.text,
              hasAttachment: Boolean(p.attachment),
            };
          } catch {
            return { id: row.id, sender: row.senderRole, error: 'decrypt_failed' };
          }
        })
      );
      const blob = new Blob(
        [
          JSON.stringify(
            {
              contact: contact.username,
              exportedAt: new Date().toISOString(),
              messages: decrypted,
            },
            null,
            2
          ),
        ],
        { type: 'application/json' }
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `notes-${contact.username}-backup.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Export failed.');
    }
  }

  function copyText(key, text) {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1800);
    });
  }

  const computedTotalMessages = contacts.reduce(
    (sum, c) => sum + Number(c.messageCount || 0),
    0
  );
  const displayTotalMessages = Math.max(Number(stats?.totalMessages || 0), computedTotalMessages);

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3.5 md:px-6">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to hub"
              className="flex h-11 w-11 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] md:hidden"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent-tint)] text-[var(--accent-glow)]">
            <Code2 className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <div>
            <h2 className="text-base font-semibold tracking-tight">Developer</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Owner ID: <span className="font-mono text-[var(--accent-glow)]">@{session.username}</span> · Single-receiver hub
            </p>
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-4xl space-y-5 p-4 md:p-6">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-[var(--state-danger)] bg-[var(--bg-surface)] px-4 py-3 text-xs font-medium text-[var(--state-danger)]"
          >
            {error}
          </div>
        )}
        {statusMsg && (
          <div className="rounded-xl border border-[var(--accent-pine)] bg-[var(--accent-tint)] px-4 py-3 text-xs font-medium text-[var(--text-primary)]">
            {statusMsg}
          </div>
        )}

        {/* Overview Metrics */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
            <div className="text-xs text-[var(--text-secondary)]">Contacts</div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
              {stats?.totalContacts ?? contacts.length}
            </div>
          </div>
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
            <div className="text-xs text-[var(--text-secondary)]">Active</div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[var(--state-success)]">
              {stats?.activeContacts ?? contacts.filter((c) => c.status === 'active').length}
            </div>
          </div>
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
            <div className="text-xs text-[var(--text-secondary)]">Encrypted Msgs</div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
              {displayTotalMessages}
            </div>
          </div>
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
            <div className="text-xs text-[var(--text-secondary)]">Mobile App</div>
            <div className="mt-1.5 text-xs font-semibold text-[var(--accent-glow)]">
              {apkInfo?.apkAvailable ? 'APK Hosted' : 'PWA Ready'}
            </div>
          </div>
        </section>

        {/* Add New Contact */}
        <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent-tint)] text-[var(--accent-glow)]">
              <UserPlus className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold">Add New Contact</h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Create a unique username & passkey so she can message only you.
              </p>
            </div>
          </div>

          <form onSubmit={handleCreateContact} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--text-secondary)]">Username</span>
                <input
                  type="text"
                  required
                  placeholder="e.g. neha"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  className="h-11 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 font-mono text-sm focus:border-[var(--accent-pine)] focus:outline-none"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--text-secondary)]">Display name</span>
                <input
                  type="text"
                  required
                  placeholder="e.g. Neha"
                  value={newDisplayName}
                  onChange={(e) => setNewDisplayName(e.target.value)}
                  className="h-11 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm focus:border-[var(--accent-pine)] focus:outline-none"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--text-secondary)]">Passkey</span>
                <input
                  type="text"
                  required
                  placeholder="Secret unlock word"
                  value={newPasskey}
                  onChange={(e) => setNewPasskey(e.target.value)}
                  className="h-11 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm focus:border-[var(--accent-pine)] focus:outline-none"
                />
              </label>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="h-11 rounded-full bg-[var(--accent-pine)] px-6 text-sm font-semibold text-white transition-colors hover:bg-[var(--accent-pine-hover)] disabled:opacity-60"
              >
                {busy ? 'Creating...' : 'Create Contact'}
              </button>
            </div>
          </form>

          {latestInvite && (
            <div className="rounded-xl border border-[var(--accent-pine)]/60 bg-[var(--accent-tint)] p-3.5 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--text-primary)]">
                  Ready to share with {latestInvite.displayName}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      'invite',
                      `Open: ${latestInvite.webUrl}${
                        latestInvite.apkUrl ? `\nAndroid App: ${latestInvite.apkUrl}` : ''
                      }\nUsername: ${latestInvite.username}\nPasskey: ${latestInvite.passkey}`
                    )
                  }
                  className="inline-flex items-center gap-1 font-semibold text-[var(--accent-glow)] hover:underline"
                >
                  {copiedKey === 'invite' ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedKey === 'invite' ? 'Copied details' : 'Copy invite details'}</span>
                </button>
              </div>
              <div className="font-mono text-[11px] text-[var(--text-secondary)]">
                Username: <strong className="text-[var(--text-primary)]">{latestInvite.username}</strong> · Passkey:{' '}
                <strong className="text-[var(--text-primary)]">{latestInvite.passkey}</strong>
              </div>
            </div>
          )}
        </section>

        {/* Manage Contacts & Data */}
        <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent-tint)] text-[var(--accent-glow)]">
              <Users className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold">Manage Contacts</h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Reset passkeys, export decrypted backups, suspend or delete.
              </p>
            </div>
          </div>

          {contacts.length === 0 ? (
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-6 text-center text-xs text-[var(--text-secondary)]">
              No contacts provisioned yet. Assign a username above so she can connect.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
              {contacts.map((c) => (
                <div key={c.username} className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenChat(c.username)}
                          className="text-sm font-semibold hover:text-[var(--accent-glow)] hover:underline"
                        >
                          {c.displayName}
                        </button>
                        <span className="font-mono text-xs text-[var(--text-secondary)]">
                          @{c.username}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                            c.status === 'active'
                              ? 'bg-[var(--accent-tint)] text-[var(--accent-glow)]'
                              : 'bg-[var(--bg-surface)] text-[var(--state-danger)]'
                          }`}
                        >
                          {c.status}
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
                        {c.messageCount} msgs · Last seen: {formatTime(c.lastSeenAt)} · Key:{' '}
                        {threadKeys[c.username]?.safetyFingerprint || 'Locked'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setResetTarget(resetTarget === c.username ? null : c.username);
                          setResetPasskey('');
                        }}
                        className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs font-medium hover:border-[var(--accent-pine)]"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        <span>Reset Password</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleExportThread(c)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs font-medium hover:border-[var(--accent-pine)]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Export</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleStatus(c)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs font-medium hover:border-[var(--accent-pine)]"
                      >
                        {c.status === 'active' ? (
                          <>
                            <Ban className="h-3.5 w-3.5 text-[var(--state-warning)]" />
                            <span>Suspend</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5 text-[var(--state-success)]" />
                            <span>Activate</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleClearHistory(c.username)}
                        title="Clear thread messages"
                        aria-label={`Clear messages for ${c.username}`}
                        className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--state-danger)]"
                      >
                        <Eraser className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteContact(c.username)}
                        title="Delete account and all messages"
                        aria-label={`Delete ${c.username}`}
                        className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--state-danger)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {resetTarget === c.username && (
                    <form
                      onSubmit={handleResetPassword}
                      className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3"
                    >
                      <input
                        type="text"
                        required
                        placeholder={`New passkey for @${c.username}`}
                        value={resetPasskey}
                        onChange={(e) => setResetPasskey(e.target.value)}
                        className="h-10 min-w-[200px] flex-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-xs focus:border-[var(--accent-pine)] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="h-10 rounded-full bg-[var(--accent-pine)] px-4 text-xs font-semibold text-white hover:bg-[var(--accent-pine-hover)]"
                      >
                        Save New Passkey
                      </button>
                      <button
                        type="button"
                        onClick={() => setResetTarget(null)}
                        className="h-10 rounded-full px-3 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
                      >
                        Cancel
                      </button>
                    </form>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Server & Distribution Info */}
        <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent-tint)] text-[var(--accent-glow)]">
              <Server className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold">Server Info & App Sharing</h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Only provisioned usernames can sign in. Strangers only see Notes.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <code className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 py-2 font-mono text-xs">
              {originUrl}
            </code>
            <button
              type="button"
              onClick={() => copyText('web', originUrl)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 text-xs font-medium hover:border-[var(--accent-pine)]"
            >
              {copiedKey === 'web' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey === 'web' ? 'Copied URL' : 'Copy Web URL'}</span>
            </button>
            {apkInfo?.apkAvailable && (
              <a
                href={`${originUrl}/api/app/download`}
                download="Notes.apk"
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--accent-pine)] px-4 text-xs font-semibold text-white hover:bg-[var(--accent-pine-hover)]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download Notes.apk</span>
              </a>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
