# WORKFLOW

Rules for implementing any phase of work on model-mondol. **Non-negotiable. No
compromise.** If a rule cannot be met, stop and raise it — do not proceed around it.

---

## 1. Before starting a phase

- Read `AGENTS.md`, this file, `BACKLOG.md`, and the relevant `src/lib/server/` module
  before touching code.
- Work on a branch, never directly on `master`.
- If the phase touches an area with an open `BACKLOG.md` entry, fix that first or state
  why it is out of scope.

## 2. While implementing

- **Zero comments in source.** No explanatory comments, no JSDoc, no TODO notes in code.
- Backend logic stays under `src/lib/server/`. Routes stay thin.
- UI follows the Swiss design system (`src/routes/layout.css` themes `swiss` /
  `swiss-dark`): hairline `border-base-300` rules, no shadows, no radius, one red accent,
  tabular numbers, uppercase micro-labels. No new `shadow-*` / `rounded-*` utilities.
- Form-action results in components go through `resultData()` / `resultError()` from
  `src/lib/forms.ts`.
- Model addressing is always `<provider_slug>/<model_id>`.
- Never hardcode a secret. Test/example keys only, and never in a tracked file except
  `.env.test` (fixed non-production values).
- Never write to the dev DB (`./data/gateway.db`) from a script or manual server — always
  pass `DATABASE_PATH=./data/<something-else>.db`.

## 3. Definition of done — ALL must pass, in order

```sh
pnpm format
pnpm check          # 0 errors, 0 warnings
pnpm lint           # prettier + eslint clean
pnpm test:unit -- --run   # run TWICE — must be green both times (isolation)
pnpm test:e2e             # committed Playwright suite green
```

- Then a **manual Playwright/browser sweep of every page and every action you touched
  or could have affected** — buttons, forms, modals, filters, empty states, error
  states, both light and dark theme. A visual screenshot check is not enough; exercise
  the actions.
- If the phase touches the gateway/provider/model/chat path, run a live check against a
  real provider (cheap paid model, e.g. `openrouter/openai/gpt-4.1-nano` — `:free` slugs
  mostly 404 now).
- Auth changes: verify the full cycle — set password, reload gate, wrong password,
  correct password + `next` redirect, logout clears the cookie, disable password.

## 4. Bugs found during any phase

- Every defect goes into `BACKLOG.md` immediately using the documented format, even if
  you fix it in the same session.
- When fixed: move the entry to `BACKLOG_ARCHIVE.md` with `**Fixed:** <date> — <what>`,
  and delete it from `BACKLOG.md`.
- A pre-existing bug you did not cause is still logged.

## 5. Finishing

- Leave no stray processes (`node build`, `vite`) and no throwaway DB files
  (`data/e2e-test.db`, `data/.vitest-*.db`, scratch `_*.cjs`).
- Conventional-commit messages. **Do not commit or push** — the maintainer commits and
  pushes. Present the diff and the passing-check output.
- Update `BACKLOG.md` / `BACKLOG_ARCHIVE.md` and any docs the change affects
  (`README.md`, `.env.example`).

# Pushing: NEVER

**never** run `git commit -m "..."` or `git push` — under any circumstances, on any branch, to any remote.
