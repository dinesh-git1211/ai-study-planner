# AI StudentOS — Implementation Plan (Prompt2Product 2026)

## Verified current state

- Supabase is connected. All 8 tables exist: `profiles, goals, subjects, topics, tasks, quiz_attempts, plans, plan_events`.
- **Every table has RLS enabled, zero policies, and zero grants** — today the app literally cannot read or write anything. Fixing access is step 1.
- No Supabase client exists in the app yet (`src/integrations/supabase/` is absent, `@supabase/supabase-js` not installed).
- Stack is TanStack Start (React 19 + Vite), not a plain SPA.

## Two deviations from your brief (recommended)

1. **Server functions instead of Supabase Edge Functions.** This stack runs its own server. `createServerFn` gives typed RPC, same-origin, no CORS, no separate deploy step — faster to build and debug in a 36h window. Secrets stay server-side exactly as required.
2. **Gemini via the Lovable AI Gateway** (`google/gemini-3.7-flash`) instead of a raw Gemini key. Same model family, key managed server-side, no quota setup. Your `GEMINI_API_KEY` secret stays as a fallback path if the gateway misbehaves during the demo.

Say the word if you want strict Edge Functions / raw Gemini instead and I will rework those sections.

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

## B. Routes

| Route | Purpose |
|---|---|
| `/` | Landing + "Start" → onboarding (replaces the placeholder index) |
| `/onboarding` | 3-step wizard: goal + date + daily minutes → subjects → syllabus paste |
| `/plan/generating` | AI generation theatre (visible reasoning steps) |
| `/dashboard` | Today's tasks, readiness, countdown, progress |
| `/plan` | Full plan timeline + version history + diff view |
| `/subjects` | Subject/topic mastery heatmap |
| `/quiz/$topicId` | AI quiz runner + result → mastery update |
| `/rescue` | Rescue analysis, before/after diff, "what changed and why" |
| `/activity` | Event timeline from `plan_events` |

## C. Main components

`GoalWizard`, `SyllabusPasteBox`, `AIThinkingPanel` (streamed step list), `ReadinessRing`, `CountdownBar`, `TaskCard` (complete / miss / why-this-now popover), `PlanTimeline`, `PlanDiff` (added/moved/dropped), `MasteryHeatmap`, `QuizRunner`, `RescueBanner`, `EventTimeline`, `AIBadge` (marks anything AI-produced).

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

1. **Grants + RLS policies on all 8 tables** — mandatory, nothing works otherwise.
2. `tasks.plan_id uuid` (nullable, FK → plans) so a rescue can supersede exactly one plan's tasks.
3. `goals.status text default 'active'`.
4. Optional index: `tasks(user_id, task_date, status)`.
5. Enable Realtime on `tasks` only if we want live demo updates (nice-to-have).

## K. Security / RLS

Auth is P2, so the MVP runs on a single demo profile with **anon-readable/writable policies scoped to the demo user id** rather than `auth.uid()`. That is a deliberate, documented competition tradeoff — I will note it in security memory and structure policies so switching to `auth.uid() = user_id` later is a one-migration change. No secrets in the browser; AI keys server-only.

## L. 36-hour sequence (22–23 Aug 2026)

| Block | Work |
|---|---|
| H0–H3 | Migration (grants, policies, `plan_id`), Supabase client, design system + shell |
| H3–H7 | Onboarding wizard + syllabus parsing (AI #1) |
| H7–H12 | Deterministic scheduler + `generatePlan` + task reasons (AI #2) |
| H12–H17 | Dashboard: readiness, countdown, task cards, complete/miss |
| H17–H22 | **Rescue Mode** + plan versioning + diff view (AI #3) |
| H22–H26 | Quiz loop + mastery/readiness updates (AI #4) |
| H26–H30 | Plan history, activity timeline, animations, polish |
| H30–H33 | Full 10-step demo rehearsal end-to-end, seed a realistic dataset |
| H33–H36 | Buffer: bug fixes + record backup demo video |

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
