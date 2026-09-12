import { Link } from "@tanstack/react-router";
import { CalendarClock, CheckCircle2, Flag, Play, Sparkles, XCircle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { STAGE_LABEL, type DashboardTask } from "@/lib/studentos.queries";

export function ReadinessRing({ value }: { value: number }) {
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - Math.min(100, Math.max(0, value)) / 100);
  return (
    <div className="relative grid size-36 place-items-center">
      <svg className="size-36 -rotate-90" viewBox="0 0 128 128">
        <circle
          cx="64"
          cy="64"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="10"
          className="text-secondary"
        />
        <circle
          cx="64"
          cy="64"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="text-primary transition-[stroke-dashoffset] duration-700"
        />
      </svg>
      <div className="absolute text-center">
        <div className="font-display text-3xl font-semibold">{value}%</div>
        <div className="text-[11px] tracking-wide text-muted-foreground uppercase">Readiness</div>
      </div>
    </div>
  );
}

export function StatTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="glass rounded-2xl p-4">
      <div className="text-[11px] tracking-wide text-muted-foreground uppercase">{label}</div>
      <div className="font-display mt-1 text-2xl font-semibold">{value}</div>
      {hint ? <div className="mt-1 text-xs text-muted-foreground">{hint}</div> : null}
    </div>
  );
}

function stageBadgeVariant(stage: DashboardTask["stage"]) {
  switch (stage) {
    case "complete":
      return "default" as const;
    case "missed":
      return "destructive" as const;
    case "in_progress":
    case "studied":
      return "secondary" as const;
    default:
      return "outline" as const;
  }
}

export function TaskCard({
  task,
  busy,
  onStatus,
}: {
  task: DashboardTask;
  busy: boolean;
  onStatus: (status: "done" | "missed") => void;
}) {
  const stage = task.stage;
  const topicLine = task.topicTitle ?? task.title.replace(/^(study|revise):\s*/i, "");

  return (
    <div className="glass rounded-2xl p-4 transition-colors hover:border-primary/40">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="size-2.5 rounded-full"
              style={{ backgroundColor: task.subjectColor ?? "var(--primary)" }}
            />
            <span className="text-xs text-muted-foreground">{task.subjectName}</span>
            <Badge variant="secondary" className="text-[10px]">
              {task.durationMinutes} min
            </Badge>
            <Badge variant="outline" className="gap-1 text-[10px] capitalize">
              <Flag className="size-2.5" /> {task.priorityLabel}
            </Badge>
            {stage !== "pending" ? (
              <Badge variant={stageBadgeVariant(stage)} className="text-[10px]">
                {STAGE_LABEL[stage]}
              </Badge>
            ) : null}
          </div>
          <h3 className="mt-2 truncate text-base font-medium">{topicLine}</h3>
          <p className="text-xs text-muted-foreground">{task.title}</p>
          {task.reason ? (
            <p className="mt-1 flex items-start gap-1.5 text-sm text-muted-foreground">
              <Sparkles className="mt-0.5 size-3.5 shrink-0 text-accent" />
              {task.reason}
            </p>
          ) : null}
          <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <CalendarClock className="size-3" />
            {task.taskDate} · mastery {Math.round(task.mastery * 100)}%
            {task.studiedMinutes ? ` · studied ${task.studiedMinutes} min` : ""}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {/* Primary CTA adapts to the stage */}
          {stage === "studied" && task.topicId ? (
            <Button asChild size="sm">
              <Link to="/quiz/$topicId" params={{ topicId: task.topicId }} search={{ taskId: task.id }}>
                Take quiz
              </Link>
            </Button>
          ) : stage !== "complete" ? (
            <Button asChild size="sm">
              <Link to="/study/$taskId" params={{ taskId: task.id }}>
                <Play className="size-4" />
                {stage === "in_progress" ? "Resume study" : "Start study"}
              </Link>
            </Button>
          ) : null}

          {task.topicId && stage !== "studied" ? (
            <Button asChild variant="outline" size="sm">
              <Link to="/quiz/$topicId" params={{ topicId: task.topicId }} search={{ taskId: task.id }}>
                Quiz
              </Link>
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="secondary"
            title="Mark missed"
            disabled={busy || task.status === "missed" || task.status === "done"}
            onClick={() => onStatus("missed")}
          >
            <XCircle className="size-4" />
          </Button>
          <Button
            size="sm"
            variant="outline"
            title="Mark done without a session"
            disabled={busy || task.status === "done"}
            onClick={() => onStatus("done")}
          >
            <CheckCircle2 className="size-4" /> Done
          </Button>
        </div>
      </div>
    </div>
  );
}
