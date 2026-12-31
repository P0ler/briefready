# Plan

Deadline: **Saturday 2 January 2027, 10:00 AM IST**. We aim to submit on Friday night.

A step is done when it works on the live URL, not only on one laptop.

## Schedule (IST)

| By | Step | Done when |
|---|---|---|
| Thu 2 PM | Scaffold, shared schema, empty screen deployed | A public URL loads |
| Thu 8 PM | Analyse: AI, quote check, checklists | A pasted request returns sorted points with real quotes |
| Thu 11 PM | Review screen | Click a point, see its quote; accept, edit, reject |
| Fri 11 AM | Brief, checklist, questions, copy, save | Full core flow works on a phone and a laptop |
| Fri 2 PM | ClarifyLoop | A reply shows changes; only approved ones apply |
| Fri 4 PM | ScopeGuard | Questions ordered; price-quote blockers named |
| Fri 6 PM | DecisionGraph | An answer turns related questions on or off |
| **Fri 8 PM** | **Feature freeze** | Only fixes after this |
| Fri 10 PM | Testing, README, updated PDF | Checklist below passes |
| Fri 11 PM | Team leader submits | Form sent |
| Sat 10 AM | Deadline | |

## If we run late

Cut in this order, and say so in the form:

1. JSON import and export
2. Design and video checklists (keep website)
3. DecisionGraph
4. ScopeGuard
5. ClarifyLoop

The second AI check of flagged points is not built.

Never cut: the quote check, the five categories, edit, copy, and a working public link. List a feature in the form only if it works on the live URL.

## Who does what

| Area | Owner |
|---|---|
| `src/lib/ai`, `src/lib/server`, `src/app/api`, prompts | Ashutosh |
| `src/lib/engine`, `tests` | Aditya |
| `src/app` page, `src/features`, `src/components`, `src/lib/storage` | Khyati |
| Styling, responsive layout, accessibility | Sukrit |
| `src/lib/contracts` | Agreed together first |
| Testing, PDF, deployment | Everyone |

One person edits a file at a time. If an owner is not available, whoever is free takes the area and says so.

## Needed from people

- [ ] Groq API key, put in `.env.local` and in Vercel (never committed)
- [ ] Vercel account linked to this repository
- [x] Choose the visual look
- [ ] Team leader: the Round 2 form

## Before submitting

- [ ] Live URL works in a private window, on phone and laptop
- [ ] A website, a design and a video request each give a sensible brief
- [ ] A request with a hidden instruction is not obeyed
- [ ] No key or personal data in the repository or its history
- [ ] Repository is public and has a README with setup steps
- [ ] PDF shows what shipped and what changed; Drive link opens in a private window
- [ ] Feature list matches the live product
- [ ] "What does not work yet" is filled in honestly
- [ ] Team name matches Round 1 exactly
