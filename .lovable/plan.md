# AI StudentOS — status and what's left

## Done and working

- Database: all 8 tables live with demo-scoped access rules; task status values fixed (`pending` / `done` / `missed`).
- Server layer: `createGoal`, `parseSyllabus`, `generatePlan`, `getDashboard`, `updateTaskStatus`, `simulateFallBehind`, `generateQuiz`, `submitQuiz` — all as server functions with AI calls kept server-side.
- Deterministic scheduler (priority scoring + day packing), AI only writes explanations.
- Screens: onboarding wizard, plan generating, dashboard (today / overdue / upcoming / mastery / activity), Rescue Mode, quiz runner.
- Verified in a real browser: marking a task Done updates counts and progress; finishing a quiz updates topic mastery and shows it on the dashboard.
- Build is green, types are clean, per-page titles/descriptions are set.

## What's left

1. **Rescue before/after diff** — Rescue currently shows stats and re-runs the plan, but there's no visible "what changed and why": added / moved / dropped sessions between plan v(n) and v(n+1), plus the AI narration of the change. This is the demo's money shot.
2. **Rescue result view** — after a re-plan, land on a screen that shows the diff and new confidence, instead of dropping straight back to the dashboard.
3. **Onboarding Back button** — currently only steps back to step 1; make it a proper step-back and preserve entered values.
4. **Rescue page overdue cards** — those cards are rendered in a permanently busy state, so their Done/Miss buttons don't work. Make them behave like dashboard cards.
5. **Demo dataset rehearsal** — one realistic seeded goal + syllabus so the full 10-step flow can be run cold without typing.
6. **Polish** — transitions on plan generation and task completion, empty-state copy pass.

## Technical notes

- Diff work: store the previous plan's task set on the `plans` row (already versioned via `plan_data`), compute added/moved/dropped in `runRescue`, return it to a `PlanDiff` component; narration comes from the existing rescue AI prompt.
- Rescue result: add a `planId` search param on the post-generation redirect so the diff can be re-opened later from Activity.
- No schema changes needed for items 1–4.

Suggested order: 1 → 2 → 4 → 3 → 5 → 6.
