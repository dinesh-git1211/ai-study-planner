# Rescue Mode before/after diff

Make the rescue re-plan show, in plain terms, exactly what changed: sessions added, moved, dropped, why, and the new confidence.

## What the user sees

After hitting "Run Rescue re-plan", the generating screen lands on a dedicated **Rescue result** view (not the dashboard) showing:

- Headline: new plan version, confidence score, readiness before → after.
- The AI narration ("what changed and why") plus its bullet list of changes — currently generated but never displayed.
- Three grouped diff sections:
  - **Added** — sessions that did not exist in the previous plan.
  - **Moved** — same topic, different date (shows old date → new date) or a notable priority shift.
  - **Dropped** — sessions from the previous plan that are no longer scheduled, including topics the scheduler couldn't fit.
- Buttons: back to dashboard, view today's sessions.

The Activity tab's plan history entries become clickable and reopen this same view for that plan version.

## How it works

**Capturing "before".** The current plan's future/pending sessions are read from the database immediately before the rescue deletes and rewrites them — that snapshot is the "before" set. Each new plan additionally stores its own session list inside `plan_data.sessions` (topic id, title, date, duration, priority), so any later rescue can diff against a stored snapshot and the diff can be recomputed on demand. No schema change.

**Computing the diff.** A pure function in `src/lib/planner.ts` (`diffPlans(before, after)`) matches sessions by topic id + title and returns `{ added, moved, dropped }`, where `moved` carries `fromDate`/`toDate` and `fromPriority`/`toPriority`. Deterministic, unit-testable, no AI. The result is written into `plan_data.diff` on the new plan row and returned from `generatePlan`.

**Serving it.** New server function `getPlanDiffFn(planId)` reads the plan row and returns `{ version, summary, changes, confidence, readinessBefore, readinessAfter, diff }`, so the result view works both right after a rescue and when reopened later.

**Routing.** New route `src/routes/rescue.result.tsx` at `/rescue/result` with a required `planId` search param. `/plan/generating` navigates there with the returned plan id when `rescue` is true; the non-rescue path still goes to the dashboard.

**Component.** `src/components/studentos/PlanDiff.tsx` renders the narration, confidence, and the three grouped lists with colour-coded badges (added / moved / dropped) using existing design tokens. Reused by the result route and available from Activity.

## Scope notes

- The deterministic scheduler keeps doing all re-ranking; AI still only writes narration text using the existing rescue prompt.
- Old plans generated before this change have no stored session snapshot — for those, the result view falls back to showing narration, changes and confidence with a short note that a session-level diff isn't available for that version.

## Files

- `src/lib/planner.ts` — add `diffPlans` + types.
- `src/lib/studentos.server.ts` — snapshot before-tasks, store `plan_data.sessions` and `plan_data.diff`, return diff; add `getPlanDiff`.
- `src/lib/studentos.functions.ts` — `getPlanDiffFn`.
- `src/lib/studentos.queries.ts` — `planDiffQuery(planId)`.
- `src/components/studentos/PlanDiff.tsx` — new.
- `src/routes/rescue.result.tsx` — new route with head metadata.
- `src/routes/plan.generating.tsx` — redirect to the result view with `planId`.
- `src/routes/dashboard.tsx` — link plan history entries to the result view.
