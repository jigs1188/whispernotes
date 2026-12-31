import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Lock,
  MessageSquare,
  Code2,
  Phone,
  Search,
  Crown,
} from 'lucide-react';
import { apiAdminOverview, createSyncSocket } from '../lib/api';
import { encryptThreadMessage, generateId } from '../lib/crypto';
import { useWebRTC } from '../hooks/useWebRTC';
import VaultChat from './VaultChat';
import DeveloperConsole from './DeveloperConsole';
import CallOverlay from './CallOverlay';
import FeatherLogo from './FeatherLogo';

export default function OwnerHub({ session, onLock }) {
  const [contacts, setContacts] = useState(session.contacts || []);
  const [stats, setStats] = useState(session.stats);
  const [apkInfo, setApkInfo] = useState({ apkAvailable: false, apkSizeBytes: 0 });
  const [threadKeys, setThreadKeys] = useState(session.threadKeys || {});
  const [activeTab, setActiveTab] = useState(() =>
    (session.contacts || []).length > 0 ? 'chats' : 'developer'
  );
  const [selectedUsername, setSelectedUsername] = useState(
    () => session.contacts?.[0]?.username || null
  );
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [contactFilter, setContactFilter] = useState('');

  const [socketState, setSocketState] = useState(null);
  const [connected, setConnected] = useState(false);
  const [onlineUsernames, setOnlineUsernames] = useState([]);
  const socketRef = useRef(null);

  useEffect(() => {
    const sock = createSyncSocket({
      serverUrl: session.prefs?.serverUrl,
      token: session.token,
    });
    socketRef.current = sock;
    setSocketState(sock);

    sock.on('connect', () => setConnected(true));
    sock.on('disconnect', () => setConnected(false));
    sock.on('presence:contacts', ({ onlineUsernames: list = [] }) => {
      setOnlineUsernames(list);
    });
    sock.on('msg:new', (row) => {
      if (row.senderRole === 'contact' && row.contactUsername !== selectedUsername) {
        setContacts((prev) =>
          prev.map((c) =>
            c.username === row.contactUsername
              ? { ...c, unreadCount: (c.unreadCount || 0) + 1, lastMessageAt: row.createdAt }
              : c
          )
        );
      }
    });

    apiAdminOverview({ serverUrl: session.prefs?.serverUrl, token: session.token })
      .then((overview) => {
        setContacts(overview.contacts || []);
        setStats(overview.stats);
        setApkInfo({
          apkAvailable: overview.apkAvailable,
          apkSizeBytes: overview.apkSizeBytes,
        });
      })
      .catch(() => {});

    return () => {
      sock.disconnect();
      socketRef.current = null;
      setSocketState(null);
    };
  }, [session.prefs?.serverUrl, session.token]);

  useEffect(() => {
    if (activeTab !== 'developer') return;
    apiAdminOverview({ serverUrl: session.prefs?.serverUrl, token: session.token })
      .then((overview) => {
        setContacts(overview.contacts || []);
        setStats(overview.stats);
        setApkInfo({
          apkAvailable: overview.apkAvailable,
          apkSizeBytes: overview.apkSizeBytes,
        });
      })
      .catch(() => {});
  }, [activeTab, session.prefs?.serverUrl, session.token]);

  const handleCallEndedMessage = useCallback(
    async ({ media, durationSec, contactUsername }) => {
      const target = contactUsername || selectedUsername;
      const keyEntry = threadKeys[target];
      if (!socketRef.current || !keyEntry?.threadAesKey || !target) return;
      const mins = Math.floor(durationSec / 60);
      const secs = durationSec % 60;
      const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      const msgId = generateId();
      const createdAt = Date.now();
      const { ciphertext, iv } = await encryptThreadMessage({
        threadAesKey: keyEntry.threadAesKey,
        contactUsername: target,
        senderRole: 'owner',
        msgId,
        payload: {
          text: `${media === 'video' ? 'Video' : 'Voice'} call · ${formatted}`,
          senderName: session.displayName,
          msgType: 'call_event',
          sentAt: createdAt,
        },
      });
      socketRef.current.emit('msg:send', {
        contactUsername: target,
        id: msgId,
        ciphertext,
        iv,
        msgType: 'call_event',
        createdAt,
      });
    },
    [selectedUsername, session.displayName, threadKeys]
  );

  const rtc = useWebRTC({
    socket: socketState,
    role: 'owner',
    targetContactUsername: selectedUsername,
    onCallEndedMessage: handleCallEndedMessage,
  });

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && rtc.callState === 'idle') onLock();
    };
    window.addEventListener('keydown', onKeyDown);

    const idleMs = (session.prefs?.autoLockMinutes || 5) * 60 * 1000;
    let timer = setTimeout(() => {
      if (rtc.callState === 'idle') onLock();
    }, idleMs);
    const resetTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (rtc.callState === 'idle') onLock();
      }, idleMs);
    };

    window.addEventListener('pointerdown', resetTimer);
    window.addEventListener('keydown', resetTimer);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', resetTimer);
      window.removeEventListener('keydown', resetTimer);
    };
  }, [onLock, rtc.callState, session.prefs?.autoLockMinutes]);

  const selectedContact = useMemo(
    () => contacts.find((c) => c.username === selectedUsername) || null,
    [contacts, selectedUsername]
  );

  const filteredContacts = useMemo(() => {
    const q = contactFilter.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.displayName.toLowerCase().includes(q) || c.username.toLowerCase().includes(q)
    );
  }, [contactFilter, contacts]);

  const totalUnread = useMemo(
    () => contacts.reduce((sum, c) => sum + Number(c.unreadCount || 0), 0),
    [contacts]
  );

  const handleContactsUpdated = useCallback((updater, nextStats) => {
    setContacts((prev) => (typeof updater === 'function' ? updater(prev) : updater));
    if (nextStats) setStats(nextStats);
  }, []);

  const handleThreadKeyAdded = useCallback((username, entry) => {
    setThreadKeys((prev) => ({ ...prev, [username]: entry }));
    setSelectedUsername(username);
  }, []);

  const handleUnreadCleared = useCallback((username) => {
    setContacts((prev) =>
      prev.map((c) => (c.username === username ? { ...c, unreadCount: 0 } : c))
    );
  }, []);

  const incomingPartnerName = useMemo(() => {
    const c = contacts.find((x) => x.username === rtc.incomingFromUsername);
    return c?.displayName || rtc.incomingFromUsername || selectedContact?.displayName || 'Contact';
  }, [contacts, rtc.incomingFromUsername, selectedContact]);

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Desktop Far-Left Owner Navigation Rail */}
      <aside className="hidden h-full w-52 shrink-0 flex-col justify-between border-r border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 lg:flex">
        <div className="space-y-5">
          <div className="flex items-center gap-2.5 px-2 pt-1">
            <FeatherLogo className="h-8 w-8 shrink-0" />
            <span className="text-base font-semibold tracking-tight">WhisperNote</span>
          </div>

          <nav aria-label="Owner hub sections" className="space-y-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('chats')}
              className={`flex h-11 w-full items-center justify-between rounded-xl px-3 text-sm font-semibold transition-colors ${
                activeTab === 'chats'
                  ? 'bg-[var(--accent-tint)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <MessageSquare
                  className={`h-4 w-4 ${activeTab === 'chats' ? 'text-[var(--accent-glow)]' : ''}`}
                  strokeWidth={1.75}
                />
                <span>Chats</span>
              </span>
              {totalUnread > 0 && (
                <span className="rounded-full bg-[var(--accent-pine)] px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
                  {totalUnread}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('developer')}
              className={`flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-sm font-semibold transition-colors ${
                activeTab === 'developer'
                  ? 'bg-[var(--accent-tint)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Code2
                className={`h-4 w-4 ${activeTab === 'developer' ? 'text-[var(--accent-glow)]' : ''}`}
                strokeWidth={1.75}
              />
              <span>Developer</span>
            </button>
          </nav>
        </div>

        <div className="space-y-2.5">
          <button
            type="button"
            onClick={onLock}
            aria-label="Lock and return to notes"
            title="Lock immediately (Esc)"
            className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[var(--accent-pine)] text-xs font-semibold text-white transition-colors hover:bg-[var(--accent-pine-hover)]"
          >
            <Lock className="h-3.5 w-3.5" strokeWidth={2} />
            <span>Lock</span>
          </button>

          <div className="flex items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent-tint)] text-xs font-semibold text-[var(--accent-glow)]">
                {session.displayName.slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold">{session.displayName}</div>
                <div className="truncate font-mono text-[10px] text-[var(--text-muted)]">
                  @{session.username} · {connected ? 'Live' : 'Syncing'}
                </div>
              </div>
            </div>
            <Crown className="h-3.5 w-3.5 shrink-0 text-[var(--state-warning)]" strokeWidth={1.75} />
          </div>
        </div>
      </aside>

      {/* Contact Threads Column (visible when Chats active on Desktop, or main mobile list) */}
      <aside
        className={`${
          mobileDetailOpen
            ? 'hidden'
            : activeTab === 'developer'
            ? 'flex md:hidden'
            : 'flex'
        } h-full w-full shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] md:w-[290px] lg:w-[310px]`}
      >
        <header className="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <FeatherLogo className="h-7 w-7 shrink-0 lg:hidden" />
            <div>
              <h1 className="text-base font-semibold tracking-tight">Chats</h1>
              <p className="font-mono text-[11px] text-[var(--text-muted)] lg:hidden">
                @{session.username} · {connected ? 'Connected' : 'Syncing...'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onLock}
            aria-label="Lock and return to notes"
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--accent-pine)] px-3.5 text-xs font-semibold text-white lg:hidden"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Lock</span>
          </button>
        </header>

        {/* Compact Chats / Developer Switch for Tablet (lg uses left rail; mobile uses bottom nav) */}
        <div className="hidden grid-cols-2 gap-1.5 border-b border-[var(--border-hairline)] p-2 md:grid lg:hidden">
          <button
            type="button"
            onClick={() => setActiveTab('chats')}
            className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-colors ${
              activeTab === 'chats'
                ? 'bg-[var(--accent-tint)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>Chats</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('developer');
              setMobileDetailOpen(true);
            }}
            className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-colors ${
              activeTab === 'developer'
                ? 'bg-[var(--accent-tint)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>Developer</span>
          </button>
        </div>

        <div className="p-3 pb-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              strokeWidth={1.75}
            />
            <input
              type="search"
              value={contactFilter}
              onChange={(e) => setContactFilter(e.target.value)}
              placeholder="Find contact..."
              aria-label="Filter contacts"
              className="h-10 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] pl-10 pr-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-pine)] focus:outline-none"
            />
          </div>
        </div>

        <nav aria-label="Provisioned chats" className="flex-1 space-y-1.5 overflow-y-auto px-3 py-1">
          {filteredContacts.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--text-secondary)]">
              <p>{contacts.length === 0 ? 'No contacts provisioned yet.' : 'No matching contacts.'}</p>
              {contacts.length === 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('developer');
                    setMobileDetailOpen(true);
                  }}
                  className="mt-2 font-semibold text-[var(--accent-glow)] hover:underline"
                >
                  Open Developer Console →
                </button>
              )}
            </div>
          ) : (
            filteredContacts.map((c) => {
              const isSelected = activeTab === 'chats' && selectedUsername === c.username;
              const isOnline = onlineUsernames.includes(c.username);
              return (
                <button
                  key={c.username}
                  type="button"
                  onClick={() => {
                    setSelectedUsername(c.username);
                    setActiveTab('chats');
                    setMobileDetailOpen(true);
                  }}
                  className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left transition-colors ${
                    isSelected
                      ? 'border-[var(--accent-pine)]/60 bg-[var(--accent-tint)] text-[var(--text-primary)]'
                      : 'border-transparent bg-[var(--bg-elevated)]/65 hover:border-[var(--border-hairline)] hover:bg-[var(--bg-elevated)]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--accent-glow)]">
                      {c.displayName.slice(0, 2).toUpperCase()}
                      {isOnline && (
                        <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-[var(--bg-surface)] bg-[var(--state-success)]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{c.displayName}</div>
                      <div className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                        @{c.username} {c.status === 'suspended' ? '· suspended' : ''}
                      </div>
                    </div>
                  </div>
                  {c.unreadCount > 0 && (
                    <span className="ml-2 rounded-full bg-[var(--accent-pine)] px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
                      {c.unreadCount}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </nav>

        {/* Mobile Bottom Tab Bar (matches reference mobile nav) */}
        <div className="grid grid-cols-2 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] md:hidden">
          <button
            type="button"
            onClick={() => setActiveTab('chats')}
            className={`flex h-11 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold ${
              activeTab === 'chats'
                ? 'bg-[var(--accent-tint)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <MessageSquare className="h-4 w-4" strokeWidth={1.75} />
            <span>Chats</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('developer');
              setMobileDetailOpen(true);
            }}
            className={`flex h-11 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold ${
              activeTab === 'developer'
                ? 'bg-[var(--accent-tint)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <Code2 className="h-4 w-4" strokeWidth={1.75} />
            <span>Developer</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main
        className={`${
          !mobileDetailOpen ? 'hidden md:flex' : 'flex'
        } h-full min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]`}
      >
        {activeTab === 'developer' ? (
          <DeveloperConsole
            session={session}
            contacts={contacts}
            stats={stats}
            apkInfo={apkInfo}
            threadKeys={threadKeys}
            onContactsUpdated={handleContactsUpdated}
            onThreadKeyAdded={handleThreadKeyAdded}
            onOpenChat={(uname) => {
              setSelectedUsername(uname);
              setActiveTab('chats');
              setMobileDetailOpen(true);
            }}
            onBack={() => {
              setActiveTab('chats');
              setMobileDetailOpen(false);
            }}
          />
        ) : selectedContact ? (
          <VaultChat
            role="owner"
            myDisplayName={session.displayName}
            contactUsername={selectedContact.username}
            partnerDisplayName={selectedContact.displayName}
            threadAesKey={threadKeys[selectedContact.username]?.threadAesKey}
            safetyFingerprint={threadKeys[selectedContact.username]?.safetyFingerprint}
            serverUrl={session.prefs?.serverUrl}
            token={session.token}
            socket={socketState}
            connected={connected}
            partnerOnline={onlineUsernames.includes(selectedContact.username)}
            callActive={rtc.callState !== 'idle'}
            callError={rtc.callError}
            onClearCallError={rtc.clearCallError}
            onStartCall={(media) => rtc.startCall(media, selectedContact.username)}
            onLock={onLock}
            onBack={() => setMobileDetailOpen(false)}
            onUnreadCleared={handleUnreadCleared}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-tint)] text-[var(--accent-glow)]">
              <Phone className="h-5 w-5" />
            </div>
            <p className="mt-3 text-sm font-medium text-[var(--text-secondary)]">
              Select a contact or open Developer Console
            </p>
          </div>
        )}
      </main>

      <CallOverlay
        callState={rtc.callState}
        callMedia={rtc.callMedia}
        partnerName={incomingPartnerName}
        isMuted={rtc.isMuted}
        isCameraOff={rtc.isCameraOff}
        durationSec={rtc.durationSec}
        localStream={rtc.localStream}
        remoteStream={rtc.remoteStream}
        onAccept={rtc.acceptCall}
        onDecline={rtc.declineCall}
        onEnd={rtc.endCall}
        onToggleMute={rtc.toggleMute}
        onToggleCamera={rtc.toggleCamera}
        onSwitchCamera={rtc.switchCamera}
      />
    </div>
  );
}
