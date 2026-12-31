import React, { useCallback, useEffect, useRef, useState } from 'react';
import NotesDecoy from './components/NotesDecoy';
import PairingSheet from './components/PairingSheet';
import OwnerHub from './components/OwnerHub';
import VaultChat from './components/VaultChat';
import CallOverlay from './components/CallOverlay';
import { createSyncSocket } from './lib/api';
import { encryptThreadMessage, generateId } from './lib/crypto';
import { useWebRTC } from './hooks/useWebRTC';
import {
  loadDecoyNotes,
  loadSyncPrefs,
  saveDecoyNotes,
  saveSyncPrefs,
} from './lib/decoyNotes';

const THEME_KEY = 'wn_notebook_theme_v1';

function ContactSessionView({ session, onLock }) {
  const [socketState, setSocketState] = useState(null);
  const [connected, setConnected] = useState(false);
  const [ownerOnline, setOwnerOnline] = useState(false);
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
    sock.on('presence:owner', ({ ownerOnline: isUp }) => {
      setOwnerOnline(Boolean(isUp));
    });
    sock.on('session:revoked', () => {
      onLock();
    });

    return () => {
      sock.disconnect();
      socketRef.current = null;
      setSocketState(null);
    };
  }, [onLock, session.prefs?.serverUrl, session.token]);

  const handleCallEndedMessage = useCallback(
    async ({ media, durationSec }) => {
      if (!socketRef.current || !session.threadAesKey) return;
      const mins = Math.floor(durationSec / 60);
      const secs = durationSec % 60;
      const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      const msgId = generateId();
      const createdAt = Date.now();
      const { ciphertext, iv } = await encryptThreadMessage({
        threadAesKey: session.threadAesKey,
        contactUsername: session.username,
        senderRole: 'contact',
        msgId,
        payload: {
          text: `${media === 'video' ? 'Video' : 'Voice'} call · ${formatted}`,
          senderName: session.displayName,
          msgType: 'call_event',
          sentAt: createdAt,
        },
      });
      socketRef.current.emit('msg:send', {
        contactUsername: session.username,
        id: msgId,
        ciphertext,
        iv,
        msgType: 'call_event',
        createdAt,
      });
    },
    [session.displayName, session.threadAesKey, session.username]
  );

  const rtc = useWebRTC({
    socket: socketState,
    role: 'contact',
    targetContactUsername: session.username,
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

  return (
    <div className="h-dvh w-full">
      <VaultChat
        role="contact"
        myDisplayName={session.displayName}
        contactUsername={session.username}
        partnerDisplayName={session.ownerDisplayName}
        threadAesKey={session.threadAesKey}
        safetyFingerprint={session.safetyFingerprint}
        serverUrl={session.prefs?.serverUrl}
        token={session.token}
        socket={socketState}
        connected={connected}
        partnerOnline={ownerOnline}
        callActive={rtc.callState !== 'idle'}
        callError={rtc.callError}
        onClearCallError={rtc.clearCallError}
        onStartCall={(media) => rtc.startCall(media, session.username)}
        onLock={onLock}
      />

      <CallOverlay
        callState={rtc.callState}
        callMedia={rtc.callMedia}
        partnerName={session.ownerDisplayName}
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

export default function App() {
  const [notes, setNotes] = useState(() => loadDecoyNotes());
  const [syncPrefs, setSyncPrefs] = useState(() => loadSyncPrefs());
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [session, setSession] = useState(null);
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem(THEME_KEY);
    if (!saved || saved === 'dusk') return 'twilight';
    return saved;
  });
  const [installPromptEvent, setInstallPromptEvent] = useState(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    const onPrompt = (e) => {
      e.preventDefault();
      setInstallPromptEvent(e);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  const handleSaveNotes = useCallback((nextNotes) => {
    setNotes(nextNotes);
    saveDecoyNotes(nextNotes);
  }, []);

  const handleSavePrefs = useCallback((nextPrefs) => {
    setSyncPrefs(nextPrefs);
    saveSyncPrefs(nextPrefs);
  }, []);

  const handleLock = useCallback(() => {
    setSession(null);
  }, []);

  const handleTriggerPwaInstall = useCallback(async () => {
    if (!installPromptEvent) return;
    await installPromptEvent.prompt();
    setInstallPromptEvent(null);
  }, [installPromptEvent]);

  if (session) {
    if (session.role === 'owner') {
      return <OwnerHub session={session} onLock={handleLock} />;
    }
    return <ContactSessionView session={session} onLock={handleLock} />;
  }

  return (
    <>
      <NotesDecoy
        notes={notes}
        onSaveNotes={handleSaveNotes}
        syncPrefs={syncPrefs}
        onOpenPreferences={() => setPrefsOpen(true)}
        onUnlocked={(unlockedSession, updatedPrefs) => {
          if (updatedPrefs) handleSavePrefs(updatedPrefs);
          setSession(unlockedSession);
        }}
      />
      <PairingSheet
        isOpen={prefsOpen}
        onClose={() => setPrefsOpen(false)}
        syncPrefs={syncPrefs}
        onSavePrefs={handleSavePrefs}
        onUnlocked={(unlockedSession) => setSession(unlockedSession)}
        theme={theme}
        onToggleTheme={setTheme}
        installPromptEvent={installPromptEvent}
        onTriggerPwaInstall={handleTriggerPwaInstall}
      />
    </>
  );
}
