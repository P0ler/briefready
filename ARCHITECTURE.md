# Architecture

How the code is laid out. Product rules come from [PRODUCT.md](PRODUCT.md). Data and API shapes are in [docs/CONTRACTS.md](docs/CONTRACTS.md).

## Shape

One Next.js app. The browser holds the project. The server calls the AI and checks its answer. There is no database and no account.

```mermaid
flowchart LR
  subgraph Browser
    UI["features/workspace"]
    Engine["lib/engine"]
    Store["localStorage + JSON file"]
  end
  subgraph Server
    API["/api/analyse and /api/reply"]
    Guards["lib/server: limits, Zod"]
    Adapter["lib/ai"]
    Check["lib/engine: quote check"]
  end
  AI["Groq API"]
  UI <--> Engine
  UI <--> Store
  UI --> API --> Guards --> Adapter --> AI
  AI --> Adapter --> Check --> UI
```

## Folders

```
src/
  app/                  layout, page, api/analyse, api/reply
  features/workspace/   screens, browser state, saved example
  components/ui/        Tag, CopyButton, SourceSheet
  styles/               globals.css
  lib/
    contracts/          Zod schemas and types, shared by browser and server
    ai/                 adapter.ts, groq.ts, prompts.ts
    server/             guards.ts, analyse.ts, reply.ts
    engine/             evidence, create, commands, proposal, propagate,
                        compile, validate, shared, checklists/
    storage/            load, save, export, import
public/                 logo
tests/                  engine/, api/, storage/, fixtures/
```

The route files only call `lib/server`. `lib/engine` is plain functions with no React, network, storage or current time (times and project IDs are passed in).

## Rules the code enforces

1. Every AI point needs a quote found in the source text. Matching ignores differences in spacing and curly versus straight quote marks, nothing else. Without a match the claim is set aside, not turned into a point.
2. A point whose sentence has a hedge word ("might", "maybe", "later", "optional", "if", "not sure", "shayad", "baad mein") is held as tentative with a flag.
3. AI points start pending. Only reviewed, active, confirmed points with a quote appear as agreed.
4. Edited wording is marked as the builder's.
5. A client reply changes nothing until approved. A change made against an older version of the project is refused.
6. State from storage or a file is validated and re-checked. A quote that does not match is removed and its point goes back to tentative.

## Analysis pipeline

1. Check the request: rate limit, body size, non-empty text of at most 5,000 characters.
2. Ask Groq for JSON that fits a schema. Parse with Zod. Retry once if it does not fit. Each call times out after 25 seconds.
3. Stop if the text is not a project request.
4. Verify quotes, add the checklist's questions and apply its rules.
5. Return the `ProjectState`.

There is no second AI check of the points.

## Questions, replies and outputs

- **Rules** (`propagate.ts`): checklist rules become dependencies that activate, deactivate or reopen questions. No AI call. The AI supplies none.
- **Order**: quote-blocking, then effort-shaping, then detail. Checklist impact is fixed; for extra questions the AI proposes it.
- **Client reply** (`proposal.ts`): the model proposes add, revise or withdraw, each with a quote from the reply. Changes without one are dropped. Approved ones are applied together; replaced points are kept as superseded.
- **Outputs** (`compile.ts`): brief, checklist, questions and exclusions from one state.

## Security and privacy

- `GROQ_API_KEY` is read only on the server.
- Client text goes into the prompt as data between random markers, with an instruction not to obey it.
- Text is rendered as plain text. No `dangerouslySetInnerHTML`.
- Request and reply text is not logged.
- Request bodies are size-limited. The per-IP limit is in memory, so it counts per server instance.
- The paste screen says the text is sent to Groq and asks users to remove names and private details.

## Testing

Vitest on the quote check, state and commands, client replies, imported files and the API routes (with `fetch` faked, so no key is needed). The screens have no automated tests.
