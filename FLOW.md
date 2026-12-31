# Flow

Planned behaviour. Data names match [ARCHITECTURE.md](ARCHITECTURE.md); screens match [DESIGN.md](DESIGN.md).

## Main flow

```mermaid
flowchart TD
  A["Paste the client's message"] --> B["Pick project type: website, design or video"]
  B --> C["Analyse"]
  C --> D["Review points against the quotes"]
  D --> E["Accept, edit or reject"]
  E --> F["Ask the open questions, most blocking first"]
  F --> G["Copy brief, checklist or questions"]
  G --> H{"Client replied?"}
  H -- yes --> I["Paste the reply"]
  I --> J["Approve or reject each change"]
  J --> K["Rules turn questions on or off"]
  K --> D
  H -- no --> L["Done: saved in this browser"]
```

## Analysis

```mermaid
flowchart TD
  A["Request text"] --> B{"Empty or too long?"}
  B -- yes --> X["Say why, keep the text"]
  B -- no --> C["AI proposes points with quotes"]
  C --> D{"Valid JSON?"}
  D -- no --> R["Retry once"]
  R --> D2{"Valid now?"}
  D2 -- no --> Y["Show error, keep the text"]
  D2 -- yes --> E
  D -- yes --> E["Check every quote"]
  E --> F{"Quote found?"}
  F -- no --> G["Unclear, flagged quote-not-found"]
  F -- yes --> H{"Hedge words?"}
  H -- yes --> I["Unclear, needs review"]
  H -- no --> J["Keep the proposed category"]
  G --> K["Add missing decisions from the checklist"]
  I --> K
  J --> K
  K --> L["Project"]
```

## How a point can change

| From | To | Allowed when |
|---|---|---|
| Unclear | Confirmed | It has a valid quote and the freelancer accepts it |
| Unclear | Excluded | It has a valid quote and the freelancer accepts it |
| Missing | Confirmed | An approved client reply provides a quote |
| Suggested | Confirmed | An approved client reply provides a quote |
| Excluded | Confirmed | An approved client reply provides a quote |
| Confirmed | Excluded | An approved client reply withdraws it |
| Any | Removed from view | The freelancer rejects an AI or checklist point |

The freelancer's own notes stay marked as theirs. They never count as client evidence.

## Client reply (ClarifyLoop)

```mermaid
sequenceDiagram
  actor F as Freelancer
  participant B as Browser
  participant S as Server
  participant M as AI
  F->>B: Paste the reply
  B->>S: project + reply
  S->>M: ask for changes with quotes
  M-->>S: add, revise, remove
  S->>S: drop changes whose quote is not in the reply
  S-->>B: proposed changes
  F->>B: approve or reject each one
  B->>B: apply approved changes, keep history
  B->>B: run question rules, reorder, rebuild outputs
```

## When things go wrong

| Case | What the user sees |
|---|---|
| Nothing pasted | "Paste the client's message first." |
| Message too long | The limit and the current length. Text stays. |
| Message is not a project request | "We couldn't find a project request in this." No invented brief. |
| AI slow or unavailable | "The AI didn't answer. Try again." Text stays. An example is offered, labelled as a saved example. |
| Too many requests | Ask to wait a minute. |
| Instructions hidden in the message | Treated as part of the message. Never followed. |
| Bad JSON file on import | Say it can't be opened. Current project is untouched. |
| Browser storage blocked | The app works for this visit and says it won't be saved. |
