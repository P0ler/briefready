# BriefReady submission

Notes for the form. List a feature as finished only after it works on the live URL. There is no live URL yet.

## Built features

In the code, to be checked in a browser and on the live URL before submitting:

- Points labelled Confirmed, Unclear, Missing, Excluded or Suggested, with the client's quotes highlighted.
- Accept, edit, mark confirmed and remove.
- Brief, deliverables checklist, client questions and exclusions, with copy.
- Questions ordered by effect on the price quote; answers switch related questions on, off or back open.
- Client reply shown as changes to approve.
- Browser storage, and saving and opening a JSON project file.
- A saved made-up example that needs no AI.

## Technology

- Next.js 16, React, TypeScript and Tailwind CSS
- Zod contracts shared by browser and server
- A plain TypeScript engine for the quote check, rules and outputs
- Groq API behind an adapter, for analysis and replies
- Browser local storage and JSON project files
- Vitest tests for the engine, API routes and project files

## Changes from the original proposal

- The AI provider is Groq. The original proposal named Gemini.
- There is no second AI check of the points.

## What does not work yet, or was not verified

- There is no public deployment.
- The screens and live AI analysis have not been recorded as checked since the code was restructured.
- A matching quote does not prove the point was understood correctly, and the AI can miss a point.
- The AI does not create question rules.
- No automated tests of the screens and no end-to-end tests.
- The request limit is held in memory, so each server instance counts separately.
