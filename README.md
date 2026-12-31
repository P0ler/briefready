# BriefReady

*Proof before promise.*

BriefReady turns a client's pasted message into an editable project brief, so that assumptions do not quietly become commitments. An AI proposes points, and plain code checks that the quote behind each one really appears in the client's message. No matching quote, no "Confirmed".

It is meant for freelancers, small agencies and student teams who have a short, unclear request for a website, design work or video editing and need to know what to ask before naming a price. It was built for the BuildWithBold hackathon.

## What it does

It runs locally. The built-in saved example (a made-up client) needs no AI key.

- Shows points as Confirmed, Unclear, Missing, Excluded or Suggested, with the client's quoted words highlighted in the message. A claim with no matching quote is set aside.
- Lets you accept, edit, mark confirmed or remove a point. A point counts as agreed only after you have accepted it. Edited text is marked as yours, not the client's.
- Holds hedged wording such as "maybe" or "later" as Unclear.
- Orders questions so that those blocking a price quote come first. An answer you note stays your note, not the client's confirmation.
- Switches related questions on, off or back open from an answer, using fixed checklist rules (for example, choosing WhatsApp ordering drops the cart and checkout questions).
- Builds a brief, deliverables checklist, client questions and exclusions that you can copy.
- Reads a client reply and shows each proposed change for you to approve. In the saved example this uses a saved reply.
- Keeps the project in your browser (localStorage). You can save it to a JSON file and open it again; quotes are checked again when it loads.

## Limits

- **Not deployed.** There is no public URL yet.
- The AI provider is Groq. The original plan named Gemini.
- There is no second AI check of whether a point was understood correctly. A matching quote only shows that the words exist. Check the brief before relying on it.
- The AI does not create question rules. They come from the fixed checklists.
- Live AI analysis can miss a point.
- The screens have no automated tests, and there are no end-to-end tests.
- The request limit (10 per minute per IP address) is held in memory, so each server instance counts separately.
- Project files saved by the earlier version of the app do not open.
- There are no accounts, database or collaboration, and BriefReady does not read WhatsApp or email. These are out of scope.

## Setup

You need Node.js 22.12 or newer and npm.

```bash
npm install
cp .env.example .env.local   # PowerShell: Copy-Item .env.example .env.local
```

Add your key from the Groq console (console.groq.com) to `.env.local`:

```
GROQ_API_KEY=your-key
GROQ_MODEL=              # optional, a default is used when empty
```

Then start the app and open http://localhost:3000:

```bash
npm run dev
```

## Test and build

```bash
npm test            # Vitest: engine, API routes (AI faked) and project files
npm run typecheck   # tsc --noEmit
npm run build       # production build
npm start           # serve the build
```

## Privacy

The message or reply you paste is sent to an external AI provider (Groq's API). With a reply, the current points and questions are sent too. Remove names and phone numbers first. The API key stays on the server, and the app's code does not log request or reply text.

## Stack

Next.js (App Router), React, TypeScript, Tailwind CSS, Zod, the Groq API behind an adapter, and Vitest.

| Folder | Contents |
|---|---|
| `src/app/` | The page and the `/api/analyse` and `/api/reply` routes |
| `src/features/workspace/` | The screens and browser state |
| `src/components/ui/` | Small shared UI parts |
| `src/styles/` | Global styles and design tokens |
| `src/lib/contracts/` | Shared Zod schemas and types |
| `src/lib/engine/` | Quote check, state changes, question rules, checklists and brief output |
| `src/lib/ai/` | AI adapter, Groq client and prompts |
| `src/lib/server/` | Request handling and limits |
| `src/lib/storage/` | Browser storage and JSON files |
| `tests/` | Vitest tests and fixtures |

## Project documents

- [docs/CONTRACTS.md](docs/CONTRACTS.md): data model, API and design choices
- [PRODUCT.md](PRODUCT.md): what is being built and for whom
- [ARCHITECTURE.md](ARCHITECTURE.md): structure and rules
- [CONTEXT.md](CONTEXT.md): background and decisions
- [FLOW.md](FLOW.md): behaviour
- [DESIGN.md](DESIGN.md): visual design
- [PLAN.md](PLAN.md): schedule
- [SUBMISSION.md](SUBMISSION.md): notes for the hackathon form
- [AGENTS.md](AGENTS.md): instructions for coding agents

## AI assistance

AI tools assisted the build of this project.
