# Mizan — Hadith Authenticity Portal

Mizan is a research-oriented web app for checking hadith text against multiple public hadith
sources and for browsing the Kafela hadith library. Results present source references, reported
scholarly gradings, and where providers disagree; Mizan itself does not issue religious rulings or
guarantee authenticity.

## Features

- **Verify** — Submit Arabic or English hadith text (or an explicit reference such as
  `Sahih al-Bukhari 1`) and receive reconciled results with match confidence, grades, and provider
  status.
- **Library** — Browse Kafela collections, books, chapters, and paginated narrations with Arabic
  and English text.
- **Origins map** — Explore where the six canonical hadith collections were compiled.
- **Info** — Background on the project, sources, and methodology.

## Verification providers

All provider access happens server-side through `/api/verify` and `/api/kafela`. No provider
credentials are exposed to the browser, and all three verification providers are currently keyless.

| Provider | Role | Default upstream |
| --- | --- | --- |
| Kafela API | Library browsing, reference lookup, fallback verification | `https://api.kafela.net/v1` |
| Fawaz Ahmed Hadith API | Text search and reference enrichment across CDN editions | `https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1` |
| UmmahAPI | Secondary text search and reference cross-checking | `https://ummahapi.com` |

Provider failures are isolated: if one provider is slow or unavailable, the verification response
is marked partial and includes provider notes instead of discarding the other providers' results.

## Tech stack

- Next.js 16 (App Router, Cache Components, Turbopack)
- React 19 and TypeScript
- Tailwind CSS 4
- `next/font` (Google Fonts) and local SVG assets

## Requirements

- Node.js **20.9 or newer** (see `engines` in `package.json`)
- npm (a `package-lock.json` is committed)

## Local development

```bash
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

No `.env` file is required for local development. Copy `.env.example` to `.env.local` only if you
want to override a provider base URL or timeout:

```bash
cp .env.example .env.local
```

## Environment variables

All variables are optional, server-side only, and must never be prefixed with `NEXT_PUBLIC_`.

| Variable | Purpose | Default |
| --- | --- | --- |
| `KAFELA_API_BASE_URL` | Override the Kafela API base URL | `https://api.kafela.net/v1` (falls back to `/v2`) |
| `FAWAZ_HADITH_API_BASE_URL` | Override the Fawaz Ahmed CDN base URL | `https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1` |
| `UMMAHAPI_BASE_URL` | Override the UmmahAPI base URL | `https://ummahapi.com` |
| `HADITH_PROVIDER_TIMEOUT_MS` | Per-request provider timeout in milliseconds (1000–60000) | `25000` |

## Deployment

### Build and run

```bash
npm ci
npm run build
npm start
```

`npm start` serves the production build on port `3000` by default. Set `PORT` (and optionally
`HOSTNAME=0.0.0.0`) to change the listener.

No environment variables are required. Add any optional overrides from the table above on the
hosting platform if needed.

### Hosting notes

- Both API routes declare `export const maxDuration = 60` for platforms that read route duration
  settings. Platform plan limits may still cap execution time.
- Run the app in a long-lived Node.js process behind a reverse proxy, or on a managed Next.js
  platform. Provider requests use server-side `fetch` with per-process in-memory caches.
- **Cold starts:** the Fawaz edition index is built lazily on first use and cached on
  `globalThis` per server process, which can take roughly 10–12 seconds on a cold start.
- **Kafela search:** Kafela's search endpoint may be unavailable upstream. Verification then falls
  back to reference lookup and continues with the other providers.
- **Partial results:** individual provider timeouts or errors are reported in `providers[].notes`
  and never block successful providers from returning data.

## Quality checks

```bash
npm run lint
npm run typecheck
npm run build
```

## Project layout

```text
src/
  app/
    api/kafela/route.ts   Kafela library proxy and response shaping
    api/verify/route.ts   Verification orchestration (stage-1 search, stage-2 reference checks)
    page.tsx              App shell, dock navigation, and sections
  components/
    sections/             Home, Book, Globe, and Info sections
    hadith/               Verification results UI
    ui/                   Glass panels, dock, icons, buttons
  lib/
    kafela.ts             Kafela library types/helpers
    hadith/
      providers/          kafela.ts, fawaz.ts, ummahapi.ts, http.ts, muslim-numbering.ts
      cache.ts            In-memory verification cache
      match-narrations.ts Text matching and grading
      normalize-text.ts   Query normalization and reference parsing
      reconcile-results.ts Provider reconciliation
      types.ts            Shared verification types
public/                   Map, icons, and decorative assets
```

## Disclaimer

Mizan presents source references and reported scholarly gradings from public hadith datasets. It
does not independently issue religious rulings or guarantee authenticity.
