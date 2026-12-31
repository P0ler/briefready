# Design

Source: the owner's Stitch project "BriefReady Project Brief Generator" (design system plus four screens), built on 31 December 2026. Tokens live in `app/globals.css`.

## Look

Editorial proof workbench, light mode. Flat layers and 1px hairlines, no shadows or gradients.

| Token | Value |
|---|---|
| Canvas / surface / recessed | `#F4F6F8` / `#FFFFFF` / `#EDF0F3` |
| Outline | `#D4D4D8` |
| Ink (primary) | `#18181B` |
| Muted text | `#52525B` |

Verification states, each with its name: Confirmed `#DCFCE7` / `#006D30`, Unclear `#FEF3C7` / `#9B4500`, Missing `#FFE4E6` / `#BC103B`, Excluded `#E4E4E7` / `#52525B`, Suggested `#CCFBF1` / `#006B63`.

Type: Archivo for headings, Reddit Sans for body, Spline Sans Mono for badges and counts. Corners: 8px panels, 6px controls, pill badges.

## Screens

1. **Landing.** Headline, two actions, proof-desk picture, live demo on a made-up message.
2. **Paste message.** Message box, discipline, "Extract & check quotes"; beside it the list of things that get checked.
3. **Quote-checked brief.** Filter tabs; source message on the left, point cards or the brief on the right.
4. **Follow-up questions.** Answers on the left; reply draft and the client's reply on the right.

Panels stack on narrow screens.

## Rules

Plain English. Never claim the brief is agreed or complete. Keyboard use with visible focus, contrast at least 4.5:1, reduced motion respected.
