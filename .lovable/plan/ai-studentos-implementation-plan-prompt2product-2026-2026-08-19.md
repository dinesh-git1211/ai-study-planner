# AI StudentOS — Implementation Plan (Prompt2Product 2026)

## Verified current state

- Supabase is connected. All 8 tables exist: `profiles, goals, subjects, topics, tasks, quiz_attempts, plans, plan_events`.
- **Every table has RLS enabled, zero policies, and zero grants** — today the app literally cannot read or write anything. Fixing access is step 1.
- Supabase integration files were just generated (`src/integrations/supabase/client.ts`, `client.server.ts`, `auth-middleware.ts`, `types.ts`) but `@supabase/supabase-js` is not installed yet, so the build currently fails on those three imports. Installing the package is the very first task on approval (H0).
- Stack is TanStack Start (React 19 + Vite), not a plain SPA.

## Server functions vs Edge Functions — key safety confirmed

Confirmed: `createServerFn` handlers execute **only** on the server runtime. The build strips handler bodies out of the client bundle and replaces the call with an RPC stub, so `process.env['GEMINI_API_KEY']` / `LOVABLE_API_KEY` read inside a handler is never serialized, bundled, or sent to the browser — identical exposure profile to a Supabase Edge Function. Rules we follow to keep that true:

- Secrets are read **inside** `.handler()`, never at module scope.
- Prompts, model config and AI calls live in `*.server.ts` helpers imported only by handlers.
- Nothing AI-related is ever prefixed `VITE_` or passed through loader data.

So the proposed architecture stands — no switch to Edge Functions.

**Gemini access:** primary path is the Lovable AI Gateway (`google/gemini-3.7-flash`), with the existing server-side `GEMINI_API_KEY` secret as a direct-call fallback. Both are server-only.


---

## A. Architecture

```text
React routes (TanStack Router + Query)
        |  typed RPC
src/lib/*.functions.ts   (createServerFn)
        |                    |
   Supabase (RLS)      AI Gateway (Gemini)
        |                    |
   deterministic         parsing / explanations /
   priority engine       quiz generation only
```

Deterministic scheduler lives in `src/lib/planner.ts` (pure TypeScript, unit-testable, no AI). AI never decides ordering.

Priority score per topic:
`0.35*deadlinePressure + 0.25*subjectWeight + 0.25*(1 - mastery) + 0.10*difficulty + 0.15*backlogAge`
Tasks are then packed into days respecting `goals.daily_minutes`, interleaving subjects and front-loading weak/high-weight topics.

## B. Routes (reduced to 5 for the 36h window)

| Route | Purpose |
|---|---|
| `/onboarding` | 3-step wizard: goal + date + daily minutes → subjects → syllabus paste |
| `/plan/generating` | AI generation view with visible reasoning steps |
| `/dashboard` | Today's tasks, readiness, countdown, progress — plus plan history, subject/topic mastery and activity timeline as **panels/tabs on this page**, not separate routes |
| `/rescue` | Rescue analysis, before/after diff, "what changed and why" |
| `/quiz/$topicId` | AI quiz runner + result → mastery update |

`/` redirects to `/onboarding` when no active goal exists, otherwise to `/dashboard`. No separate `/plan`, `/subjects`, or `/activity` routes in the initial scope.

## C. Main components

`GoalWizard`, `SyllabusPasteBox`, `AIThinkingPanel`, `ReadinessRing`, `CountdownBar`, `TaskCard` (complete / miss / why-this-now), `PlanTimeline`, `PlanDiff` (added/moved/dropped), `PlanHistoryPanel`, `MasteryHeatmap`, `EventTimelinePanel`, `QuizRunner`, `RescueBanner`, `AIBadge`.

## D. Data flow per feature

