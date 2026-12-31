# Design

## Look: sumi, nothing extra

The owner asked for Japanese and manga themed, minimal, monochrome, and rejected earlier attempts as generic. Tokens live in `app/globals.css`.

- White, black ink `#141414`, two greys, one hairline. No other colour, no shadows, no ornament, no illustrations.
- Type: Shippori Mincho for the headline and the client's words, Zen Kaku Gothic New elsewhere. Weights 400 and 500.
- Japanese details that carry meaning only: emphasis dots for unclear words, corner brackets around quotes, ruled writing paper for typing.
- Marks: confirmed underlined, unclear dotted above, excluded struck through, unproven grey.
- One primary button per screen. Row actions appear on hover or focus.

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
- The client's message across the top, very large. Pointing at a phrase names the point it proves.
- The spectrum bar with a count for each category.
- Below: points as tiles, with accept, edit and remove. The dock switches to questions, brief and client reply.

**4. Brief**
- Brief, deliverables checklist, client questions, exclusions. Editable, with copy buttons.
- Unagreed things read "To be confirmed".

**5. Reply**
- A box for the client's reply, then a list of changes: Added, Revised, Removed.
- Each shows the old value, the new value and the quote, with approve and reject.
- After approving, say which questions were switched on or off.

On a phone everything stacks, and tapping a phrase names its point.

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
- Category is always written in words; there is no colour to rely on.
- Text contrast at least 4.5:1; highlights stay readable.
- Announce when analysis finishes or fails.
- Respect reduced motion.
