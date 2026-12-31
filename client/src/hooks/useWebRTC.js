import { useCallback, useEffect, useRef, useState } from 'react';
import { generateId } from '../lib/crypto';

const RTC_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

function createRingtonePlayer() {
  let ctx = null;
  let timer = null;
  return {
    start() {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        ctx = new AudioCtx();
        const chime = () => {
          if (!ctx || ctx.state === 'closed') return;
          const now = ctx.currentTime;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(523.25, now);
          osc.frequency.setValueAtTime(659.25, now + 0.14);
          gain.gain.setValueAtTime(0.001, now);
          gain.gain.exponentialRampToValueAtTime(0.06, now + 0.04);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.46);
        };
        chime();
        timer = setInterval(chime, 2400);
      } catch {
        // Ignore autoplay restrictions
      }
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
      if (ctx && ctx.state !== 'closed') {
        ctx.close().catch(() => {});
      }
      ctx = null;
    },
  };
}

/**
 * Hub-and-spoke WebRTC hook.
 * - Contact calls go strictly to the Owner.
 * - Owner calls target a specific contactUsername.
 */
export function useWebRTC({ socket, role, targetContactUsername, onCallEndedMessage }) {
  const [callState, setCallState] = useState('idle'); // idle | calling | incoming | connecting | active
  const [callMedia, setCallMedia] = useState('audio');
  const [incomingFromUsername, setIncomingFromUsername] = useState(null);
  const [callError, setCallError] = useState(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [facingMode, setFacingMode] = useState('user');
  const [durationSec, setDurationSec] = useState(0);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);

  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const callIdRef = useRef(null);
  const activePeerUsernameRef = useRef(null);
  const pendingOfferRef = useRef(null);
  const pendingIceRef = useRef([]);
  const ringtoneRef = useRef(null);
  const timerRef = useRef(null);
  const callStartedAtRef = useRef(null);
  const callStateRef = useRef('idle');

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  const cleanupCall = useCallback(
    (notifyEnd = false) => {
      ringtoneRef.current?.stop();
      ringtoneRef.current = null;
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }

      if (notifyEnd && socket && callIdRef.current) {
        socket.emit('call:end', {
          callId: callIdRef.current,
          contactUsername: activePeerUsernameRef.current || targetContactUsername,
        });
      }

      if (pcRef.current) {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
        pcRef.current = null;
      }

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }

      pendingOfferRef.current = null;
      pendingIceRef.current = [];
      callIdRef.current = null;
      activePeerUsernameRef.current = null;
      callStartedAtRef.current = null;
      setIncomingFromUsername(null);
      setLocalStream(null);
      setRemoteStream(null);
      setIsMuted(false);
      setIsCameraOff(false);
      setDurationSec(0);
      setCallState('idle');
    },
    [socket, targetContactUsername]
  );

  const acquireMedia = useCallback(async (media, mode = 'user') => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera/microphone requires HTTPS or localhost.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video:
        media === 'video'
          ? { facingMode: mode, width: { ideal: 1280 }, height: { ideal: 720 } }
          : false,
    });
    localStreamRef.current = stream;
    setLocalStream(stream);
    setIsMuted(false);
    setIsCameraOff(media !== 'video');
    return stream;
  }, []);

  const buildPeerConnection = useCallback(
    (stream, activeCallId, peerUsername) => {
      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;

      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      const inbound = new MediaStream();
      setRemoteStream(inbound);

      pc.ontrack = (event) => {
        event.streams?.[0]?.getTracks().forEach((track) => {
          inbound.addTrack(track);
        });
        setRemoteStream(new MediaStream(inbound.getTracks()));
      };

      pc.onicecandidate = (event) => {
        if (event.candidate && socket) {
          socket.emit('call:ice', {
            callId: activeCallId,
            contactUsername: peerUsername,
            candidate: event.candidate,
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          ringtoneRef.current?.stop();
          setCallState('active');
          if (!callStartedAtRef.current) {
            callStartedAtRef.current = Date.now();
            timerRef.current = setInterval(() => {
              setDurationSec(Math.floor((Date.now() - callStartedAtRef.current) / 1000));
            }, 1000);
          }
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          cleanupCall(false);
        }
      };

      return pc;
    },
    [cleanupCall, socket]
  );

  const flushPendingIce = useCallback(async (pc) => {
    const queued = [...pendingIceRef.current];
    pendingIceRef.current = [];
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale candidates
      }
    }
  }, []);

  const startCall = useCallback(
    async (media = 'audio', explicitTarget = null) => {
      const peerUsername = explicitTarget || targetContactUsername;
      if (!socket || callStateRef.current !== 'idle') return;
      if (role === 'owner' && !peerUsername) return;

      setCallError(null);
      const newCallId = generateId();
      callIdRef.current = newCallId;
      activePeerUsernameRef.current = peerUsername;
      setCallMedia(media);
      setCallState('calling');

      try {
        const stream = await acquireMedia(media, facingMode);
        const pc = buildPeerConnection(stream, newCallId, peerUsername);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('call:offer', {
          callId: newCallId,
          contactUsername: peerUsername,
          media,
          sdp: offer,
        });
      } catch (err) {
        setCallError(err.message || 'Unable to start call');
        cleanupCall(false);
      }
    },
    [acquireMedia, buildPeerConnection, cleanupCall, facingMode, role, socket, targetContactUsername]
  );

  const acceptCall = useCallback(async () => {
    const pending = pendingOfferRef.current;
    if (!pending || !socket) return;
    ringtoneRef.current?.stop();
    setCallError(null);
    setCallState('connecting');

    try {
      const stream = await acquireMedia(pending.media, facingMode);
      const pc = buildPeerConnection(stream, pending.callId, pending.contactUsername);
      await pc.setRemoteDescription(new RTCSessionDescription(pending.sdp));
      await flushPendingIce(pc);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socket.emit('call:answer', {
        callId: pending.callId,
        contactUsername: pending.contactUsername,
        sdp: answer,
      });
    } catch (err) {
      setCallError(err.message || 'Unable to answer call');
      socket.emit('call:reject', {
        callId: pending.callId,
        contactUsername: pending.contactUsername,
        reason: 'media_error',
      });
      cleanupCall(false);
    }
  }, [acquireMedia, buildPeerConnection, cleanupCall, facingMode, flushPendingIce, socket]);

  const declineCall = useCallback(() => {
    if (socket && callIdRef.current) {
      socket.emit('call:reject', {
        callId: callIdRef.current,
        contactUsername: activePeerUsernameRef.current,
        reason: 'declined',
      });
    }
    cleanupCall(false);
  }, [cleanupCall, socket]);

  const endCall = useCallback(() => {
    const hadDuration = durationSec;
    const mediaType = callMedia;
    const peer = activePeerUsernameRef.current;
    cleanupCall(true);
    if (hadDuration > 0 && onCallEndedMessage) {
      onCallEndedMessage({ media: mediaType, durationSec: hadDuration, contactUsername: peer });
    }
  }, [callMedia, cleanupCall, durationSec, onCallEndedMessage]);

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !isMuted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setIsMuted(next);
  }, [isMuted]);

  const toggleCamera = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const videoTracks = stream.getVideoTracks();
    if (videoTracks.length === 0) return;
    const next = !isCameraOff;
    videoTracks.forEach((t) => {
      t.enabled = !next;
    });
    setIsCameraOff(next);
  }, [isCameraOff]);

  const switchCamera = useCallback(async () => {
    if (callMedia !== 'video' || !pcRef.current || !localStreamRef.current) return;
    const nextMode = facingMode === 'user' ? 'environment' : 'user';
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextMode },
      });
      const newVideoTrack = nextStream.getVideoTracks()[0];
      const sender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && newVideoTrack) {
        await sender.replaceTrack(newVideoTrack);
      }
      localStreamRef.current.getVideoTracks().forEach((t) => {
        t.stop();
        localStreamRef.current.removeTrack(t);
      });
      if (newVideoTrack) {
        localStreamRef.current.addTrack(newVideoTrack);
        setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
      }
      setFacingMode(nextMode);
    } catch {
      // Single camera device
    }
  }, [callMedia, facingMode]);

  useEffect(() => {
    if (!socket) return;

    const onOffer = ({ callId, media, sdp, contactUsername }) => {
      if (callStateRef.current !== 'idle') {
        socket.emit('call:reject', { callId, contactUsername, reason: 'busy' });
        return;
      }
      callIdRef.current = callId;
      activePeerUsernameRef.current = contactUsername;
      pendingOfferRef.current = {
        callId,
        contactUsername,
        media: media || 'audio',
        sdp,
      };
      pendingIceRef.current = [];
      setIncomingFromUsername(contactUsername);
      setCallMedia(media || 'audio');
      setCallError(null);
      setCallState('incoming');
      ringtoneRef.current = createRingtonePlayer();
      ringtoneRef.current.start();
    };

    const onAnswer = async ({ callId, sdp }) => {
      if (!pcRef.current || callId !== callIdRef.current) return;
      try {
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(sdp));
        await flushPendingIce(pcRef.current);
        setCallState('connecting');
      } catch (err) {
        setCallError(err.message);
        cleanupCall(true);
      }
    };

    const onIce = async ({ callId, candidate }) => {
      if (callId !== callIdRef.current || !candidate) return;
      if (pcRef.current?.remoteDescription) {
        try {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate));
        } catch {
          // Ignore invalid candidate
        }
      } else {
        pendingIceRef.current.push(candidate);
      }
    };

    const onReject = ({ callId, reason }) => {
      if (callId !== callIdRef.current) return;
      setCallError(reason === 'busy' ? 'Busy on another call' : 'Call declined');
      cleanupCall(false);
    };

    const onEnd = ({ callId }) => {
      if (callId !== callIdRef.current) return;
      cleanupCall(false);
    };

    socket.on('call:offer', onOffer);
    socket.on('call:answer', onAnswer);
    socket.on('call:ice', onIce);
    socket.on('call:reject', onReject);
    socket.on('call:end', onEnd);

    return () => {
      socket.off('call:offer', onOffer);
      socket.off('call:answer', onAnswer);
      socket.off('call:ice', onIce);
      socket.off('call:reject', onReject);
      socket.off('call:end', onEnd);
    };
  }, [cleanupCall, flushPendingIce, socket]);

  useEffect(() => () => cleanupCall(false), [cleanupCall]);

  return {
    callState,
    callMedia,
    incomingFromUsername,
    activePeerUsername: activePeerUsernameRef.current,
    callError,
    clearCallError: () => setCallError(null),
    isMuted,
    isCameraOff,
    durationSec,
    localStream,
    remoteStream,
    startCall,
    acceptCall,
    declineCall,
    endCall,
    toggleMute,
    toggleCamera,
    switchCamera,
  };
}
