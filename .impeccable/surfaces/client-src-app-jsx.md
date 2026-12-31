---
version: 1
slug: "client-src-app-jsx"
primary_target: "client/src/App.jsx"
related_targets: []
---

# WhisperNote — Surface Brief

- **Mode:** Operate
- **Scope:** Whole cross-platform web/PWA & Capacitor app (`client/src/App.jsx`, `NotesDecoy.jsx`, `VaultChat.jsx`, `CallOverlay.jsx`, `PairingSheet.jsx`)
- **Audience & Job:** Two partners texting & calling privately across desktop web and mobile PWA/APK while keeping plausible deniability at rest behind an ordinary personal notes app.

## Direction contract

- **THESIS:** WhisperNote is an everyday Nordic stone-and-pine notebook that silently transforms into an end-to-end encrypted 2-person chat and WebRTC voice/video room the instant the secret unlock phrase is typed in the note search bar—refusing suspicious padlock screens, neon hacker vaults, or cluttered social feeds.
- **OWN-WORLD:** Misty stone canvas (`#F3F5F4`), crisp paper surface (`#FCFDFC`), `1px` hairline dividers (`#D7DFDC`), deep pine accent (`#1D6A64`), Manrope UI type + JetBrains Mono only for safety fingerprints and call timers, zero decorative gradients or drop shadows.
- **STORY:** At rest, anyone sees ordinary notes and normal search filtering. The paired partner types the secret phrase in Search -> the client derives keys via PBKDF2-SHA256, authenticates the room, decrypts messages via AES-256-GCM, and opens live synced chat + voice/video calls; pressing `Esc` or the isolated Lock button wipes memory and snaps immediately back to notes.
- **FIRST VIEWPORT:** Desktop (`1440×900`) opens to a two-pane notebook split (`300px` note list rail with Search/Jump bar + `flex-1` calm note editor); Mobile (`390×844`) opens directly to the single-pane note list/editor with `44px+` touch targets and safe-area padding.
- **FORM:** Nordic Calm Notebook (assigned candidate #4 of 7, raised with hairline seams and isolated destructive/lock control from `digital-design-canon-dark-first-developer-console`), `seed:241e2720fecac6fc`.
- **FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
