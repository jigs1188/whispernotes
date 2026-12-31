import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Lock, MessageSquare, Shield, Phone } from 'lucide-react';
import { apiAdminOverview, createSyncSocket } from '../lib/api';
import { encryptThreadMessage, generateId } from '../lib/crypto';
import { useWebRTC } from '../hooks/useWebRTC';
import VaultChat from './VaultChat';
import DeveloperConsole from './DeveloperConsole';
import CallOverlay from './CallOverlay';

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

  const [socketState, setSocketState] = useState(null);
  const [connected, setConnected] = useState(false);
  const [onlineUsernames, setOnlineUsernames] = useState([]);
  const socketRef = useRef(null);

  // Connect Owner Hub Socket.IO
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

  // Escape panic-lock + auto-lock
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
      {/* Left Owner Rail */}
      <aside
        className={`${
          mobileDetailOpen ? 'hidden md:flex' : 'flex'
        } h-full w-full shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-canvas)] md:w-[300px] lg:w-[320px]`}
      >
        <header className="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3">
          <div>
            <h1 className="text-sm font-semibold tracking-tight">{session.displayName}</h1>
            <p className="font-mono text-[11px] text-[var(--text-secondary)]">
              @{session.username} · {connected ? 'Connected' : 'Syncing...'}
            </p>
          </div>
          <button
            type="button"
            onClick={onLock}
            aria-label="Lock and return to notes"
            title="Lock immediately (Esc)"
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-xs font-semibold hover:border-[var(--state-danger)] hover:text-[var(--state-danger)]"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Lock</span>
          </button>
        </header>

        {/* Mode Switch: Chats vs Developer Console */}
        <div className="grid grid-cols-2 gap-1 border-b border-[var(--border-hairline)] p-2">
          <button
            type="button"
            onClick={() => {
              setActiveTab('chats');
            }}
            className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'chats'
                ? 'bg-[var(--bg-surface)] text-[var(--accent-pine)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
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
            className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'developer'
                ? 'bg-[var(--bg-surface)] text-[var(--accent-pine)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Shield className="h-3.5 w-3.5" />
            <span>Developer</span>
          </button>
        </div>

        {/* Contact Threads List */}
        <nav aria-label="Provisioned chats" className="flex-1 space-y-1 overflow-y-auto p-2">
          {contacts.length === 0 ? (
            <div className="p-4 text-center text-xs text-[var(--text-secondary)]">
              <p>No contacts yet.</p>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('developer');
                  setMobileDetailOpen(true);
                }}
                className="mt-2 font-semibold text-[var(--accent-pine)] hover:underline"
              >
                Open Developer Console →
              </button>
            </div>
          ) : (
            contacts.map((c) => {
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
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left transition-colors ${
                    isSelected
                      ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                      : 'hover:bg-[var(--bg-subtle)]/60'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--accent-pine)]">
                      {c.displayName.slice(0, 2).toUpperCase()}
                      {isOnline && (
                        <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--bg-canvas)] bg-[var(--state-success)]" />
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
      </aside>

      {/* Main Content Area */}
      <main
        className={`${
          !mobileDetailOpen ? 'hidden md:flex' : 'flex'
        } h-full flex-1 flex-col bg-[var(--bg-surface)]`}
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
            onBack={() => setMobileDetailOpen(false)}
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
            onLock={null}
            onBack={() => setMobileDetailOpen(false)}
            onUnreadCleared={handleUnreadCleared}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
            <Phone className="h-6 w-6 text-[var(--text-muted)]" />
            <p className="mt-2 text-sm font-medium text-[var(--text-secondary)]">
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
