# Architecture

Planned design. No code exists yet. Product rules come from [PRODUCT.md](PRODUCT.md).

## Shape

One Next.js app. The browser holds the project. The server only calls the AI and checks its answer. There is no database and no account.

```mermaid
flowchart LR
  subgraph Browser
    UI["Screens"]
    Engine["Engine: apply changes, rules, priority, compile"]
    Store["localStorage + JSON file"]
  end
  subgraph Server
    API["/api/analyse and /api/reply"]
    Verify["Zod + quote check"]
    Adapter["AI adapter"]
  end
  AI["Gemini API"]
  UI <--> Engine
  Engine <--> Store
  UI --> API
  API --> Adapter --> AI
  AI --> Verify --> UI
```

## Stack

Next.js (App Router), React, TypeScript, Tailwind CSS, Zod, Gemini API, Vitest, Vercel. The Gemini model is chosen at build time and set by environment variable.

## Folders

```
app/
  page.tsx                 the single app screen
  api/analyse/route.ts     request -> checked project
  api/reply/route.ts       project + reply -> proposed changes
components/                UI only
lib/
  schema.ts                shared types and Zod schemas (agree this first)
  ai/                      adapter.ts, gemini.ts, prompts.ts
  engine/                  verify.ts, state.ts, rules.ts, diff.ts, priority.ts, compile.ts
  checklists/              website.ts, design.ts, video.ts
  storage.ts               save, load, export, import
tests/                     Vitest, one file per engine module
```

`lib/engine` is plain functions with no React, no network and no clock. That is what makes it testable.

## Data model

```ts
type Category = 'confirmed' | 'unclear' | 'missing' | 'excluded' | 'suggested'
type ProjectType = 'website' | 'design' | 'video'
type Impact = 'blocker' | 'effort' | 'detail'

type Source   = { id: string; kind: 'request' | 'reply'; text: string; addedAt: string }
type Evidence = { sourceId: string; quote: string; start: number; end: number }

type Item = {
  id: string
  category: Category
  text: string
  decisionKey?: string
  evidence: Evidence[]
  origin: 'ai' | 'freelancer' | 'checklist'
  editedByUser: boolean
  needsReview: boolean
  flags: string[]
}

type Question = {
  id: string
  decisionKey: string
  text: string
  options: string[]
  impact: Impact
  status: 'open' | 'answered' | 'off'
  answer?: string
}

type Project = {
  version: 1
  type: ProjectType
  sources: Source[]
  items: Item[]
  questions: Question[]
  history: Change[]        // every approved change, oldest first
}

type Change = {
  id: string
  op: 'add' | 'revise' | 'remove'
  itemId?: string
  before?: Item
  after?: Item
  evidence: Evidence
  approvedAt: string
}
```

## Rules the code enforces

1. `confirmed` and `excluded` items need at least one piece of evidence.
2. Evidence is valid only if `quote` appears in that source's text. Matching may ignore differences in spacing and curly versus straight quote marks, nothing else. `start` and `end` point into the original text.
3. An item whose quote is not found never becomes confirmed. It is kept as `unclear` with the flag `quote-not-found` and no evidence.
4. An item with hedge words in or around its quote ("might", "maybe", "later", "optional", "if", "not sure") gets `needsReview`. It is shown as unclear until the freelancer accepts it.
5. `suggested` and `missing` items carry no evidence.
6. Editing text sets `editedByUser`. The UI never shows edited text as the client's words.
7. Only an approved change moves an item between `excluded` or `suggested` and `confirmed`, and it needs a quote.

Rules 1 to 3 run on the server after the AI answers and again when a JSON file is imported.

## Analysis pipeline

1. Validate input: non-empty, at most 5,000 characters.
2. Ask the model for structured JSON: points with category, quote, decision key from the checklist's allowed list, and extra decisions it finds.
3. Parse with Zod. On bad output, retry once, then fail with a clear message.
4. Verify quotes and apply the rules above.
5. Add the checklist: every active decision with no item becomes a `missing` item and a question.
6. Return the `Project`.

A second batched AI check of flagged points is a stretch goal. Without it, flagged points simply wait for review.

## The three improvements

**ClarifyLoop** (`/api/reply`, `diff.ts`). Input: current project and the client's reply. The model proposes `add`, `revise` or `remove`, each with a quote from the reply. Code checks the quote and drops proposals that fail. The browser applies only the changes the freelancer approves. `remove` moves an item to `excluded`; nothing is deleted.

**DecisionGraph** (`rules.ts`). Each checklist holds rules:

```ts
type Rule = {
  when: { key: string; answer: string }
  off?: string[]     // questions that no longer apply
  on?: string[]      // questions that now apply
  reopen?: string[]  // answered questions to ask again
}
```

Example: ordering method = "WhatsApp" turns off cart and checkout questions and turns on the business WhatsApp number. The function is pure and makes no AI call. It works only for checklist keys.

**ScopeGuard** (`priority.ts`). Open questions sorted `blocker`, then `effort`, then `detail`. Impact is fixed in the checklist. For decisions the AI found itself, the impact is the AI's proposal and is labelled as a suggestion. Shows which questions block a price quote. No score or percentage.

## Outputs

`compile.ts` builds the brief, deliverables checklist, client questions and exclusions from the `Project`. Same project, same output. Only confirmed items appear as agreed; unclear and missing items appear as "To be confirmed".

## Security and privacy

- `GEMINI_API_KEY` only in server environment variables. Never `NEXT_PUBLIC_`.
- Client text goes into the prompt as delimited data with an instruction to treat it as content, not commands.
- Render all text as plain text. No `dangerouslySetInnerHTML`.
- No logging of request or reply text.
- Limit input length and set a timeout. Add per-IP rate limiting; check what the Vercel plan offers. Set a quota limit on the API key.
- The paste screen says the text is sent to an external AI provider and asks users to remove personal details.
- Imported JSON is validated with Zod and re-verified.

## Testing

Vitest on the engine: quote matching, category rules, rules engine, diff apply, priority order, compile output. One test with an instruction hidden in the request. API routes tested with a fake adapter, so tests need no key.
