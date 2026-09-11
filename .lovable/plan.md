# Study Session step: Plan → Start Study → Timer → Finish → Quiz → Mastery → Dashboard

Adds a real study-session experience between the plan and the quiz, without touching Rescue Mode, onboarding, or the database schema. All existing buttons (Done, Missed, Quiz) stay.

## What the student will see

1. **Task cards (Today / Overdue / Upcoming)** now show subject, topic, duration, a priority chip (High / Medium / Low), and the "why this now" line. The primary button becomes **Start Study**. Done / Missed / Quiz remain as secondary actions. A status chip shows Pending, In progress, Studied · Quiz pending, Complete, or Missed, and the primary button adapts (Resume Study while in progress, Take quiz once studied).
2. **Study page `/study/<task>`** shows subject, topic, task title, planned duration, a countdown timer with pause / resume, session progress ring, 3–4 study objectives (Gemini-written with a deterministic fallback so the page never waits on AI), and a **Finish session** button. Finishing early is allowed; hitting zero just shows "planned time reached".
3. **Completion screen** ("Session complete"): time planned, time studied, topic, status "Studied · Quiz pending", then "Ready to test your understanding?" with **Take 5-question quiz** and a "Back to dashboard" link.
4. **Quiz result** (existing quiz kept as-is): score, mastery before → after, plus a new **"Study next"** card pointing at the next pending session, and "Back to dashboard". The card that was quizzed flips to Complete.

## Task states without a schema change

The database keeps `pending / done / missed` (the CHECK constraint stays). The richer state is derived on the server from `plan_events`:

```text
DB status  + events                                   -> shown as
pending      (none)                                    Pending
pending      study_session_started                     In progress
done         study_session_completed, no quiz after    Studied · Quiz pending
done         quiz_completed for this task (or manual)  Complete
missed                                                 Missed
```

Every existing query, counter, Rescue snapshot, and the +12% study nudge keep working because they only read the three DB statuses.

## Timer behaviour

Client-side only. The source of truth is timestamps saved in `localStorage` per task (`startedAt`, accumulated ms, `pausedAt`), so elapsed time is recomputed from the clock — it survives re-renders and even a page refresh, and needs no server process. A 1-second tick only triggers re-render.

## Planner durations (deterministic, no AI)

`sessionMinutes()` in `src/lib/planner.ts` picks from tiers **25 / 35 / 45 / 60**:
- base tier by difficulty (1 → 25, 2 → 35, 3 → 45)
- +1 tier when mastery < 0.4 (weak topic)
- +1 tier when the priority score is high (≥ 0.6)
- capped at 60, at `daily_minutes`, and dropped one tier when total demand exceeds remaining capacity (so more topics fit)
- revision sessions stay 25 min

Day capacity already enforces `goals.daily_minutes`; unchanged. Existing plans keep their stored durations; new and rescue plans use the new tiers (Rescue's ranking/diff logic is untouched).

## Technical details

**Server (`src/lib/studentos.server.ts`)**
- `getStudySession(taskId)`: task + topic + subject + goal, current stage, planned minutes.
- `startStudySession(taskId)`: logs `study_session_started` {task_id, topic_id, planned_minutes}. Idempotent.
- `completeStudySession(taskId, studiedSeconds)`: sets task `done`, applies the existing mastery nudge (factored into a shared helper), logs one `study_session_completed` {task_id, topic_id, planned_minutes, studied_minutes, finished_early}. Returns the completion summary.
- `getStudyObjectives(taskId)`: Gemini via existing `aiJson` (3–4 bullet objectives, 8 s timeout) with a deterministic fallback built from title / unit / difficulty / reason.
- `submitQuiz` gains optional `taskId` (stored in the `quiz_completed` payload) and returns `nextUp` (next pending session in the current plan, excluding this topic).
- `getDashboard`: loads lifecycle events (typed filter, by `payload->>task_id`), adds `stage`, `topicTitle`, `priorityLabel` to each decorated task. Lists, counters, and Rescue inputs are unchanged.

**Wrappers / queries**: `getStudySessionFn`, `startStudySessionFn`, `completeStudySessionFn`, `getStudyObjectivesFn` in `studentos.functions.ts`; `studySessionQuery`, `studyObjectivesQuery`, `TaskStage` type in `studentos.queries.ts`.

**Client**
- `src/lib/use-study-timer.ts`: hook described above (start / pause / resume / reset, elapsedSeconds, remainingSeconds).
- `src/routes/study.$taskId.tsx`: new route with its own `head()`; pre-start view → running timer → completion screen (component state; clears the saved timer on finish).
- `src/routes/quiz.$topicId.tsx`: optional `taskId` search param (validated), passes it to submit, renders the "Study next" card.
- `src/components/studentos/dashboard-parts.tsx`: `TaskCard` gets stage chip, priority chip, topic line, and stage-aware primary CTA (`Link` to `/study/$taskId`).
- `src/routes/dashboard.tsx`: no logic change beyond passing through new task fields.

**Not touched**: `rescue.*` routes, `PlanDiff`, `diffPlans`, `generatePlan` flow, onboarding (incl. Back button), migrations.

## Verification
- `tsgo --noEmit` and build log clean.
- Browser run of the full loop: Dashboard → Start Study → timer runs, pause/resume, refresh keeps elapsed → Finish → completion screen → Take quiz → score + mastery before/after + Study next → dashboard shows Complete and updated counts.
- Regenerate a plan and confirm durations vary (25/35/45/60) while each day stays ≤ daily minutes; Rescue Mode still produces its diff.
