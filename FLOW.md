# Flow

What the app does. Data names match [docs/CONTRACTS.md](docs/CONTRACTS.md); screens match [DESIGN.md](DESIGN.md).

## Main flow

```mermaid
flowchart TD
  A["Paste the client's message"] --> C["Extract and check quotes"]
  C --> D["Review points against the quotes"]
  D --> E["Accept, mark confirmed, edit or remove"]
  E --> F["Answer or send the open questions, most blocking first"]
  F --> G["Copy brief, checklist or questions"]
  G --> H{"Client replied?"}
  H -- yes --> I["Paste the reply"]
  I --> J["Tick the changes to apply"]
  J --> K["Rules turn questions on, off or back open"]
  K --> D
  H -- no --> L["Saved in this browser"]
```

The AI picks the project type: website, design or video.

## Analysis

```mermaid
flowchart TD
  A["Request text"] --> B{"Empty or too long?"}
  B -- yes --> X["Say why, keep the text"]
  B -- no --> C["AI proposes points with quotes"]
  C --> D{"Fits the schema?"}
  D -- no --> R["Retry once, then show an error"]
  D -- yes --> P{"A project request?"}
  P -- no --> Y["Say none was found"]
  P -- yes --> F{"Quote found?"}
  F -- no --> G["Set aside"]
  F -- yes --> H{"Hedge words?"}
  H -- yes --> I["Unclear, flagged"]
  H -- no --> J["Keep the proposed commitment"]
  I --> K["Add checklist questions, apply rules"]
  J --> K
  K --> L["Project, every point pending"]
```

## How a point can change

| Change | Allowed when |
|---|---|
| Pending to reviewed | The freelancer accepts it. "Accept quoted" skips flagged points |
| Unclear to Confirmed | It has a quote and the freelancer presses "Mark confirmed", or an approved reply replaces it |
| Missing or suggested to a client point | An approved client reply provides a quote |
| Excluded to Confirmed | An approved client reply provides a quote |
| Confirmed to Excluded | An approved client reply withdraws it |
| Any point to removed | The freelancer removes it. It is kept as superseded |

An accepted suggestion appears in the brief as "My additions". Answered questions without a quote appear as "My notes". Neither counts as agreed by the client.

## Client reply

```mermaid
sequenceDiagram
  actor F as Freelancer
  participant B as Browser
  participant S as Server
  participant M as AI
  F->>B: Paste the reply
  B->>S: project + reply
  S->>M: points, questions and reply
  M-->>S: add, revise, withdraw with quotes
  S->>S: set aside changes whose quote is not in the reply
  S-->>B: change proposal
  F->>B: tick what to apply
  B->>B: apply together, record a revision
  B->>B: run question rules, rebuild outputs
```

## When things go wrong

| Case | What the user sees |
|---|---|
| Nothing pasted | "Paste the client's message first." |
| Message too long | The box stops at 5,000 characters; the server also refuses longer text |
| Not a project request | "We couldn't find a project request in this." No invented brief |
| AI slow, unavailable or unusable | A short message. The text stays. The paste screen also offers the saved example |
| Too many requests | Asked to wait a minute |
| Cancelled | "Request cancelled. Your text is still here." |
| Instructions hidden in the message | Sent as data, with an instruction not to obey them. Quote and review rules still apply |
| Bad JSON file on import | Says it cannot be read. The current project is unchanged |
| Browser storage blocked | Says the project was not saved and offers "Save file" |
