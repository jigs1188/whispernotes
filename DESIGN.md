---
name: WhisperNote
description: Nordic Calm Notebook — decoy notes app unlocking into an E2EE 2-person chat and WebRTC call hub.
colors:
  bg-canvas: "#F3F5F4"
  bg-surface: "#FCFDFC"
  bg-subtle: "#E7ECEA"
  border-hairline: "#D7DFDC"
  text-primary: "#16201F"
  text-secondary: "#4C5D5A"
  text-muted: "#6E7F7C"
  accent-pine: "#1D6A64"
  accent-pine-hover: "#15544F"
  accent-tint: "#E1F0EE"
  state-danger: "#B83B3B"
  state-warning: "#B07219"
  state-success: "#247A4B"
typography:
  title:
    fontFamily: "Manrope, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.02em"
  body:
    fontFamily: "Manrope, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.55
  mono:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "0.75rem"
    fontWeight: 500
rounded:
  md: "8px"
  lg: "12px"
spacing:
  sm: "8px"
  md: "16px"
components:
  button-primary:
    backgroundColor: "{colors.accent-pine}"
    textColor: "{colors.bg-surface}"
    rounded: "{rounded.md}"
    height: "44px"
  input-field:
    backgroundColor: "{colors.bg-surface}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.md}"
    height: "44px"
---

# Design System: WhisperNote

## Overview
**North Star: "Nordic Calm Notebook"** — Everyday notebook at rest; passphrase-unlocked E2EE chat and call hub.

## Colors
Deep Pine (`#1D6A64`) accent over Misty Stone (`#F3F5F4`), Crisp Paper (`#FCFDFC`), Sea Sage (`#E7ECEA`), `1px` borders (`#D7DFDC`), and Pine Slate Ink (`#16201F`, `#4C5D5A`, `#6E7F7C`).

## Typography
Self-hosted `Manrope` + `JetBrains Mono` (`tabular-nums` fingerprints, timestamps, call timers).

## Layout
Desktop: `300px–320px` sidebar + `flex-1` main pane (`1px` seams). Mobile: single-pane stack, `44px` touch targets, `env(safe-area-inset-bottom)`.

## Elevation & Depth
Flat-by-default: zero drop shadows; `1px` borders and tonal layers.

## Shapes
`8px` controls (`rounded-lg`), `12px` overlays (`rounded-xl`), `16px` chat bubbles (`rounded-2xl`).

## Components
`44px` buttons and inputs; Lock and delete actions isolated behind a vertical hairline divider.

## Do's and Don'ts
- **Do** keep decoy text notebook-oriented, use CSS tokens, and honor `prefers-reduced-motion`.
- **Don't** use gradients, glass blur, eyebrow kickers, decoy padlocks, or emoji icons.
