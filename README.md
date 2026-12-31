# BriefReady

Evidence-backed requirements assurance platform for freelancers and small teams.

## Getting Started

Install dependencies:

```bash
npm install
```

Run the development server:

```bash
npm run dev
```

## Environment Variables

Copy `.env.example` to `.env.local` and configure the required values:

```bash
cp .env.example .env.local
```

- `GEMINI_API_KEY`: API key for Gemini access.
- `GEMINI_MODEL`: Gemini model identifier.

## Verification & Testing

- `npm run typecheck` — Run TypeScript type checking (`tsc --noEmit`).
- `npm run lint` — Run ESLint.
- `npm run build` — Build for production.
- `npm test` — Run Vitest test suite.

## Current Status

Development foundation initialized (Next.js App Router, TypeScript, Tailwind CSS, ESLint, Vitest, and module directory structure). Product features and shared schemas are not yet implemented.
