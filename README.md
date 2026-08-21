# AI StudentOS

**Your academic goal in. Your next best action out.**

Built for the Prompt2Product Challenge 2026 (Parul University — Centre for Distance and Online Education).

## What it is

Most study tools either summarize notes or answer questions. They don't manage the actual academic workload — deadlines, syllabus, missed days, weak topics — and they definitely don't fix a plan once it falls apart.

AI StudentOS does that instead. Give it a goal (e.g. "exam in 12 days"), your subjects, and a syllabus, and it builds a prioritized day-by-day study plan. When you miss tasks and fall behind — which happens to basically every student — it doesn't just sit there. Rescue Mode analyzes what's left, rebuilds the schedule, and explains what changed and why.

## The core loop

```
Goal → Plan → Action → Evidence → Adaptation
```

1. Set a goal, subjects, and available study time
2. Paste your syllabus — AI structures it into topics
3. Get a prioritized plan with a single "next best action"
4. Complete or miss tasks
5. Fall behind → Rescue Mode rebuilds the plan
6. Take a quiz → weak topics get bumped up in priority
7. Plan keeps adapting as real progress comes in

## How it's built

- **Frontend:** React + TypeScript (TanStack Start), generated and iterated on with [Lovable](https://lovable.dev)
- **Backend:** Supabase (Postgres, RLS, server functions)
- **AI:** Gemini, used specifically for syllabus parsing, task-reason explanations, the Rescue Mode "what changed" narration, and quiz generation
- **Priority ranking is deterministic**, not AI-decided — a rules-based formula (deadline pressure + syllabus weight + weak topics + backlog) ranks tasks, so the plan stays stable and predictable even if an AI call is slow or fails. AI is used for parsing and explaining, not for deciding order.

## Status

Competition prototype built in a 36-hour build window (22–23 August 2026). Not a production app — no real auth yet, single demo profile, scoped for a live judged demo rather than general release.

## Running locally

```bash
git clone <this-repository-url>
cd ai-study-planner
npm i
npm run dev
```
