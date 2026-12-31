import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Phone,
  Video,
  Lock,
  ShieldCheck,
  Send,
  ImagePlus,
  Check,
  CheckCheck,
  Trash2,
  X,
  Reply,
  ArrowLeft,
} from 'lucide-react';
import { decryptThreadMessage, encryptThreadMessage, generateId } from '../lib/crypto';
import { apiFetchThreadMessages } from '../lib/api';
import DuskBackdrop from './DuskBackdrop';

function formatMessageTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDayLabel(ts) {
  const d = new Date(ts);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function compressImageToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const maxDim = 1024;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export default function VaultChat({
  role,
  myDisplayName,
  contactUsername,
  partnerDisplayName,
  threadAesKey,
  safetyFingerprint,
  serverUrl,
  token,
  socket,
  connected,
  partnerOnline,
  callActive,
  callError,
  onClearCallError,
  onStartCall,
  onLock,
  onBack,
  onUnreadCleared,
}) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [syncError, setSyncError] = useState('');
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [draft, setDraft] = useState('');
  const [replyTarget, setReplyTarget] = useState(null);
  const [showFingerprint, setShowFingerprint] = useState(false);
  const [sending, setSending] = useState(false);

  const bottomRef = useRef(null);
  const typingTimerRef = useRef(null);
  const fileInputRef = useRef(null);

  const decryptRow = useCallback(
    async (row) => {
      if (!threadAesKey) {
        return {
          id: row.id,
          senderRole: row.senderRole,
          createdAt: row.createdAt,
          readAt: row.readAt,
          msgType: 'text',
          text: '[Missing thread key]',
          integrityOk: false,
        };
      }
      try {
        const payload = await decryptThreadMessage({
          threadAesKey,
          contactUsername,
          senderRole: row.senderRole,
          msgId: row.id,
          ciphertext: row.ciphertext,
          iv: row.iv,
        });
        return {
          id: row.id,
          senderRole: row.senderRole,
          createdAt: row.createdAt,
          readAt: row.readAt,
          msgType: row.msgType || payload.msgType || 'text',
          text: payload.text || '',
          attachment: payload.attachment || null,
          replyTo: payload.replyTo || null,
          integrityOk: true,
        };
      } catch {
        return {
          id: row.id,
          senderRole: row.senderRole,
          createdAt: row.createdAt,
          readAt: row.readAt,
          msgType: 'text',
          text: '[Integrity check failed]',
          integrityOk: false,
        };
      }
    },
    [contactUsername, threadAesKey]
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setSyncError('');
    setMessages([]);
    setPartnerTyping(false);
    setReplyTarget(null);
    setShowFingerprint(false);

    apiFetchThreadMessages({ serverUrl, contactUsername, token })
      .then(async (data) => {
        if (!active) return;
        const decrypted = await Promise.all((data.messages || []).map(decryptRow));
        if (!active) return;
        setMessages(decrypted);
        if (socket?.connected) {
          socket.emit('msg:read', { contactUsername, upToTimestamp: Date.now() });
          onUnreadCleared?.(contactUsername);
        }
      })
      .catch((err) => {
        if (active) setSyncError(err.message || 'Could not load messages.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [contactUsername, decryptRow, onUnreadCleared, serverUrl, socket, token]);

  useEffect(() => {
    if (!socket) return;

    const onNewMsg = async (row) => {
      if (row.contactUsername !== contactUsername) return;
      const dec = await decryptRow(row);
      setMessages((prev) => (prev.some((m) => m.id === dec.id) ? prev : [...prev, dec]));
      if (row.senderRole !== role) {
        socket.emit('msg:read', { contactUsername, upToTimestamp: row.createdAt });
        onUnreadCleared?.(contactUsername);
      }
    };

    const onReadAck = ({ contactUsername: target, readerRole, upToTimestamp, readAt }) => {
      if (target !== contactUsername || readerRole === role) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.senderRole === role && !m.readAt && m.createdAt <= upToTimestamp
            ? { ...m, readAt }
            : m
        )
      );
    };

    const onDeleted = ({ contactUsername: target, messageId }) => {
      if (target !== contactUsername) return;
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
    };

    const onCleared = ({ contactUsername: target }) => {
      if (target !== contactUsername) return;
      setMessages([]);
    };

    const onTyping = ({ contactUsername: target, senderRole, isTyping }) => {
      if (target !== contactUsername || senderRole === role) return;
      setPartnerTyping(Boolean(isTyping));
    };

    socket.on('msg:new', onNewMsg);
    socket.on('msg:read_ack', onReadAck);
    socket.on('msg:deleted', onDeleted);
    socket.on('thread:cleared', onCleared);
    socket.on('typing', onTyping);

    return () => {
      socket.off('msg:new', onNewMsg);
      socket.off('msg:read_ack', onReadAck);
      socket.off('msg:deleted', onDeleted);
      socket.off('thread:cleared', onCleared);
      socket.off('typing', onTyping);
    };
  }, [contactUsername, decryptRow, onUnreadCleared, role, socket]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, partnerTyping]);

  const sendEncryptedMessage = useCallback(
    async ({ text = '', msgType = 'text', attachment = null, replyTo = null }) => {
      if (!socket || !threadAesKey) return;
      const msgId = generateId();
      const createdAt = Date.now();
      const payload = {
        text,
        senderName: myDisplayName,
        msgType,
        attachment,
        replyTo,
        sentAt: createdAt,
      };
      const { ciphertext, iv } = await encryptThreadMessage({
        threadAesKey,
        contactUsername,
        senderRole: role,
        msgId,
        payload,
      });

      const optimistic = {
        id: msgId,
        senderRole: role,
        createdAt,
        readAt: null,
        msgType,
        text,
        attachment,
        replyTo,
        integrityOk: true,
      };
      setMessages((prev) => (prev.some((m) => m.id === msgId) ? prev : [...prev, optimistic]));

      socket.emit(
        'msg:send',
        { contactUsername, id: msgId, ciphertext, iv, msgType, createdAt },
        (ack) => {
          if (!ack?.ok) {
            setSyncError(ack?.error || 'Message failed to sync.');
          }
        }
      );
    },
    [contactUsername, myDisplayName, role, socket, threadAesKey]
  );

  function handleDraftChange(e) {
    const val = e.target.value;
    setDraft(val);
    if (socket && connected) {
      socket.emit('typing', { contactUsername, isTyping: val.trim().length > 0 });
      clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => {
        socket.emit('typing', { contactUsername, isTyping: false });
      }, 1500);
    }
  }

  async function handleSend(e) {
    e?.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      setDraft('');
      socket?.emit('typing', { contactUsername, isTyping: false });
      await sendEncryptedMessage({
        text,
        msgType: 'text',
        replyTo: replyTarget
          ? { id: replyTarget.id, preview: replyTarget.text.slice(0, 80) }
          : null,
      });
      setReplyTarget(null);
    } finally {
      setSending(false);
    }
  }

  async function handlePickImage(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file);
      await sendEncryptedMessage({
        text: '',
        msgType: 'image',
        attachment: dataUrl,
      });
    } catch (err) {
      setSyncError(err.message || 'Could not encrypt image.');
    }
  }

  function handleDeleteMessage(messageId) {
    socket?.emit('msg:delete', { contactUsername, messageId });
  }

  const groupedMessages = useMemo(() => {
    let lastDay = '';
    return messages.map((m) => {
      const day = formatDayLabel(m.createdAt);
      const showDay = day !== lastDay;
      lastDay = day;
      return { ...m, showDay, dayLabel: day };
    });
  }, [messages]);

  return (
    <div className="relative flex h-full w-full min-w-0 flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <DuskBackdrop />

      {/* Header */}
      <header className="relative z-20 flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/90 px-3 py-3 md:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-2 pr-1 sm:gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to conversations"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] md:hidden"
            >
              <ArrowLeft className="h-5 w-5" strokeWidth={1.75} />
            </button>
          )}
          <div
            className={`${
              onBack ? 'hidden sm:flex' : 'flex'
            } h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--accent-tint)] text-sm font-semibold text-[var(--accent-glow)]`}
          >
            {(partnerDisplayName || contactUsername).slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-[15px] font-semibold">
                {partnerDisplayName || `@${contactUsername}`}
              </h2>
              <span
                className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                  partnerOnline
                    ? 'bg-[var(--state-success)]'
                    : connected
                    ? 'bg-[var(--text-muted)]'
                    : 'bg-[var(--state-warning)]'
                }`}
                title={partnerOnline ? 'Online' : connected ? 'Away' : 'Reconnecting'}
              />
            </div>
            <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <span className="hidden sm:inline">
                {partnerOnline ? 'Online now' : connected ? 'Synced' : 'Reconnecting...'}
              </span>
              <span className="hidden sm:inline">·</span>
              <button
                type="button"
                onClick={() => setShowFingerprint((v) => !v)}
                className="inline-flex items-center gap-1 whitespace-nowrap font-mono text-[11px] font-medium text-[var(--accent-glow)] hover:underline"
                title="Verify E2EE safety fingerprint"
              >
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span>{safetyFingerprint || 'E2EE'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Circular Call Buttons + Isolated Lock Pill */}
        <div className="flex shrink-0 items-center">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onStartCall('audio')}
              disabled={!connected || callActive}
              aria-label="Start voice call"
              className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-primary)] transition-colors hover:border-[var(--accent-pine)] hover:bg-[var(--accent-tint)] disabled:opacity-40"
            >
              <Phone className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={() => onStartCall('video')}
              disabled={!connected || callActive}
              aria-label="Start video call"
              className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-primary)] transition-colors hover:border-[var(--accent-pine)] hover:bg-[var(--accent-tint)] disabled:opacity-40"
            >
              <Video className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>

          {onLock && (
            <div className="ml-2.5 border-l border-[var(--border-hairline)] pl-2.5 sm:ml-4 sm:pl-4">
              <button
                type="button"
                onClick={onLock}
                aria-label="Lock and return to notes"
                title="Lock immediately (Esc)"
                className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--accent-pine)] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[var(--accent-pine-hover)] sm:px-4"
              >
                <Lock className="h-4 w-4" strokeWidth={1.75} />
                <span className="hidden sm:inline">Lock</span>
              </button>
            </div>
          )}
        </div>

        {showFingerprint && (
          <div className="absolute left-4 top-[calc(100%+6px)] z-30 w-80 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--text-primary)]">
                End-to-End Integrity Check
              </span>
              <button
                type="button"
                onClick={() => setShowFingerprint(false)}
                aria-label="Close verification panel"
                className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 leading-relaxed text-[var(--text-secondary)]">
              Messages in this private channel are encrypted with AES-256-GCM. Compare this
              fingerprint with your partner to confirm zero-MITM integrity.
            </p>
            <div className="mt-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 py-2 text-center font-mono text-sm font-semibold tracking-widest text-[var(--accent-glow)]">
              {safetyFingerprint}
            </div>
          </div>
        )}
      </header>

      {(syncError || callError) && (
        <div
          role="alert"
          className="relative z-10 flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2 text-xs text-[var(--state-danger)]"
        >
          <span>{callError || syncError}</span>
          <button
            type="button"
            onClick={() => {
              setSyncError('');
              onClearCallError?.();
            }}
            className="font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Messages Stream */}
      <div className="relative z-10 flex-1 overflow-y-auto px-4 py-5 md:px-8">
        <div className="mx-auto flex max-w-3xl flex-col space-y-2.5">
          {loading ? (
            <div className="space-y-3 py-6">
              <div className="h-10 w-2/5 animate-pulse rounded-2xl bg-[var(--bg-elevated)]" />
              <div className="ml-auto h-10 w-1/2 animate-pulse rounded-2xl bg-[var(--accent-tint)]" />
              <div className="h-12 w-3/5 animate-pulse rounded-2xl bg-[var(--bg-elevated)]" />
            </div>
          ) : groupedMessages.length === 0 ? (
            <div className="my-auto py-16 text-center">
              <p className="text-sm font-medium text-[var(--text-secondary)]">
                Direct channel ready
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Synced across web and mobile with AES-256-GCM encryption.
              </p>
            </div>
          ) : (
            groupedMessages.map((msg) => {
              const isMine = msg.senderRole === role;
              return (
                <React.Fragment key={msg.id}>
                  {msg.showDay && (
                    <div className="my-3 flex justify-center">
                      <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                        {msg.dayLabel}
                      </span>
                    </div>
                  )}

                  {msg.msgType === 'call_event' ? (
                    <div className="my-1.5 flex justify-center">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-1 font-mono text-[11px] text-[var(--text-secondary)]">
                        <Phone className="h-3 w-3 text-[var(--accent-glow)]" />
                        {msg.text}
                      </span>
                    </div>
                  ) : (
                    <div className={`group flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                      <div className="flex max-w-[82%] items-end gap-1.5 sm:max-w-[70%]">
                        {isMine && (
                          <div className="flex opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={() => handleDeleteMessage(msg.id)}
                              aria-label="Delete message"
                              className="p-1.5 text-[var(--text-muted)] hover:text-[var(--state-danger)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}

                        <div
                          className={`rounded-2xl px-4 py-2.5 text-[15px] leading-[1.5] ${
                            isMine
                              ? 'rounded-br-sm bg-[var(--accent-pine)] text-white'
                              : 'rounded-bl-sm border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                          }`}
                        >
                          {msg.replyTo?.preview && (
                            <div
                              className={`mb-1.5 rounded-lg border-l-2 px-2.5 py-1 text-xs ${
                                isMine
                                  ? 'border-white/60 bg-white/10 text-white/90'
                                  : 'border-[var(--accent-pine)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                              }`}
                            >
                              {msg.replyTo.preview}
                            </div>
                          )}

                          {msg.attachment && (
                            <img
                              src={msg.attachment}
                              alt="Shared encrypted attachment"
                              className="mb-1.5 max-h-72 rounded-xl object-cover"
                            />
                          )}

                          {msg.text && <p className="whitespace-pre-wrap break-words">{msg.text}</p>}

                          <div
                            className={`mt-1 flex items-center justify-end gap-1 font-mono text-[10px] tabular-nums ${
                              isMine ? 'text-white/80' : 'text-[var(--text-muted)]'
                            }`}
                          >
                            <span>{formatMessageTime(msg.createdAt)}</span>
                            {isMine &&
                              (msg.readAt ? (
                                <CheckCheck className="h-3 w-3" />
                              ) : (
                                <Check className="h-3 w-3" />
                              ))}
                          </div>
                        </div>

                        {!isMine && (
                          <button
                            type="button"
                            onClick={() => setReplyTarget(msg)}
                            aria-label="Reply to message"
                            className="p-1.5 text-[var(--text-muted)] opacity-0 transition-opacity hover:text-[var(--text-primary)] focus:opacity-100 group-hover:opacity-100"
                          >
                            <Reply className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </React.Fragment>
              );
            })
          )}

          {partnerTyping && (
            <div className="pt-1 text-xs font-medium text-[var(--accent-glow)]">
              {partnerDisplayName || `@${contactUsername}`} is typing...
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* Rounded Pill Composer */}
      <footer className="relative z-10 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 px-3 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:px-6">
        <div className="mx-auto max-w-3xl">
          {replyTarget && (
            <div className="mb-2 flex items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs">
              <span className="truncate text-[var(--text-secondary)]">
                Replying to: {replyTarget.text || 'Photo'}
              </span>
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                aria-label="Cancel reply"
                className="ml-2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <form onSubmit={handleSend} className="flex items-end gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handlePickImage}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Send encrypted photo"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-pine)] hover:text-[var(--text-primary)]"
            >
              <ImagePlus className="h-5 w-5" strokeWidth={1.75} />
            </button>

            <textarea
              rows={1}
              value={draft}
              onChange={handleDraftChange}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="Type a message..."
              aria-label="Message input"
              className="max-h-32 min-h-[44px] flex-1 resize-none rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-4 py-2.5 text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-pine)] focus:outline-none"
            />

            <button
              type="submit"
              disabled={!draft.trim() || sending}
              aria-label="Send message"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent-pine)] text-white transition-colors hover:bg-[var(--accent-pine-hover)] disabled:opacity-40"
            >
              <Send className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </form>
        </div>
      </footer>
    </div>
  );
}
