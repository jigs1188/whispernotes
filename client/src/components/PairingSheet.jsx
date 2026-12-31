import React, { useEffect, useState } from 'react';
import { X, Eye, EyeOff, Download, Smartphone, Unlink } from 'lucide-react';
import { deriveLoginKeys, generateSaltBase64 } from '../lib/crypto';
import {
  apiGetSalt,
  apiGetSystemStatus,
  apiLogin,
  apiOwnerSetup,
  getBakedServerUrl,
  isCapacitorNative,
  resolveServerBase,
} from '../lib/api';
import { buildFreshOwnerSession, buildUnlockedSession } from './NotesDecoy';

export default function PairingSheet({
  isOpen,
  onClose,
  syncPrefs,
  onSavePrefs,
  onUnlocked,
  theme,
  onToggleTheme,
  installPromptEvent,
  onTriggerPwaInstall,
}) {
  const [mode, setMode] = useState('connect'); // 'connect' | 'owner_setup'
  const [username, setUsername] = useState(syncPrefs?.username || '');
  const [passkey, setPasskey] = useState('');
  const [showPasskey, setShowPasskey] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [setupKey, setSetupKey] = useState('');
  const [serverUrl, setServerUrl] = useState(
    () => syncPrefs?.serverUrl || (isCapacitorNative() ? getBakedServerUrl() : '')
  );
  const [autoLockMinutes, setAutoLockMinutes] = useState(syncPrefs?.autoLockMinutes ?? 5);
  const [systemStatus, setSystemStatus] = useState({
    ownerConfigured: true,
    apkAvailable: false,
    apkSizeBytes: 0,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setUsername(syncPrefs?.username || '');
    const initialServer =
      syncPrefs?.serverUrl || (isCapacitorNative() ? getBakedServerUrl() : '');
    setServerUrl(initialServer);
    setAutoLockMinutes(syncPrefs?.autoLockMinutes ?? 5);
  }, [isOpen, syncPrefs]);

  useEffect(() => {
    if (!isOpen) return;
    if (isCapacitorNative() && !resolveServerBase(serverUrl)) return;
    apiGetSystemStatus(serverUrl)
      .then((status) => {
        setSystemStatus(status);
      })
      .catch(() => {});
  }, [isOpen, serverUrl]);

  if (!isOpen) return null;

  const isNativeShell = isCapacitorNative();
  const effectiveServer = resolveServerBase(serverUrl);
  const apkDownloadHref = `${effectiveServer}/api/app/download`;

  async function handleConnect(e) {
    e.preventDefault();
    setError('');
    const cleanUser = username.trim().toLowerCase();
    if (!cleanUser) return setError('Enter your assigned username.');
    if (!passkey.trim()) return setError('Enter your passkey.');
    if (isNativeShell && !effectiveServer) {
      return setError('Enter your hosted server URL.');
    }

    setBusy(true);
    try {
      const saltInfo = await apiGetSalt({ serverUrl, username: cleanUser });
      const { wrapKey, authVerifier } = await deriveLoginKeys(passkey, saltInfo.salt);
      const loginData = await apiLogin({
        serverUrl,
        username: cleanUser,
        authVerifier,
      });

      const prefs = {
        username: loginData.username,
        role: loginData.role,
        salt: loginData.salt,
        serverUrl: effectiveServer,
        autoLockMinutes,
      };
      onSavePrefs(prefs);
      const session = await buildUnlockedSession({ loginData, wrapKey, prefs });
      setPasskey('');
      onUnlocked(session);
      onClose();
    } catch (err) {
      console.error('[WhisperNotes Connect] Failed:', err?.message || err);
      setError(err.message || 'Account unavailable or passkey incorrect.');
    } finally {
      setBusy(false);
    }
  }

  async function handleOwnerSetup(e) {
    e.preventDefault();
    setError('');
    const cleanUser = username.trim().toLowerCase();
    if (!setupKey.trim()) return setError('Enter the Owner Setup Key from server logs or .env.');
    if (!cleanUser || cleanUser.length < 2) return setError('Enter a Developer ID (min 2 chars).');
    if (!displayName.trim()) return setError('Enter your display name.');
    if (passkey.trim().length < 6) {
      return setError('Master passkey must be at least 6 characters.');
    }

    setBusy(true);
    try {
      const salt = generateSaltBase64();
      const { wrapKey, authVerifier } = await deriveLoginKeys(passkey, salt);
      const setupData = await apiOwnerSetup({
        serverUrl,
        setupKey: setupKey.trim(),
        username: cleanUser,
        displayName: displayName.trim(),
        salt,
        authVerifier,
      });

      const prefs = {
        username: setupData.username,
        role: 'owner',
        salt: setupData.salt,
        serverUrl: effectiveServer,
        autoLockMinutes,
      };
      onSavePrefs(prefs);
      const session = await buildFreshOwnerSession({ setupData, wrapKey, prefs });
      setPasskey('');
      setSetupKey('');
      onUnlocked(session);
      onClose();
    } catch (err) {
      setError(err.message || 'Could not initialize owner account.');
    } finally {
      setBusy(false);
    }
  }

  function handleSaveLinkedPrefs(e) {
    e.preventDefault();
    if (!syncPrefs) return;
    onSavePrefs({
      ...syncPrefs,
      serverUrl: serverUrl.trim(),
      autoLockMinutes: Number(autoLockMinutes) || 5,
    });
    onClose();
  }

  function handleUnlink() {
    onSavePrefs(null);
    setUsername('');
    setPasskey('');
    setServerUrl(isCapacitorNative() ? getBakedServerUrl() : '');
    setError('');
  }

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Notebook Preferences"
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-black/55"
        onMouseDown={onClose}
      />
      <div className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]">
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-4">
          <h2 className="text-base font-semibold tracking-tight">Notebook Preferences</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preferences"
            className="flex h-11 w-11 items-center justify-center rounded-xl text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          {/* Appearance */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold tracking-wide text-[var(--text-secondary)]">
              Appearance
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onToggleTheme('twilight')}
                className={`h-11 rounded-full border text-sm font-medium transition-colors ${
                  theme !== 'light'
                    ? 'border-[var(--accent-pine)] bg-[var(--accent-tint)] text-[var(--text-primary)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Twilight Plum
              </button>
              <button
                type="button"
                onClick={() => onToggleTheme('light')}
                className={`h-11 rounded-full border text-sm font-medium transition-colors ${
                  theme === 'light'
                    ? 'border-[var(--accent-pine)] bg-[var(--accent-tint)] text-[var(--accent-pine)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Daylight Stone
              </button>
            </div>
          </section>

          <hr className="border-[var(--border-hairline)]" />

          {/* Cloud Backup & Sync */}
          <section className="space-y-4">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold">Cloud Backup & Sync</h3>
              {!syncPrefs?.username && (
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Connect your notebook account to sync notes across devices.
                </p>
              )}
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-[var(--state-danger)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-xs font-medium text-[var(--state-danger)]"
              >
                {error}
              </div>
            )}

            {syncPrefs?.username ? (
              <form onSubmit={handleSaveLinkedPrefs} className="space-y-4">
                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3.5 space-y-1">
                  <div className="text-xs text-[var(--text-secondary)]">Sync Status</div>
                  <div className="font-mono text-sm font-semibold">Active · @{syncPrefs.username}</div>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">
                    Session timeout
                  </span>
                  <select
                    value={autoLockMinutes}
                    onChange={(e) => setAutoLockMinutes(Number(e.target.value))}
                    className="h-11 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm focus:border-[var(--accent-pine)] focus:outline-none"
                  >
                    <option value={2}>2 minutes</option>
                    <option value={5}>5 minutes</option>
                    <option value={15}>15 minutes</option>
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">
                    Sync Server URL (optional on Web/PWA)
                  </span>
                  <input
                    type="url"
                    placeholder="https://your-sync-host.example.com"
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                    className="h-11 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm focus:border-[var(--accent-pine)] focus:outline-none"
                  />
                </label>

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={handleUnlink}
                    className="inline-flex h-11 items-center gap-2 rounded-full border border-[var(--border-hairline)] px-4 text-xs font-medium text-[var(--state-danger)] transition-colors hover:bg-[var(--bg-elevated)]"
                  >
                    <Unlink className="h-4 w-4" strokeWidth={1.75} />
                    <span>Unlink Device</span>
                  </button>
                  <button
                    type="submit"
                    className="h-11 rounded-full bg-[var(--accent-pine)] px-6 text-sm font-semibold text-white transition-colors hover:bg-[var(--accent-pine-hover)]"
                  >
                    Save
                  </button>
                </div>
              </form>
            ) : mode === 'owner_setup' ? (
              <form onSubmit={handleOwnerSetup} className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--accent-glow)]">
                    One-Time Developer Initialization
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('connect');
                      setError('');
                    }}
                    className="text-xs font-medium text-[var(--text-secondary)] hover:underline"
                  >
                    Back to Connect
                  </button>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">
                    Owner Setup Key (from server logs or .env)
                  </span>
                  <input
                    type="text"
                    required
                    placeholder="WN-DEV-..."
                    value={setupKey}
                    onChange={(e) => setSetupKey(e.target.value)}
                    className="h-11 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 font-mono text-sm focus:border-[var(--accent-pine)] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">
                    Developer ID (username)
                  </span>
                  <input
                    type="text"
                    required
                    placeholder="e.g. jigs"
                    value={username}
                    onChange={(e) => setUsername(e.target.value.toLowerCase())}
                    className="h-11 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 font-mono text-sm focus:border-[var(--accent-pine)] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">
                    Your Display Name
                  </span>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Jignesh"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="h-11 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm focus:border-[var(--accent-pine)] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">
                    Developer Master Passkey
                  </span>
                  <div className="relative">
                    <input
                      type={showPasskey ? 'text' : 'password'}
                      required
                      placeholder="Master unlock phrase"
                      value={passkey}
                      onChange={(e) => setPasskey(e.target.value)}
                      className="h-11 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] pl-3 pr-11 text-sm focus:border-[var(--accent-pine)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPasskey((v) => !v)}
                      aria-label={showPasskey ? 'Hide passkey' : 'Show passkey'}
                      className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-[var(--text-secondary)]"
                    >
                      {showPasskey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </label>

                <button
                  type="submit"
                  disabled={busy}
                  className="h-11 w-full rounded-full bg-[var(--accent-pine)] text-sm font-semibold text-white transition-colors hover:bg-[var(--accent-pine-hover)] disabled:opacity-60"
                >
                  {busy ? 'Initializing owner...' : 'Claim Developer Account'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleConnect} className="space-y-4">
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">
                    Assigned Username
                  </span>
                  <input
                    type="text"
                    required
                    placeholder="Enter username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value.toLowerCase())}
                    className="h-11 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 font-mono text-sm focus:border-[var(--accent-pine)] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">
                    Passkey
                  </span>
                  <div className="relative">
                    <input
                      type={showPasskey ? 'text' : 'password'}
                      required
                      placeholder="Enter your passkey"
                      value={passkey}
                      onChange={(e) => setPasskey(e.target.value)}
                      className="h-11 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] pl-3 pr-11 text-sm focus:border-[var(--accent-pine)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPasskey((v) => !v)}
                      aria-label={showPasskey ? 'Hide passkey' : 'Show passkey'}
                      className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-[var(--text-secondary)]"
                    >
                      {showPasskey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </label>

                {isNativeShell && (
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      Server URL
                    </span>
                    <input
                      type="url"
                      required
                      placeholder="https://your-sync-host.example.com"
                      value={serverUrl}
                      onChange={(e) => setServerUrl(e.target.value)}
                      className="h-11 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-sm focus:border-[var(--accent-pine)] focus:outline-none"
                    />
                  </label>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="h-11 w-full rounded-full bg-[var(--accent-pine)] text-sm font-semibold text-white transition-colors hover:bg-[var(--accent-pine-hover)] disabled:opacity-60"
                >
                  {busy ? 'Verifying...' : 'Connect & Open'}
                </button>

                {!systemStatus.ownerConfigured && (
                  <div className="pt-1 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setMode('owner_setup');
                        setError('');
                      }}
                      className="text-xs font-medium text-[var(--accent-glow)] hover:underline"
                    >
                      First-time server setup? Initialize Owner
                    </button>
                  </div>
                )}
              </form>
            )}
          </section>

          {!isNativeShell && (
            <>
              <hr className="border-[var(--border-hairline)]" />

              {/* Mobile App */}
              <section className="space-y-3">
                <h3 className="text-sm font-semibold">Mobile App</h3>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Use Notes on your phone with instant sync to desktop web.
                </p>

                <div className="space-y-2">
                  {systemStatus.apkAvailable && (
                    <a
                      href={apkDownloadHref}
                      download="Notes.apk"
                      className="flex h-11 w-full items-center justify-center gap-2 rounded-full border border-[var(--accent-pine)] bg-[var(--accent-tint)] px-4 text-sm font-semibold text-[var(--text-primary)] transition-colors hover:opacity-90"
                    >
                      <Download className="h-4 w-4" strokeWidth={1.75} />
                      <span>
                        Download Android App (Notes.apk ·{' '}
                        {Math.max(1, Math.round(systemStatus.apkSizeBytes / (1024 * 1024)))} MB)
                      </span>
                    </a>
                  )}

                  {installPromptEvent ? (
                    <button
                      type="button"
                      onClick={onTriggerPwaInstall}
                      className="flex h-11 w-full items-center justify-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-4 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    >
                      <Smartphone className="h-4 w-4" strokeWidth={1.75} />
                      <span>Install Mobile Web App</span>
                    </button>
                  ) : (
                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                      <span className="font-semibold text-[var(--text-primary)]">
                        iPhone & Android Quick Install:
                      </span>{' '}
                      Open this link in Safari or Chrome and tap{' '}
                      <span className="font-medium text-[var(--text-primary)]">
                        Share / Menu → Add to Home Screen
                      </span>
                      .
                    </div>
                  )}
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
