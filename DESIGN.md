# Design

Source: the owner's chosen Stitch screens (Start, Workspace, Loading, Phone), matched from a screenshot on 31 December 2026. Tokens live in `app/globals.css`.

## Look

Light, calm and editorial. A warm off-white page with a soft lavender-to-mint wash from the left, white panels, ink-black actions.

| Token | Value |
|---|---|
| Page | `#FAF9F6` |
| Surface | `#FFFFFF` |
| Subtle surface | `#F5F5F3` |
| Border | `#E7E5E4` |
| Ink (text, primary button) | `#18181B` |
| Muted text | `#57534E` |
| Accent (brand dot, open-question count) | `#C2410C` |

| Category | Background | Text |
|---|---|---|
| Confirmed | `#DFF3E7` | `#14532D` |
| Unclear | `#FEF3C7` | `#92400E` |
| Missing | `#FDE2E4` | `#991B1B` |
| Excluded | `#EDEDEF` | `#3F3F46` |
| Suggested | `#E0F2FE` | `#075985` |

The category name is always written; colour is never the only signal.

## Type

- Newsreader: page and panel headings.
- Plus Jakarta Sans: everything else.
- JetBrains Mono: counts and character numbers.

## Shape

Panels 10px corners, controls 6px, hairline borders, a very soft shadow on panels only.

## Screens

**Start.** Header with the brand and "Open file". One centred panel, about 44rem: title, message box, project type, "Analyse", "Try an example", privacy note.

**Workspace.** Header with brand, project kind, "Save file", "New message". A strip of category counts that filter. Left (45%): the client's message with marked quotes and a one-line hint. Right (55%): tabs for Points, Questions, Brief and Client reply. Points are compact ruled rows with the quote underneath.

**Loading.** The message stays visible on the left; placeholder rows on the right with "Checking quotes…" and Cancel.

**Phone.** Counts, message and tabs stack. No sideways scrolling.

## Words

- Plain, short English. "Price quote" for money; "quote" means the client's words.
- Buttons say what they do.
- Never say the brief is agreed, legally binding or complete.

## Accessibility

Keyboard use with visible focus, text contrast at least 4.5:1, reduced motion respected.
