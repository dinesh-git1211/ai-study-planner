# Status: Rescue Mode diff is done — remaining polish & bugs

## Recently completed

- Rescue result view (`/rescue/result`) with required `planId` search param.
- `PlanDiff` component showing AI narration, confidence score, readiness before → after, and three grouped lists: Added / Moved / Dropped.
- Pure `diffPlans()` in `src/lib/planner.ts` computes the session-level diff deterministically.
- `plan.generating.tsx` redirects to `/rescue/result?planId=...` after a rescue re-plan.
- Dashboard Activity tab plan-history entries are clickable and reopen the same diff view.
- Type check is clean (`bunx tsgo --noEmit`).

## Remaining work

1. **Rescue page overdue cards are permanently busy**
   - `src/routes/rescue.index.tsx` renders `<TaskCard busy onStatus={() => {}} />` for every overdue task, so cards show a spinner and the Done/Missed buttons do nothing.
   - Fix: wire them to the same `updateTaskStatusFn` mutation used on the dashboard, or remove the action buttons from rescue view and link each card back to the dashboard.

2. **Demo dataset / first-run experience**
   - A fresh preview lands on `/onboarding` and requires the user to paste a syllabus. For the competition/demo flow we need either:
     - A seeded demo goal with subjects/topics/tasks so the dashboard is immediately populated, or
     - A one-click "Load demo data" button on onboarding that populates a realistic CS exam.

3. **Onboarding Back button (do not touch until explicitly asked)**
   - Currently only goes back to step 0 and is disabled there. The standing instruction is to leave it alone.

4. **Polish**
   - Page transitions / loading states.
   - Empty-state copy (e.g. Rescue result when diff is empty).
   - Mobile spacing on the PlanDiff columns.

## Recommended next step

Decide between (a) seeding the demo dataset in the migration so the app opens straight to a populated dashboard, or (b) adding a "Load demo data" button on onboarding. Once that is chosen, also fix the Rescue page overdue-card busy-state bug.
