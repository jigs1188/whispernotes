---
name: WhisperNote
description: Twilight Plum & Lavender Feather — stealth dark-first notebook UI unlocking into an E2EE chat and WebRTC call hub.
colors:
  bg-canvas: "#0E0B16"
  bg-surface: "#151121"
  bg-elevated: "#1E182E"
  bg-subtle: "#261F3B"
  border-hairline: "#2D2543"
  text-primary: "#F5F2FB"
  text-secondary: "#ABA2C4"
  text-muted: "#756C91"
  accent-primary: "#7C4DFF"
  accent-primary-hover: "#6B3CF0"
  accent-glow: "#B794F6"
  state-danger: "#E05260"
  state-warning: "#E09F3E"
  state-success: "#34C77B"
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
  md: "12px"
  lg: "16px"
  pill: "9999px"
spacing:
  sm: "8px"
  md: "16px"
components:
  button-primary:
    backgroundColor: "{colors.accent-primary}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.pill}"
    height: "44px"
  input-field:
    backgroundColor: "{colors.bg-elevated}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.md}"
    height: "44px"
---

# Design System: WhisperNote

## Overview
**North Star: "Twilight Plum Notebook"** — Dark-first deep plum (`#0E0B16` / `#151121`) workspace with a subtle dusk mountain horizon, lavender-violet (`#7C4DFF`) accents, and a custom feather icon. Stealth decoy notes at rest; unlocks into multi-thread E2EE chat and WebRTC calls.

## Colors
Deep Plum (`#0E0B16`) rail, Twilight (`#151121`) surface, Elevated (`#1E182E`), Hairline (`#2D2543`), Soft White (`#F5F2FB`), Lavender Muted (`#ABA2C4`), Violet Accent (`#7C4DFF`), plus optional Daylight Stone light theme.

## Typography
Self-hosted `Manrope` + `JetBrains Mono` (`tabular-nums` timestamps, fingerprints, call timers).

## Layout
Desktop: slim left nav rail + note/chat list column + `flex-1` main pane. Mobile: full-height stack with floating `+` FAB, bottom nav tabs in Owner Hub, and `44px` touch targets.

## Elevation & Depth
Tonal dark layering (`#0E0B16` -> `#151121` -> `#1E182E`) with `1px` `#2D2543` borders and soft dusk horizon atmosphere.

## Shapes
`12px–16px` cards/bubbles (`rounded-xl`/`rounded-2xl`), pill primary buttons (`rounded-full`), circular `+` FAB and call dock buttons.

## Components
`44px` minimum buttons and inputs; isolated Lock pill button separated from call/edit actions.

## Do's and Don'ts
- **Do** keep decoy Notes free of any chat/developer/lock affordances at rest.
- **Don't** hardcode colors outside CSS tokens or use emojis as UI icons.
