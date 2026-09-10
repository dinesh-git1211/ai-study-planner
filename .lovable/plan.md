# Fix two dashboard display bugs

Both bugs come from the same root cause, confirmed by querying the data.

## What's actually wrong

The dashboard loads **every task ever created for the demo user**, not just the tasks belonging to the goal currently on screen. The database currently holds 44 tasks: 35 for the active Computer Science goal and 9 left over from three older, archived goals (Maths, Physics, an earlier Computer Science run).

That single flaw produces both symptoms:

1. **"General" on the Overdue tab.** Subjects and topics are loaded only for the active goal, so the 9 leftover tasks have no matching topic, and the card falls back to the label "General". Their dates are all in the past, so they land exclusively in the Overdue tab — which is why Today and Upcoming look correct.
2. **34 vs 43.** The header sentence comes from the saved plan, which really does contain 34 sessions. The stat card counts all loaded task rows: 34 from the current plan plus 1 stale row from the goal's earlier plan version plus the 9 from archived goals.

## The fix

1. Load only tasks that belong to the goal being displayed, instead of all tasks for the user. Leftover rows from archived goals then disappear from Overdue entirely, and every remaining card resolves its real subject name and colour.
2. Within the goal, count only sessions from the current plan version, so the earlier version's stray row no longer inflates the total.
3. Make the header sentence derive from the same counted set rather than from text saved when the plan was generated, so the two numbers can never drift apart again.

No database changes and no deletion of existing rows — old goals keep their history, they're just no longer mixed into the current goal's view.

## Technical detail

- `loadGoalContext()` in `src/lib/studentos.server.ts` fetches tasks filtered only by `user_id`. Scope that query to the goal: select the goal's plan ids and filter tasks by `plan_id`, falling back to topic ids of the goal's subjects for any task rows without a plan reference.
- In `getDashboard()`, restrict the session set used for `stats` and the Today/Overdue/Upcoming lists to the latest plan's tasks; keep tasks from earlier versions of the same goal available only for history/mastery, not for the counts.
- Replace the header's use of the stored `plans[0].summary` session-count phrasing in `src/routes/dashboard.tsx` with a count computed from `stats.total` and `goal.daysRemaining`; keep the AI narration part of the summary.

## Verification

- Query the database to confirm the overdue set now contains only current-goal tasks.
- Load `/dashboard` in a browser: check the Overdue tab shows real subject names with matching coloured dots, and that the header count and the Sessions Done stat card report the same total.
