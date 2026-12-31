# Context

What someone new to this repository needs to know. Updated Thursday 31 December 2026.

## The project

BriefReady turns a vague client message into an editable project brief. A point is Confirmed only when the client's exact words back it. Details are in [PRODUCT.md](PRODUCT.md).

## The hackathon

- BuildWithBold Hackathon, team Goated, UPES.
- Round 1 (the plan) is done and the team got through.
- Round 2 is the build and is now the final round. It opened 31 December 2026 at 10:00 AM and closes **Saturday 2 January 2027 at 10:00 AM IST**.
- Only the team leader submits, once. The team name must match Round 1 exactly.
- Judges score what runs. Anything they cannot open, run or check does not count.

The submission asks for:

1. A live, working product anyone can open
2. A public source repository
3. An updated project PDF on Google Drive, "Anyone with the link" as Viewer
4. A list of finished, working features
5. Technology and implementation details
6. What changed from the Round 1 proposal, and why
7. What does not work yet

## Where things stand

- App built and running locally: paste, quote check, review, brief, questions, client reply and question rules. The saved example works end to end; live Groq analysis works locally with made-up website, design and video messages. Pushed to GitHub; not deployed yet.
- Project documents written: PRODUCT, ARCHITECTURE, FLOW, DESIGN, PLAN, AGENTS.
- Visual look: the Stitch "proof workbench" design (see DESIGN.md).
- Not yet set up: Vercel project.

## Decisions

| Date | Decision | Why |
|---|---|---|
| 31 Dec | Build the core and all three improvements | Matches the Round 1 proposal |
| 31 Dec | Keep the Round 1 stack | No database or accounts to set up |
| 31 Dec | Support website, design and video requests | Freelancers in all three paste requests |
| 31 Dec | The browser holds the project; the server is stateless | Less to build, less client data kept |

## Open questions

- Is `openai/gpt-oss-120b` accurate enough on real messages?
- What rate limiting does the Vercel plan allow?
- What is the public URL?
- Which visual look?

## Care needed

- This repository is public. The Round 1 PDFs and slides in the folder stay uncommitted, because some name interview participants.
- Round 1 tests measured general AI models on made-up requests. They are not results for BriefReady.

## Words we use

| Word | Meaning |
|---|---|
| Request | The message the client sent |
| Reply | A later message from the client |
| Brief | The editable summary of the project |
| Quote | The client's exact words. A money estimate is always "price quote" |
| Confirmed | Stated by the client, with a quote |
| Unclear | Mentioned but vague, hedged or unverified |
| Missing | Needed, and not yet decided |
| Excluded | Ruled out or put off by the client |
| Suggested | Our advice, not a client commitment |
| Decision | One thing that has to be settled, with one question |
