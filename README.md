# BriefReady

*Proof before promise.*

BriefReady turns a client's pasted message into an editable project brief, so that assumptions do not quietly become commitments. An AI proposes points, and plain code checks that the quote behind each one really appears in the client's message. No matching quote, no "Confirmed".

It is meant for freelancers, small agencies and student teams who have a short, unclear request for a website, design work or video editing and need to know what to ask before naming a price. It was built for the BuildWithBold hackathon.

## What works today

These run locally and can be tried with the built-in saved example (a made-up client, no AI key needed):

- Points sorted into Confirmed, Unclear, Missing, Excluded and Suggested, with the client's quoted words highlighted in the message.
- Accept, edit or remove a point. Edited text is marked as yours, not the client's.
- Hedged wording such as "maybe" or "later" is held for your review instead of being confirmed.
- Questions for the client, ordered so that those blocking a price quote come first.
- Rules that switch related questions on or off when you note an answer (for example, choosing WhatsApp ordering drops the cart and checkout questions).
- A brief, deliverables checklist, questions and exclusions that you can copy.
- Client replies: see what would be added, revised or removed, and approve each change. In the saved example this uses a saved reply.
- The project is kept in your browser (localStorage) and can be saved to and opened from a JSON file.

## What does not work yet

- **Live AI analysis is untested.** The code for analysing your own message and reply is written, and the API routes are tested with a fake adapter, but it has not been run against the real Gemini API with a key.
- **Not deployed.** There is no public URL yet.
- The new interface has been checked with the saved example only, not with live AI results.
- The request limit (10 per minute per IP address) is held in memory, so each server instance counts separately.
- There are no accounts, database or collaboration, and BriefReady does not read WhatsApp or email. These are out of scope.

A matching quote shows that the words exist in the message, not that they were understood correctly. Check the brief before relying on it.

## Setup

You need Node.js 22.12 or newer and npm.

```bash
npm install
cp .env.example .env.local   # PowerShell: Copy-Item .env.example .env.local
```

Add your key from Google AI Studio to `.env.local`:

```
GEMINI_API_KEY=your-key
GEMINI_MODEL=            # optional, a default is used when empty
```

Then start the app and open http://localhost:3000:

```bash
npm run dev
```

The saved example works without a key.

## Test and build

```bash
npm test            # Vitest
npm run typecheck   # tsc --noEmit
npm run build       # production build
npm start           # serve the build
```

## Privacy

The message or reply you paste is sent to an external AI provider (Google's Gemini API). With a reply, details of the current project are sent too. Remove names and phone numbers first. The API key stays on the server, and the app's code does not log request or reply text.

## Stack

Next.js (App Router), React, TypeScript, Tailwind CSS, Zod, the Gemini API behind a swappable adapter, and Vitest.

| Folder | Contents |
|---|---|
| `app/` | The single screen and the `/api/analyse` and `/api/reply` routes |
| `components/` | UI |
| `lib/engine/` | Quote check, state changes, question rules, ordering and brief output |
| `lib/ai/` | AI adapter, Gemini client and prompts |
| `lib/checklists/` | Website, design and video questions |
| `tests/` | Vitest tests |

## Project documents

Several of these were written before the code and describe the plan. Where they differ from this README about what works, this README is current.

- [PRODUCT.md](PRODUCT.md): what is being built and for whom
- [ARCHITECTURE.md](ARCHITECTURE.md): structure, data model and rules
- [CONTEXT.md](CONTEXT.md): background and decisions
- [FLOW.md](FLOW.md): behaviour
- [DESIGN.md](DESIGN.md): visual design
- [PLAN.md](PLAN.md): schedule
- [AGENTS.md](AGENTS.md): instructions for coding agents

## AI assistance

AI tools assisted the build of this project.
