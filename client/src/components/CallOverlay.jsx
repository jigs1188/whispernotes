import React, { useEffect, useRef } from 'react';
import {
  Phone,
  PhoneOff,
  Mic,
  MicOff,
  Video,
  VideoOff,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';

function formatCallDuration(totalSec) {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function CallOverlay({
  callState,
  callMedia,
  partnerName,
  isMuted,
  isCameraOff,
  durationSec,
  localStream,
  remoteStream,
  onAccept,
  onDecline,
  onEnd,
  onToggleMute,
  onToggleCamera,
  onSwitchCamera,
}) {
  const remoteVideoRef = useRef(null);
  const localVideoRef = useRef(null);

  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
  }, [remoteStream]);

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream]);

  if (callState === 'idle') return null;

  // Incoming call prompt (only shown while vault is unlocked)
  if (callState === 'incoming') {
    return (
      <div
        className="fixed inset-x-4 top-4 z-50 mx-auto max-w-md rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4"
        role="alertdialog"
        aria-label="Incoming call"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
              {partnerName || 'Partner'}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              Incoming encrypted {callMedia === 'video' ? 'video' : 'voice'} call
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onDecline}
              aria-label="Decline call"
              className="flex h-11 w-11 items-center justify-center rounded-lg bg-[var(--state-danger)] text-white transition-opacity hover:opacity-90"
            >
              <PhoneOff className="h-5 w-5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={onAccept}
              aria-label="Accept call"
              className="flex h-11 items-center gap-2 rounded-lg bg-[var(--accent-pine)] px-4 text-sm font-semibold text-white transition-colors hover:bg-[var(--accent-pine-hover)]"
            >
              {callMedia === 'video' ? (
                <Video className="h-4 w-4" strokeWidth={1.75} />
              ) : (
                <Phone className="h-4 w-4" strokeWidth={1.75} />
              )}
              <span>Answer</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isVideo = callMedia === 'video';
  const statusLabel =
    callState === 'calling'
      ? 'Calling...'
      : callState === 'connecting'
      ? 'Connecting...'
      : formatCallDuration(durationSec);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#141717] text-[#EDF1EF]"
      role="dialog"
      aria-modal="true"
      aria-label={`${isVideo ? 'Video' : 'Voice'} call with ${partnerName || 'Partner'}`}
    >
      {/* Hidden audio element ensures voice playback even on audio-only calls */}
      {!isVideo && <audio ref={remoteVideoRef} autoPlay playsInline />}

      {/* Top status bar */}
      <header className="flex items-center justify-between border-b border-[#2E3634] px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-4 w-4 text-[#3AA196]" strokeWidth={1.75} />
          <span className="text-sm font-semibold">{partnerName || 'Partner'}</span>
        </div>
        <span className="font-mono text-xs font-medium tabular-nums text-[#A6B3AF]">
          {statusLabel}
        </span>
      </header>

      {/* Main Stage */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden p-4">
        {isVideo ? (
          <>
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className="h-full w-full rounded-xl bg-[#1B1F1E] object-cover"
            />
            <div className="absolute bottom-4 right-4 h-40 w-28 overflow-hidden rounded-lg border border-[#2E3634] bg-[#1B1F1E] sm:h-48 sm:w-36">
              {isCameraOff ? (
                <div className="flex h-full w-full items-center justify-center text-xs text-[#A6B3AF]">
                  Camera off
                </div>
              ) : (
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className="h-full w-full scale-x-[-1] object-cover"
                />
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center gap-4 text-center">
            <div className="flex h-24 w-24 items-center justify-center rounded-full border border-[#2E3634] bg-[#1B1F1E] text-2xl font-semibold tracking-tight text-[#EDF1EF]">
              {(partnerName || 'P').slice(0, 2).toUpperCase()}
            </div>
            <div>
              <p className="text-lg font-semibold">{partnerName || 'Partner'}</p>
              <p className="mt-1 font-mono text-sm tabular-nums text-[#A6B3AF]">{statusLabel}</p>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Call Controls Dock */}
      <footer className="flex items-center justify-center gap-4 border-t border-[#2E3634] px-6 py-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          className={`flex h-12 w-12 items-center justify-center rounded-full border transition-colors ${
            isMuted
              ? 'border-[#EDF1EF] bg-[#EDF1EF] text-[#141717]'
              : 'border-[#2E3634] bg-[#1B1F1E] text-[#EDF1EF] hover:bg-[#242A28]'
          }`}
        >
          {isMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
        </button>

        {isVideo && (
          <>
            <button
              type="button"
              onClick={onToggleCamera}
              aria-label={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
              className={`flex h-12 w-12 items-center justify-center rounded-full border transition-colors ${
                isCameraOff
                  ? 'border-[#EDF1EF] bg-[#EDF1EF] text-[#141717]'
                  : 'border-[#2E3634] bg-[#1B1F1E] text-[#EDF1EF] hover:bg-[#242A28]'
              }`}
            >
              {isCameraOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
            </button>

            <button
              type="button"
              onClick={onSwitchCamera}
              aria-label="Switch camera"
              className="flex h-12 w-12 items-center justify-center rounded-full border border-[#2E3634] bg-[#1B1F1E] text-[#EDF1EF] transition-colors hover:bg-[#242A28]"
            >
              <RefreshCw className="h-5 w-5" />
            </button>
          </>
        )}

        {/* Isolated End Call */}
        <div className="ml-4 border-l border-[#2E3634] pl-5">
          <button
            type="button"
            onClick={onEnd}
            aria-label="End call"
            className="flex h-12 items-center gap-2 rounded-full bg-[#B83B3B] px-5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
          >
            <PhoneOff className="h-5 w-5" strokeWidth={1.75} />
            <span>End</span>
          </button>
        </div>
      </footer>
    </div>
  );
}
