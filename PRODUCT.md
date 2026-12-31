# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

delegated: Next.js (App Router, server routes), React, TypeScript, Tailwind CSS, Zod, plain TypeScript rules, the Groq API behind a swappable adapter (changed from the Gemini API named in Round 1), browser localStorage with JSON export and import, Vitest, GitHub and Vercel. Chosen because it matches the Round 1 proposal and needs no database or accounts.

## Users

- Primary: a freelancer about to quote a small project. The client has sent a short, unclear request by WhatsApp or email. The freelancer needs to know what is agreed, what is unclear and what is still missing before quoting.
- Project types: websites, design work and video editing. Wording, categories and questions must not assume every request is for a website.
- Also: small agencies (one person talks to the client, others build) and student teams.
- Clients benefit indirectly. They answer short questions and need no account.

## Product Purpose

BriefReady turns a pasted client request into an editable project brief, so assumptions do not silently become commitments. Success is a freelancer who can see which points are backed by the client's own words, decide what to ask next, and copy out a brief, checklist and questions.

## Positioning

Proof before promise: a point is Confirmed only when code finds the client's exact quote in the message.

## Operating Context

- The request arrives in a chat or email app. The freelancer pastes it into BriefReady and copies results back out.
- Flow: paste, analyse, verify, review, edit, copy. Later: paste the client's reply and approve what changed.
- Built for the BuildWithBold hackathon, final round, by team Goated. It closes Saturday 2 January 2027, 10:00 AM IST. Judges score only what they can open and run.
- The submission needs a live public URL, a public repository, an updated PDF, a list of working features, technical details, what changed since Round 1, and what does not work yet.

## Capabilities and Constraints

Nothing is built yet. Everything below is committed for Round 2, not finished.

Core:

- Paste one client request. AI proposes points, each with a quote. Code checks that each quote exists in the message.
- Sort into Confirmed, Unclear and Missing (required by the challenge), plus Excluded and Suggested.
- Edit the brief. Produce a deliverables checklist, client questions and exclusions from one project record.
- Copy the results.

Three improvements:

- ClarifyLoop: paste the client's reply, see what was added, revised or removed, approve each change, keep history.
- DecisionGraph: defined conditional rules turn questions on, off or back open, with no extra AI call and no graph database.
- ScopeGuard: order open decisions by effect on quote, scope and effort; name what blocks a quote. No made-up readiness score.

Rules:

- No matching quote, no Confirmed.
- Tentative, excluded or suggested items never enter confirmed scope without a change the user approves.
- A matching quote proves the source exists, not that it was read correctly.
- Pasted text is untrusted data, never instructions.
- The API key stays on the server. Client text is sent to an external AI provider, and the app says so. The app does not log request text.

Out of scope: required accounts, a database, live collaboration, payments, project management, and reading WhatsApp or email accounts directly.

Terms: request, brief, Confirmed, Unclear, Missing, Excluded, Suggested, quote (the client's words). "Price quote" is written in full where the two could be mixed up.

Undecided: the final Groq model, rate limiting method, and the public URL.

## Brand Commitments

- Name: BriefReady. Line: "proof before promise".
- Voice: plain, simple English that a non-technical reader understands.
- The Round 1 deck has its own visual style. Whether the app follows it is undecided.

## Evidence on Hand

- Round 1 deck and PDFs in the repository folder, not committed. Some name real interview participants, so keep them out of this public repository.
- Round 1 experiments tested general AI models with made-up requests. They say nothing about how well BriefReady performs.
- Sample client messages used in the app must be made up and labelled as examples.
- Do not invent users, testimonials, accuracy figures or time saved.

## Product Principles

1. Show the proof next to the claim.
2. The freelancer decides; AI only proposes.
3. What is unknown stays visibly unknown.
4. Claim only what works.
5. Useful on the first paste, with no sign-up.

## Accessibility & Inclusion

The Round 1 proposal commits to accessible controls. Build for keyboard use and readable contrast, and label every category in words, not by colour alone.
