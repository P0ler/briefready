# Design

## Look: proof desk

Chosen 31 December (the owner asked for it to be picked for them). The client's words sit on a paper sheet; BriefReady's reading sits on a deep cobalt desk. Tokens live in `app/globals.css`.

| Role | Value |
|---|---|
| Desk | `oklch(0.33 0.17 268)` |
| Paper | `oklch(0.985 0.004 250)` |
| Ink | `oklch(0.21 0.05 268)` |
| Confirmed, also the main action | `oklch(0.89 0.2 128)` |
| Unclear | `oklch(0.87 0.16 82)` |
| Missing | `oklch(0.76 0.16 28)` |
| Excluded | `oklch(0.8 0.045 290)` |
| Suggested | `oklch(0.85 0.1 225)` |

- Type: Bricolage Grotesque for headings, Instrument Sans for the app's voice, Newsreader for the client's words. The client's words are the only serif.
- Signature: highlighter strokes over the client's words, and a thread from the selected point to its proof.
- Motion: the strokes sweep in one after another when a result appears. Nothing else animates on its own.
- Corners are small (3 to 6px). Shadows are soft and offset. No gradients as decoration.

## What the screen is for

A freelancer has a vague message and a client waiting. In one screen they see what is agreed, what is not, and what to ask next. The proof is always next to the claim.

## Screens

One page with these states.

**1. Paste**
- A large text box, project type (website, design, video), one primary button: "Analyse".
- "Try an example" fills the box with a made-up message, labelled as an example.
- A short line: the text is sent to an AI provider; remove names and phone numbers first.

**2. Analysing**
- Say what is happening: reading, checking quotes. Allow cancel. Keep the pasted text visible.

**3. Review** (the main screen)
- Left: the client's message with quoted words highlighted.
- Right: points grouped as Confirmed, Unclear, Missing, Excluded, Suggested, with a count each.
- Selecting a point highlights its quote; selecting highlighted words selects the point.
- Each point: accept, edit, reject.
- Below or beside: questions to ask, blockers first, each with a copy button.

**4. Brief**
- Brief, deliverables checklist, client questions, exclusions. Editable, with copy buttons.
- Unagreed things read "To be confirmed".

**5. Reply**
- A box for the client's reply, then a list of changes: Added, Revised, Removed.
- Each shows the old value, the new value and the quote, with approve and reject.
- After approving, say which questions were switched on or off.

On a phone, the message and the points stack, and tapping a point shows its quote.

## Components

| Component | Must show |
|---|---|
| Point card | Text, category in words, quote if any, "edited by you", "needs review" |
| Question card | Question, answer options, blocker / effort / detail, on or off |
| Change card | Added, Revised or Removed; before, after, quote |
| Source text | The original message, unchanged, with highlights |
| Copy button | Confirms with "Copied" |

## States to design

Empty, loading, success, error, no quote found, nothing missing, not a project request, storage blocked. Each error says what happened and what to do next. Messages are listed in [FLOW.md](FLOW.md).

## Words

- Plain, short English. "Price quote" for money; "quote" means the client's words.
- Buttons say what they do: "Analyse", "Accept", "Copy brief", "Apply 3 changes".
- Never say the brief is agreed, legally binding or complete.

## Accessibility

- Everything works with a keyboard, with visible focus.
- Category is always written in words, never shown by colour alone.
- Text contrast at least 4.5:1; highlights stay readable.
- Announce when analysis finishes or fails.
- Respect reduced motion.
