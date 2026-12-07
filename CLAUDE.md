# Osborn Renovations · Contractor OS

Contractor OS is Allen Code Co's all-in-one app for a residential general contractor: leads, estimates, contracts, payments, scheduling, field work, closeout and a public website. This repository is the Osborn Renovations installation. The source is proprietary (see `LICENSE`).

## Read first

- `CONTRACTOR-OS-BLUEPRINT.md` is the canonical specification. Its decision history records every approved change.
- `docs/superpowers/specs/` holds approved designs; `docs/superpowers/plans/` holds implementation plans. Work one phase at a time and stop for Chris's sign-off after each.

## Stack

React Router v7 (framework mode) on Vite, deployed to Vercel with `@vercel/react-router`. TypeScript strict, Tailwind CSS, shadcn/ui (restyled), Supabase (Postgres with RLS, Auth, Storage), Zod, Resend, Stripe and QuickBooks Online (later phases), OpenRouter for AI (Phase 13).

## Commands (npm)

| Command | What it does |
| --- | --- |
| `npm run dev` | Local dev server |
| `npm run build` | Production build |
| `npm run typecheck` | Route typegen + `tsc --noEmit` |
| `npm run lint` | ESLint (typescript-eslint strict) |
| `npm test` | Unit tests (`tests/unit`) |
| `npm run db:test` | Integration tests against Osborn Testing (`tests/integration`) |
| `npm run test:e2e` | Playwright: iPhone WebKit + desktop Chromium (`tests/e2e`) |
| `npm run db:push:test` | Apply `supabase/migrations` to Osborn Testing; asks to confirm (`-- --dry-run` to preview). Reads `TEST_DATABASE_URL` from `.env` or `.env.local` |
| `npm run db:types` | Regenerate `app/lib/database.types.ts` from Osborn Testing (reads `TEST_DATABASE_URL`) |

Scripts in `scripts/` are TypeScript run directly by Node 22 (type stripping); they refuse any value that points at the production project.

Before handing back any work: `npm run typecheck && npm run lint && npm test && npm run build` must all exit 0.

## Standing rules

- Chris commits and pushes. Never create a branch, never commit, never push.
- Never guess. Read the actual files; report only what they show. Ask when something is unclear.
- TypeScript strict. Never `@ts-ignore`, `as any`, `eslint-disable` or `ignoreBuildErrors`; fix at the root cause.
- No mock data, placeholders, sample pricing, demo mode or simulated provider responses in product code. Missing company data reads "Not set yet" in settings and is hidden elsewhere.
- Zod validates every action input, loader param and resource-route body.
- Authorization is enforced in Postgres (RLS and security-definer functions) and storage policies, not only in the UI.
- Modules that touch secrets are named `*.server.ts`.
- Supabase projects: production `cggyplbjclillyggwuts` (never touched by tests or tooling here); Osborn Testing `xyxmvyqemvuffzfceodn` for previews, local work and all tests.
- Secrets live only in `.env` (gitignored) and Vercel. Never put keys or client personal data in tracked files.
- Money in integer cents; rates in basis points; instants in UTC; the company timezone comes from company settings.
- Every new item in the app raises an in-app notification.
- Exact package versions come from the registry at install time and are pinned by `package-lock.json`.
- Migrations are numbered files in `supabase/migrations/`; never edit one that has been applied.

## Design system (direction B)

Photography leads. Instrument Serif for display, Hanken Grotesk for interface text, both self-hosted. Brand colors come from company settings as CSS variables. Tabular figures on amounts. Field screens: 48 px minimum targets, highest contrast. Light theme only. Never: Inter or system-font headings, the default shadcn theme, purple/blue gradients, large soft shadows, glow, emoji icons, decorative card accent bars.
