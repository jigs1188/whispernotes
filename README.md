# WhisperNote — Private Hub

Closed, single-owner encrypted chat and WebRTC voice/video calling disguised as an ordinary personal notebook.

## Security & Access Model

- **Single Receiver / Developer Hub**: Only **one** Developer/Owner account exists. Nobody can register or create spaces on a public URL.
- **Invite-Only Contact Provisioning**: You assign each person a unique username and passkey from your **Developer Console**. Each contact can **only** message and call **you**—they can never see, discover, or message other contacts.
- **Zero-Knowledge Dual-Key E2EE**:
  - Every contact thread gets a random 256-bit `threadKey` (`AES-256-GCM`).
  - `threadKey` is encrypted twice client-side: once with her passkey (`wrappedKeyContact`) and once with your Developer Master Key (`wrappedKeyDev`).
  - **Password Reset Without Data Loss**: When you reset someone's passkey in the Developer Console, your browser unwraps `threadKey` using your Master Key and re-wraps it with her new passkey—revoking her old sessions immediately while keeping 100% of message history readable.
- **Stealth Decoy UI**: At rest, the app behaves like a real personal notebook. Typing your secret passkey in **Search notes...** and pressing `Enter` silently unlocks your account; `Esc`, **Lock**, or inactivity timeout wipes keys and returns to Notes.

## Quick Start & Hosting

1. Copy `.env.example` to `.env` (or configure env vars on Render / Railway / Fly.io):
   - `SERVER_SECRET`: random 32+ char string
   - `OWNER_SETUP_KEY`: one-time secret required to claim the single Developer account on first boot
2. Build and start:
   ```bash
   npm run install:all
   npm run build
   npm start
   ```
3. **Claim Your Developer Account (once)**:
   - Open your hosted URL -> **Preferences** -> **First-time server setup? Initialize Owner** -> enter `OWNER_SETUP_KEY`, your Developer ID, Display Name, and Master Passkey.
4. **Provision & Share**:
   - Open **Developer Console** -> **Assign New Username** -> copy the Web URL + Username + Passkey to share with her.
   - She can use the **Web App**, install the **Mobile PWA** (`Add to Home Screen`), or download **`Notes.apk`** directly from **Preferences -> Mobile App** if hosted at `server/downloads/notes-app.apk`.

## Building `Notes.apk` (Android)

Bake your hosted HTTPS URL into the APK so she never has to type a server URL:

```bash
VITE_PUBLIC_SERVER_URL=https://your-app.onrender.com npm run build
cd client && npx cap sync android
cd android && ./gradlew assembleDebug
cp app/build/outputs/apk/debug/app-debug.apk ../../server/downloads/notes-app.apk
```

A GitHub Actions workflow is also included at `.github/workflows/android-apk.yml`.

## Tests

```bash
npm test
```
