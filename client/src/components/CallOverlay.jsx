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
import DuskBackdrop from './DuskBackdrop';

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

  if (callState === 'incoming') {
    return (
      <div
        className="fixed inset-x-4 top-4 z-50 mx-auto max-w-md rounded-2xl border border-[#2D2543] bg-[#151121] p-4 text-[#F5F2FB]"
        role="alertdialog"
        aria-label="Incoming call"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{partnerName || 'Partner'}</p>
            <p className="text-xs text-[#ABA2C4]">
              Incoming encrypted {callMedia === 'video' ? 'video' : 'voice'} call
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onDecline}
              aria-label="Decline call"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-[#E05260] text-white transition-opacity hover:opacity-90"
            >
              <PhoneOff className="h-5 w-5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={onAccept}
              aria-label="Accept call"
              className="flex h-11 items-center gap-2 rounded-full bg-[#7C4DFF] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#6B3CF0]"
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
      className="fixed inset-0 z-50 flex flex-col bg-[#0E0B16] text-[#F5F2FB]"
      role="dialog"
      aria-modal="true"
      aria-label={`${isVideo ? 'Video' : 'Voice'} call with ${partnerName || 'Partner'}`}
    >
      {!isVideo && <audio ref={remoteVideoRef} autoPlay playsInline />}

      {/* Top Centered Timer / Partner Bar */}
      <header className="relative z-20 flex items-center justify-between border-b border-[#2D2543] bg-[#151121]/90 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-4 w-4 text-[#B794F6]" strokeWidth={1.75} />
          <span className="text-sm font-semibold">{partnerName || 'Partner'}</span>
        </div>
        <span className="rounded-full border border-[#2D2543] bg-[#1E182E] px-3 py-1 font-mono text-xs font-medium tabular-nums text-[#F5F2FB]">
          {statusLabel}
        </span>
      </header>

      {/* Main Call Stage */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden p-3 sm:p-5">
        {!isVideo && <DuskBackdrop />}

        {isVideo ? (
          <>
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className="h-full w-full rounded-2xl border border-[#2D2543] bg-[#151121] object-cover"
            />
            <div className="absolute right-6 top-6 h-40 w-28 overflow-hidden rounded-2xl border border-[#3B2E5E] bg-[#151121] sm:h-48 sm:w-36">
              {isCameraOff ? (
                <div className="flex h-full w-full items-center justify-center text-xs text-[#ABA2C4]">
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
          <div className="relative z-10 flex flex-col items-center gap-4 text-center">
            <div className="flex h-24 w-24 items-center justify-center rounded-full border-2 border-[#7C4DFF] bg-[#1E182E] text-2xl font-semibold tracking-tight text-[#F5F2FB]">
              {(partnerName || 'P').slice(0, 2).toUpperCase()}
            </div>
            <div>
              <p className="text-lg font-semibold">{partnerName || 'Partner'}</p>
              <p className="mt-1 font-mono text-sm tabular-nums text-[#ABA2C4]">{statusLabel}</p>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Floating Call Dock */}
      <footer className="relative z-20 flex items-center justify-center gap-4 border-t border-[#2D2543] bg-[#151121]/95 px-6 py-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          className={`flex h-12 w-12 items-center justify-center rounded-full border transition-colors ${
            isMuted
              ? 'border-[#F5F2FB] bg-[#F5F2FB] text-[#0E0B16]'
              : 'border-[#2D2543] bg-[#1E182E] text-[#F5F2FB] hover:border-[#7C4DFF]'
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
                  ? 'border-[#F5F2FB] bg-[#F5F2FB] text-[#0E0B16]'
                  : 'border-[#2D2543] bg-[#1E182E] text-[#F5F2FB] hover:border-[#7C4DFF]'
              }`}
            >
              {isCameraOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
            </button>

            <button
              type="button"
              onClick={onSwitchCamera}
              aria-label="Switch camera"
              className="flex h-12 w-12 items-center justify-center rounded-full border border-[#2D2543] bg-[#1E182E] text-[#F5F2FB] transition-colors hover:border-[#7C4DFF]"
            >
              <RefreshCw className="h-5 w-5" />
            </button>
          </>
        )}

        <div className="ml-4 border-l border-[#2D2543] pl-5">
          <button
            type="button"
            onClick={onEnd}
            aria-label="End call"
            className="flex h-12 w-12 items-center justify-center rounded-full bg-[#E05260] text-white transition-opacity hover:opacity-90 sm:w-auto sm:gap-2 sm:px-5"
          >
            <PhoneOff className="h-5 w-5" strokeWidth={1.75} />
            <span className="hidden text-sm font-semibold sm:inline">End</span>
          </button>
        </div>
      </footer>
    </div>
  );
}