- **Onboarding** → `createGoal` server fn → insert `profiles` (demo profile) + `goals` + `subjects`; syllabus text → Gemini parse → `topics` rows.
- **Plan generation** → `generatePlan`: load subjects/topics → deterministic scheduler → insert `plans` (v1, `plan_data` JSON, `summary`, `confidence`) + `tasks`; Gemini writes each task's `reason` in one batched call.
- **Dashboard** → loader → `getDashboard` (today's tasks, counts, readiness).
- **Task state** → `updateTaskStatus` → `tasks.status` = done/missed → `plan_events` row → invalidate queries.
- **Quiz** → `generateQuiz` (Gemini, strict JSON) → answer → `submitQuiz` → `quiz_attempts` + `topics.mastery` update (EWMA: `new = 0.6*old + 0.4*score`).
- **Rescue** → `runRescue`: count missed/overdue, remaining days and minutes → re-run scheduler with backlog weighting → insert `plans` v(n+1) + fresh future tasks → Gemini writes a human "what changed & why" summary → `plan_events` type `rescue`.

## E. Supabase strategy

Browser client for reads/subscriptions; all writes and all AI through server functions. No service-role key in the browser. Add `src/integrations/supabase/client.ts` + generated types.

## F. Server functions (the "edge functions")

`src/lib/studentos.functions.ts`: `createGoal`, `parseSyllabus`, `generatePlan`, `getDashboard`, `updateTaskStatus`, `runRescue`, `generateQuiz`, `submitQuiz`, `getPlanHistory`, `getActivity`.

## G/H. Gemini usage — exactly 4 prompts

1. **Syllabus parser** — raw text → `{subjects:[{name,weight,topics:[{title,unit,difficulty}]}]}` (structured output schema).
2. **Task reasons** — batch of tasks + score factors → one short sentence each ("Weak topic, high exam weight, 3 days left").
3. **Rescue narrator** — old plan stats + new plan stats + missed list → `{summary, changes:[...], confidence}`.
4. **Quiz generator** — topic + difficulty → 5 MCQs with answer index and one-line explanation.

Every call is wrapped: schema-validated, timeout, and a deterministic fallback (template strings / seeded question bank) so the demo never blanks on an AI hiccup. Gateway 402/403/429 handling per contract.

## I. Existing tables — usage as-is

`profiles` (single demo profile, no auth), `goals` (one active goal), `subjects` (weight/color), `topics` (difficulty, mastery), `tasks` (task_date, duration_minutes, priority, reason, status), `plans` (versioned snapshots), `plan_events` (audit/demo timeline), `quiz_attempts` (score history).

## J. Recommended schema changes (additive only, nothing dropped)

1. **Grants + narrowly scoped RLS policies** on all 8 tables (see K). RLS stays enabled everywhere — no table is disabled or opened wide.
2. `ALTER TABLE public.tasks ADD COLUMN plan_id uuid REFERENCES public.plans(id) ON DELETE SET NULL;` — nullable, so a rescue can supersede exactly one plan's tasks.
3. `goals.status text not null default 'active'`.
4. Index `tasks(user_id, task_date, status)`.
5. Realtime on `tasks` only if we want live demo updates (optional, P1).

## K. Security / RLS

Auth is P2, so the app runs as one fixed demo profile. RLS is already enabled on all 8 tables with zero policies, which is why nothing is reachable today. The first migration adds **policies scoped to a single hardcoded demo user UUID**, not blanket public access:

```sql
create policy "demo user rows" on public.tasks
  for all to anon, authenticated
  using (user_id = '<DEMO_UUID>') with check (user_id = '<DEMO_UUID>');
```

- Child tables (`subjects`, `topics`) are scoped through their parent goal/subject with an `exists (...)` predicate back to the demo user, not left open.
- `GRANT`s are issued per table for exactly the verbs the policies allow, plus `service_role`.
- Any row not belonging to the demo user is invisible and unwritable — a second user's data could coexist safely.
- Documented as a deliberate competition tradeoff in security memory; swapping `'<DEMO_UUID>'` for `auth.uid()` when auth lands is a single migration.
- No secrets in the browser; AI keys server-only (confirmed above).

## L. 36-hour sequence (22–23 Aug 2026) — P0 flow first

Build order follows the demo path exactly: onboarding → AI plan → dashboard → complete/miss → Rescue Mode → revised plan → quiz → updated mastery/readiness.

| Block | Work |
|---|---|
| H0–H3 | Migration (grants, demo-scoped policies, `tasks.plan_id`, `goals.status`), Supabase client, design system + shell |
| H3–H7 | `/onboarding` wizard + syllabus parsing (AI #1) |
| H7–H12 | Deterministic scheduler + `generatePlan` + `/plan/generating` + task reasons (AI #2) |
| H12–H17 | `/dashboard`: readiness, countdown, task cards, complete/miss |
| H17–H22 | **`/rescue`**: detection, re-plan, plan versioning, diff + narration (AI #3) |
| H22–H26 | `/quiz/$topicId` loop + mastery → readiness update (AI #4) |
| H26–H28 | **P0 gate:** full 10-step flow must run end to end. Nothing below starts until it does |
| H28–H31 | P1 only after the gate: plan history panel, mastery panel, activity panel, animations |
| H31–H33 | Demo rehearsal with a realistic seeded dataset |
| H33–H36 | Buffer: bug fixes + recorded backup demo |

No P1 polish is implemented before the P0 end-to-end flow works; if the gate slips, P1 is cut, not the buffer.

## M. Risks & fallbacks

| Risk | Fallback |
|---|---|
| AI latency during demo | Deterministic plan renders first; reasons stream in after |
| Malformed AI JSON | Zod validation + templated fallback text |
| Gateway credits/rate limit | Cached last-good response + `GEMINI_API_KEY` direct path |
| Rescue looks unimpressive | Pre-seeded "behind schedule" demo state button |
| Time overrun | P1 polish cut before any P0 feature |

## N. Build first

The demo hinges on **Normal Plan → miss → Rescue → better Plan**. So: migration → scheduler → plan generation → dashboard with complete/miss → Rescue Mode. Quiz next, polish last. If nothing else ships, those five make a winning demo.
