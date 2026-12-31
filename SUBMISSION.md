# BriefReady submission

## Finished features

These features were checked in the local app with its built-in made-up example:

- The example shows client quotes beside points labelled Confirmed, Unclear, Missing, Excluded or Suggested.
- The brief view shows agreed points, points to confirm, suggestions, a deliverables checklist, client questions and exclusions.
- Follow-up questions can be answered. Answers appear under Answered, and questions made irrelevant by an answer appear under No longer needed.
- The saved example reply proposes changes with matching quotes. Changes can be applied, and the question list updates afterward.
- A valid project JSON file can be opened. An invalid file produces an explanation and leaves the current project in place.
- Empty input, an AI error, a rate limit, cancellation and blocked browser storage each produce a message that explains what happened and what to do next.
- At a 390px viewport, the checked screens had no horizontal page overflow. Keyboard navigation reached the paste form, file control and submit button with visible focus.

## Technology

- Next.js 16, React, TypeScript and Tailwind CSS
- Zod for data validation
- Groq API integration for analysis and replies
- Browser local storage and JSON project files
- Vitest for tests

## Changes from the original proposal

- The AI provider is Groq. The original proposal named Gemini.

## What does not work yet, or was not verified

- There is no public deployment yet.
- Live AI analysis has only been tried with a few made-up messages, and it can miss a point. Check the result against the message.
- The request limit is held in memory, so each server instance counts separately.
- Saving a file starts a download, but receipt of the file and clipboard copying were not checked in a browser test.
