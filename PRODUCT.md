# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

React 19 + Vite + Tailwind CSS v4 (PWA + Capacitor Android wrapper) on the frontend; Node.js + Express + Socket.IO + SQLite (`node:sqlite` / `better-sqlite3`) on the backend; Web Crypto API (PBKDF2-SHA256 + AES-256-GCM) for client-side end-to-end encryption; WebRTC for 1-on-1 voice and video calls.

## Users

Two partners (User A on desktop/laptop web browser, User B on mobile PWA/Android app or web browser) who want a fast, minimal, synchronized private chat and voice/video calling space that cannot be discovered by anyone else picking up their phone or glancing at their screen.

## Product Purpose

WhisperNote is a dual-layer private communication tool disguised as a clean personal notebook. At rest, it behaves like an ordinary minimal notes app. Typing the shared secret unlock word/passphrase opens the hidden, end-to-end encrypted 1-on-1 chat and voice/video calling space, synchronized in real time between web and mobile.

## Positioning

Unlike standard messengers (which reveal chat lists, contact names, and call logs as soon as the app opens) or heavy social platforms, WhisperNote hides the entire messenger behind a functional everyday Notes workspace. The server only ever relays and stores AES-256-GCM ciphertext—never plaintext messages or the unlock passphrase.

## Operating Context

- **Covert entry**: Opens directly to a real, usable Notes workspace (create, edit, search, pin notes). Typing the secret unlock phrase in the note search/quick-jump input (or covert trigger) silently verifies and derives the encryption key to reveal the private vault.
- **Cross-device sync**: Partner A sends a message from desktop Web; Partner B receives it immediately on Mobile (PWA or Capacitor Android APK) or Web, and vice versa, with full encrypted history sync on reconnect.
- **Instant lock / panic exit**: A single tap/shortcut (`Esc` or Lock icon) or inactivity timeout clears decrypted messages and keys from memory and snaps straight back to the Notes workspace.

## Capabilities and Constraints

- **End-to-End Encryption & Integrity**: PBKDF2-SHA256 derives the room encryption key and authentication verifier from the shared passphrase + room salt; every message is encrypted client-side with AES-256-GCM (authenticated encryption ensuring confidentiality and integrity).
- **Real-time Sync**: Socket.IO rooms + SQLite ciphertext persistence for instant delivery, typing indicators, read receipts, and offline-reconnect history sync across Web and Mobile.
- **Voice & Video Calls**: Peer-to-peer WebRTC audio/video calling with Socket.IO signaling (offer, answer, ICE candidates, call ring, accept, decline, hangup, mic mute, camera switch).
- **Stealth & Privacy**: No "Secret Chat" branding on the decoy screen, generic browser `<title>` ("Notes — WhisperNote"), generic incoming-call alert option when locked, and zero plaintext stored in `localStorage` or on the server.
- **Installable PWA + Mobile Wrapper**: Web manifest + service worker for iOS/Android home-screen installation, plus Capacitor configuration for building a native Android APK.

## Product Principles

1. **Plausible deniability first**: The decoy Notes surface must look and work like a genuine, calm daily notebook—never a locked vault door or suspicious login screen.
2. **Zero-knowledge server**: All message encryption, decryption, and integrity verification happen on-device via Web Crypto; the backend is a blind ciphertext & WebRTC signaling relay.
3. **One codebase, instant sync**: Web browser, mobile PWA, and Android wrapper share the same UI, cryptographic protocol, and real-time sync engine.
4. **Minimal & fast**: Two-person focus—no feeds, no public profiles, no bloat, instant transition from note to conversation and call.

## Accessibility & Inclusion

- WCAG AA contrast (4.5:1+ for body text), full keyboard navigation (`Tab`, `Enter`, `Esc` to panic-lock), visible focus outlines, accessible labels on all icon-only call/lock/send controls, and `prefers-reduced-motion` support.
