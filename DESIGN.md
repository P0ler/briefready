# Design

Source: the owner's Stitch project "BriefReady Project Brief Generator" (design system plus four screens), built on 31 December 2026. Tokens live in `src/styles/globals.css`.

## Look

Editorial proof workbench, light mode. Flat layers and 1px hairlines, no shadows or gradients.

| Token | Value |
|---|---|
| Canvas / surface / recessed | `#F4F6F8` / `#FFFFFF` / `#EDF0F3` |
| Outline | `#D4D4D8` |
| Ink (primary) | `#18181B` |
| Muted text | `#52525B` |

Verification states, each with its name: Confirmed `#DCFCE7` / `#006D30`, Unclear `#FEF3C7` / `#9B4500`, Missing `#FFE4E6` / `#BC103B`, Excluded `#E4E4E7` / `#52525B`, Suggested `#CCFBF1` / `#006B63`.

Type: Archivo for headings, Reddit Sans for body, Spline Sans Mono for badges and counts. Corners: 8px panels, 6px controls. Category labels are sentence case. The landing picture is the made-up message run through the real quote check, not an illustration. A pending point can show Confirmed with the note "Needs your check".

## Screens

1. **Landing.** Headline, two actions, the made-up message with highlights, and the points from it.
2. **Paste message.** Message box, character count, note that the text goes to Groq, "Load sample" and "Extract and check quotes".
3. **Quote-checked brief.** Points and Brief tabs, category filter; source messages on the left, point cards or the brief on the right.
4. **Follow-up questions.** Answers on the left; reply draft and the client's reply on the right.

Panels stack on narrow screens.

## Motion

- One authored moment, the quote check: proven phrases are inked left to right in reading order (under 1.2s in total).
- Step and tab changes: 180ms fade and 6px rise. Point cards arrive in a short stagger, capped at 270ms.
- A point changed by a client reply glows teal once. Buttons press to 98%.
- Easing `cubic-bezier(.2, 0, 0, 1)`. Nothing on screen loops. All off with reduced motion.

## Rules

Plain English. Never claim the brief is agreed or complete. Keyboard use with visible focus, contrast at least 4.5:1, reduced motion respected.
