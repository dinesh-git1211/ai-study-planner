import { ArrowRight, Minus, MoveRight, Plus, Sparkles } from "lucide-react";

import { AIBadge } from "@/components/studentos/AppShell";
import type { PlanDiffData } from "@/lib/studentos.queries";

type PlanDiffView = NonNullable<PlanDiffData>;
type Session = NonNullable<PlanDiffView["diff"]>["added"][number];
type Moved = NonNullable<PlanDiffView["diff"]>["moved"][number];

function formatDate(value: string) {
  if (!value) return "unscheduled";
  const date = new Date(`${value}T00:00:00.000Z`);
  return date.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function PlanDiff({ plan }: { plan: PlanDiffView }) {
  const diff = plan.diff;

  return (
    <div className="space-y-6">
      <div className="glass rounded-3xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <AIBadge>{plan.kind === "rescue" ? "Rescue narration" : "Plan narration"}</AIBadge>
            <h2 className="mt-3 flex items-center gap-2 text-lg font-semibold">
              <Sparkles className="size-4 text-accent" /> What changed and why
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{plan.summary}</p>
          </div>
          <div className="text-right">
            <div className="text-3xl font-semibold text-primary">{plan.confidence}%</div>
            <div className="text-xs text-muted-foreground">plan confidence</div>
            <div className="mt-1 flex items-center justify-end gap-1 text-xs text-muted-foreground">
              <span>{plan.readinessBefore ?? "—"}%</span>
              <ArrowRight className="size-3" />
              <span className="text-foreground">{plan.readinessAfter}%</span>
              <span>readiness</span>
            </div>
          </div>
        </div>

        {plan.changes.length > 0 ? (
          <ul className="mt-4 space-y-2 text-sm">
            {plan.changes.map((change) => (
              <li key={change} className="flex gap-2 text-muted-foreground">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" />
                <span>{change}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {!diff ? (
        <div className="glass rounded-2xl p-6 text-sm text-muted-foreground">
          A session-level diff isn't available for plan v{plan.version} — it was generated before
          change tracking was added. The narration and confidence above still apply.
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <DiffColumn
            tone="added"
            icon={<Plus className="size-4" />}
            title="Added"
            count={diff.added.length}
            empty="No new sessions."
          >
            {diff.added.map((session, i) => (
              <SessionRow
                key={`${session.title}-${i}`}
                session={session}
                detail={formatDate(session.taskDate)}
              />
            ))}
          </DiffColumn>

          <DiffColumn
            tone="moved"
            icon={<MoveRight className="size-4" />}
            title="Moved"
            count={diff.moved.length}
            empty="Nothing was rescheduled."
          >
            {diff.moved.map((session: Moved, i) => (
              <SessionRow
                key={`${session.title}-${i}`}
                session={session}
                detail={`${formatDate(session.fromDate)} → ${formatDate(session.toDate)}${
                  session.dayShift !== 0
                    ? ` (${session.dayShift > 0 ? "+" : ""}${session.dayShift}d)`
                    : ""
                }`}
              />
            ))}
          </DiffColumn>

          <DiffColumn
            tone="dropped"
            icon={<Minus className="size-4" />}
            title="Dropped"
            count={diff.dropped.length}
            empty="Nothing was dropped."
          >
            {diff.dropped.map((session, i) => (
              <SessionRow
                key={`${session.title}-${i}`}
                session={session}
                detail={
                  session.taskDate ? `was ${formatDate(session.taskDate)}` : "no time left to fit it"
                }
                muted
              />
            ))}
          </DiffColumn>
        </div>
      )}

      {diff ? (
        <p className="text-xs text-muted-foreground">
          {diff.unchanged} session{diff.unchanged === 1 ? "" : "s"} kept exactly as they were ·{" "}
          {plan.sessionCount} total sessions across {plan.daysRemaining} remaining day
          {plan.daysRemaining === 1 ? "" : "s"}.
        </p>
      ) : null}
    </div>
  );
}

const TONES = {
  added: "border-primary/40 text-primary",
  moved: "border-accent/40 text-accent",
  dropped: "border-destructive/40 text-destructive",
} as const;

function DiffColumn({
  tone,
  icon,
  title,
  count,
  empty,
  children,
}: {
  tone: keyof typeof TONES;
  icon: React.ReactNode;
  title: string;
  count: number;
  empty: string;
  children: React.ReactNode;
}) {
  return (
    <div className="glass rounded-2xl p-4">
      <div
        className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium ${TONES[tone]}`}
      >
        {icon}
        {title} · {count}
      </div>
      <div className="mt-3 space-y-2">
        {count === 0 ? (
          <p className="text-sm text-muted-foreground">{empty}</p>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

function SessionRow({
  session,
  detail,
  muted,
}: {
  session: Session;
  detail: string;
  muted?: boolean;
}) {
  return (
    <div className="rounded-xl border border-border/60 px-3 py-2">
      <div className={`truncate text-sm ${muted ? "text-muted-foreground line-through" : ""}`}>
        {session.title}
      </div>
      <div className="mt-0.5 text-xs text-muted-foreground">
        {detail}
        {session.durationMinutes ? ` · ${session.durationMinutes} min` : ""}
      </div>
    </div>
  );
}
