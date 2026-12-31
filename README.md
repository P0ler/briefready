<div align="center">

# 📋 BriefReady

### See what your client *actually* agreed to

Paste a vague client message. Get a brief where every agreed point has the client's own words behind it.

![Next.js](https://img.shields.io/badge/Next.js-16-18181B?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-006B63?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Zod](https://img.shields.io/badge/Zod-4-3E67B1?logo=zod&logoColor=white)
![Groq](https://img.shields.io/badge/AI-Groq-9B4500)

[🎬 Demo](#-demo) · [✨ Features](#-what-you-can-do) · [⚡ Quick start](#-quick-start) · [🔁 Flow](#-how-it-works) · [💡 Three ideas](#-three-ideas) · [🏗️ Architecture](#️-architecture) · [🗂️ Files](#️-how-the-files-connect) · [🎨 Theme](#-theme) · [⚠️ Limits](#️-limits)

<img src="docs/assets/quote-check.svg" alt="A client message with each proven phrase highlighted" width="800">

</div>

> [!IMPORTANT]
> **The one rule:** no matching quote, no "Confirmed". The AI only proposes. Plain code checks that the words are really there.

## 🎯 In 30 seconds

| 😵 The problem | ✅ What BriefReady does | 🙋 Who it is for |
| --- | --- | --- |
| "I need a modern website, soon" hides a dozen guesses | Sorts what was said, what is unclear and what is missing | Freelancers, small agencies and student teams, before they name a price |

Built for the **BuildWithBold** hackathon by team **Goated**.

## 🎬 Demo

<div align="center"><img src="docs/assets/demo.gif" alt="BriefReady walking through the built-in example: message, brief, questions and client reply" width="900"></div>

This is the built-in example (a made-up client, no AI call).

## ✨ What you can do

| | Feature | In plain words |
| :-: | --- | --- |
| 🔍 | **Quote check** | Every point shows the client's exact words. No quote, no point. |
| 📝 | **Brief** | An editable brief, deliverables checklist, questions and exclusions, ready to copy. |
| 💬 | **Reply check** | Paste the client's answer and approve each change. |
| ⏳ | **Unsure changes wait** | "Maybe 25,000" is held as a question. The agreed amount stays until the client says yes. |
| 🗂️ | **Projects and clients** | Each project is saved separately. Name the client and filter by client. |
| 📥 | **Import** | Load an exported WhatsApp chat (.txt) or a saved email (.eml) and pick the client's messages. |
| 📤 | **Send questions** | Opens WhatsApp or your email app with the questions filled in. You press send. |

## ⚡ Quick start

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

```bash
npm run dev         # http://localhost:3000
npm test            # engine, storage, contracts and API (AI faked)
npm run lint
npm run typecheck
npm run build       # production build
npm start           # serve the build
```

> [!TIP]
> No key yet? Start the app and press **See an example**. It runs the whole flow on a made-up restaurant message.

## 🔁 How it works

<div align="center"><img src="docs/assets/flow.svg" alt="Paste, check, ask, approve" width="800"></div>

<details>
<summary><b>🔍 See every step, including what happens to a bad quote</b></summary>

```mermaid
flowchart TD
    Z["Import a chat or email file (optional)"] --> A
    A["1. Paste the client's message"] --> B["POST /api/analyse"]
    B --> C["AI proposes points and questions, each with a quote"]
    C --> D{"Is the quote really in the message?"}
    D -- No --> E["Set aside and shown as a warning"]
    D -- Yes --> F["2. Quote-checked brief: you review each point"]
    F --> G["3. Follow-up questions, most urgent first"]
    G --> H["Copy the questions and send them yourself"]
    H --> I["Paste the client's reply"]
    I --> J["POST /api/reply"]
    J --> K["Proposed changes with quotes"]
    K --> L{"Do you approve?"}
    L -- Ticked --> F
    L -- "Client was unsure" --> W["Held as a question until they confirm"]
    W --> I
    L -- Unticked --> M["Nothing changes"]
```

</details>

### 🚦 The five kinds of point

| | Kind | Meaning |
| :-: | --- | --- |
| 🟢 | **Confirmed** | The client clearly asked for it, and the quote is in the message |
| 🟡 | **Unclear** | Vague, hedged ("maybe", "later") or flagged for your check |
| 🔴 | **Missing** | Needed for a price, but the message does not say |
| ⚪ | **Excluded** | The client said they do not want it |
| 🔵 | **Suggested** | An AI idea the client did not ask for |

A point is **agreed** only after *you* accept it. Wording you edit is marked as yours, not the client's.

## 💡 Three ideas

| | Name | In plain words | Code |
| :-: | --- | --- | --- |
| 🔄 | **ClarifyLoop** | Client replies, you see what would change, you tick what to keep. Old points stay in history. | `engine/proposal.ts` |
| 🕸️ | **DecisionGraph** | One answer can switch other questions on, off or back open, without another AI call. | `engine/dependencies.ts` |
| 🛡️ | **ScopeGuard** | Finds what was left out and puts price-blocking questions first. | `engine/gaps.ts`, `engine/scopeguard.ts` |

> [!NOTE]
> DecisionGraph rules currently come from the AI's draft, so many projects have none.

## 🏗️ Architecture

```mermaid
flowchart LR
    subgraph Browser
        UI["Screens<br/>features/workspace"]
        UIKIT["UI parts<br/>components/ui"]
        ENG["Engine<br/>lib/engine"]
        STORE["Storage<br/>lib/storage"]
        LS[("localStorage")]
    end
    subgraph Server
        API["Routes<br/>app/api"]
        SRV["Request handling<br/>lib/server"]
        AI["AI adapter<br/>lib/ai"]
    end
    GROQ["Groq API"]

    UI --> UIKIT
    UI --> ENG
    UI --> STORE --> LS
    UI -- "JSON" --> API --> SRV
    SRV --> AI --> GROQ
    SRV --> ENG
```

**Five rules the design keeps**

- 🤖 **The AI only drafts.** Its output is checked against Zod schemas, then against the message text. It never sets IDs, quote positions or approval.
- 🧱 **The engine is pure.** `lib/engine` has no React, network, storage or clock, so the same code runs in the browser and on the server.
- 📜 **One contract.** `lib/contracts` defines the data model and API shapes used by every layer.
- 🧾 **Changes are commands.** The project is never edited directly; each change adds a revision and a new version.
- 🔐 **The key stays on the server.** The browser never calls the AI provider.

Data model and API shapes: [docs/contracts.md](docs/contracts.md).

## 🗂️ How the files connect

```mermaid
flowchart LR
    PAGE["app/page.tsx"] --> WS["Workspace.tsx"]
    WS --> HOOK["useWorkspace.ts"]
    WS --> LAND["Landing.tsx"]
    WS --> PASTE["PasteView.tsx"]
    WS --> BRIEF["BriefView.tsx"]
    WS --> ASK["QuestionsView.tsx"]
    WS --> PROJ["ProjectsView.tsx"]
    PASTE --> IMP["ImportMessage.tsx"] --> FILES["messageFiles.ts"]
    LAND --> HOME["home/ sections"]
    BRIEF --> POINTS["PointList.tsx"]
    ASK --> REPLY["ReplyPanel.tsx"]
    HOOK --> PERSIST["persistence.ts"] --> STORAGE["lib/storage"]
    HOOK --> EXAMPLE["example.ts"] --> ENGINE["lib/engine"]
    HOOK -- "analyse" --> R1["api/analyse/route.ts"] --> H1["server/analyse.ts"]
    HOOK -- "reply" --> R2["api/reply/route.ts"] --> H2["server/reply.ts"]
    H1 --> GUARD["server/guards.ts"]
    H2 --> GUARD
    H1 --> GROQ["ai/groq.ts"]
    H2 --> GROQ
    GROQ --> PROMPT["ai/prompts.ts"]
    H1 --> ENGINE
    H2 --> PROPOSE["ai/propose.ts and tidy.ts"] --> ENGINE
```

<details>
<summary><b>📁 Open the full folder tree</b></summary>

```text
src/
  app/                     page, layout and the two API routes
  features/workspace/      screens and browser state
    useWorkspace.ts          state and every action the screens can take
    persistence.ts           saved projects, client names, import and export
    ProjectsView.tsx         the projects and clients list
    ImportMessage.tsx        chat and email import
    messageFiles.ts          reads WhatsApp exports and .eml files
    Landing.tsx, home/       the home page and its scroll sections
    selectors.ts             sorts points into the five categories
    example.ts               the made-up saved example
  components/ui/           Tag, CopyButton, SourceSheet (the highlighted message)
  styles/globals.css       theme tokens, components and motion
  lib/
    contracts/             Zod schemas and types shared by all layers
    engine/
      evidence.ts            finds the exact quote in the message
      extraction.ts          checks the AI's draft
      state.ts               builds a project from a checked draft
      gaps.ts, templates/    questions the message did not answer
      scopeguard.ts          question order
      dependencies.ts        conditional rules
      proposal.ts            client replies: propose, validate, apply
      commands.ts            your answers, edits and reviews
      transaction.ts         one change, one revision, one version
      integrity.ts           validates a whole project
      compiler.ts            brief, checklist, questions, exclusions
    ai/                    adapter, Groq client, prompts, reply clean-up
    server/                request checks, rate limit, safe errors
    storage/               localStorage and JSON files
tests/                     Vitest tests and fixtures
```

</details>

## 🎨 Theme

**Home page.** A light page in its own style: a loading screen, a mosaic of shapes, a dark scene of client worries, stacking feature cards and a rotating three-step wheel. Its colours and fonts (Instrument Sans, with Caveat for handwritten notes) live in `src/features/workspace/home/`. Scroll effects are simplified on small screens and when reduced motion is on.

**App screens.** The look is called the **proof workbench**: a light desk where the client's message is the thing being marked up. The controls stay quiet so the highlighted words stand out.

**How it works.** Each category sets three CSS variables: fill, text and underline. A label or highlighted phrase only takes a class such as `cat-confirmed`, so its colours change in one place, `src/styles/globals.css`. Every colour is paired with a written label, so meaning never depends on colour alone.

| Category | Class | Fill | Underline |
|---|---|---|---|
| 🟢 Confirmed | `cat-confirmed` | `#DCFCE7` | `#006D30` |
| 🟡 Unclear | `cat-unclear` | `#FEF3C7` | `#9B4500` |
| 🔴 Missing | `cat-missing` | `#FFE4E6` | `#BC103B` |
| ⚪ Excluded | `cat-excluded` | `#E4E4E7` | `#52525B` |
| 🔵 Suggested | `cat-suggested` | `#CCFBF1` | `#006B63` |

**Surfaces and type**

| Token | Value | Use |
|---|---|---|
| `--canvas` | `#F4F6F8` | Page background |
| `--surface` | `#FFFFFF` | Panels |
| `--low` | `#EDF0F3` | Recessed areas and inputs |
| `--line` | `#D4D4D8` | 1px borders, no shadows |
| `--ink` | `#18181B` | Text and primary buttons |

Fonts: **Archivo** for headings, **Reddit Sans** for body text, **Spline Sans Mono** for labels and counts. Panels have 8px corners and controls 6px.

**Motion.** One moment is animated on purpose: proven phrases are underlined left to right, as if being checked. Screens fade in quickly, and points changed by a reply glow once. All motion turns off when the device asks for reduced motion.

## 🧰 Stack

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (App Router), React 19 |
| Language | TypeScript, strict |
| Styling | Tailwind CSS 4 plus the tokens above |
| Validation | Zod 4 |
| AI | Groq API (`openai/gpt-oss-120b` by default) behind a swappable adapter |
| Storage | Browser localStorage, JSON export and import |
| Tests and checks | Vitest, ESLint, `tsc` |

## 🔒 Privacy

Imported chat and email files are read in your browser; only the text you then submit is sent. Client names and projects stay in your browser.

The message or reply you paste is sent to an external AI provider (Groq). With a reply, the current points and questions are sent too. Remove names and phone numbers first. The app's code does not log request or reply text. localStorage is not encrypted.

## ⚠️ Limits

- Not deployed yet.
- A matching quote only shows that the words exist, not that they were understood correctly. Check the brief before relying on it.
- The AI can miss a point, and the app can miss a follow-up question, such as the deadline for a website.
- The screens do not yet offer removing a point or reopening an answered question.
- The screens have no automated tests, and there are no end-to-end tests.
- The request limit (10 per minute per IP address) is held in memory, so each server instance counts separately.
- The free Groq quota is small, and back-to-back requests can be refused.
- There are no accounts, database or collaboration. Projects stay in one browser unless you save them to a file.
- Import uses files you export yourself. There is no live WhatsApp or Gmail connection.

See also [SUBMISSION.md](SUBMISSION.md), the notes for the hackathon form.

## 🤝 AI assistance

AI tools assisted the build of this project.
