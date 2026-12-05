"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useT } from "./i18n-provider";
import { Badge, Button, EmptyState } from "./ui";
import { Icon } from "./icons";
import { StageDetail } from "./stage-detail";
import { StageStrip } from "./stage-strip";
import { ProgressJournal } from "./progress-journal";
import { TaskManage, manageable, type Assignee } from "./task-manage";
import {
  daysUntil,
  formatDate,
  formatDateTime,
  formatBytes,
  formatNumber,
  localDay,
} from "@/lib/format";
import { REPORTING_STATUSES } from "@/lib/metrics";
import {
  NEUTRAL_TONE,
  priorityTone,
  statusTone,
  type Priority,
  type TaskRow,
} from "@/lib/types";
import type { MessageKey } from "@/lib/i18n";

/** `report` is read-only: one person's finished work, opened from the report. */
export type TaskVariant =
  | "inbox"
  | "execute"
  | "review"
  | "sent"
  | "overdue"
  | "report"
  /** Read-only: anybody's assignment, seen from the organisation's list. */
  | "org";

/** Past its deadline and still in play — a closed task is never "late". */
function isOverdue(task: TaskRow): boolean {
  const left = daysUntil(task.deadline);
  return (
    left !== null &&
    left < 0 &&
    task.status !== "BAJARILDI" &&
    task.status !== "RAD_ETILDI"
  );
}

/** Finished after its deadline day, judged by the Assembly's calendar. */
function finishedLate(task: TaskRow): boolean {
  if (!task.completed_at || !task.deadline) return false;
  const day = localDay(task.completed_at);
  return day !== null && day > task.deadline;
}

type Action = "accept" | "reject" | "start" | "submit" | "approve" | "return";

/** Actions that open a comment box before they fire. */
const NEEDS_COMMENT: Action[] = ["submit", "return", "reject"];

function actionsFor(variant: TaskVariant, status: string): Action[] {
  if (variant === "inbox") return status === "YANGI" ? ["accept", "reject"] : [];
  if (variant === "execute") {
    if (status === "QABUL_QILINDI" || status === "QAYTARILDI")
      return ["start", "submit"];
    if (status === "BAJARILMOQDA") return ["submit"];
    return [];
  }
  if (variant === "review")
    return status === "TEKSHIRUVDA" ? ["approve", "return"] : [];
  // A late task can be sitting at any stage, so offer whatever moves it on.
  if (variant === "overdue") {
    if (status === "YANGI") return ["accept", "reject"];
    if (status === "QABUL_QILINDI" || status === "QAYTARILDI")
      return ["start", "submit"];
    if (status === "BAJARILMOQDA") return ["submit"];
    return [];
  }
  return [];
}

const ACTION_LABEL: Record<Action, MessageKey> = {
  accept: "action.accept",
  reject: "action.reject",
  start: "action.start",
  submit: "action.submit",
  approve: "action.approve",
  return: "action.return",
};

/**
 * Approving the middle of a chain hands the work on; approving the last stage
 * closes it. Same button, two different consequences — so it has to say which
 * one, or whoever approves stage 1 of 3 will believe the job is finished.
 */
function actionLabel(action: Action, task: TaskRow): MessageKey {
  if (action === "approve" && task.current_stage < task.stage_count)
    return "chain.approveNext";
  return ACTION_LABEL[action];
}

const ACTION_STYLE: Record<Action, string> = {
  accept: "bg-navy-900 text-white hover:bg-navy-800 dark:bg-navy-600 dark:hover:bg-navy-500",
  reject: "border hover:bg-[var(--surface)]",
  start: "border hover:bg-[var(--surface)]",
  submit: "bg-navy-900 text-white hover:bg-navy-800 dark:bg-navy-600 dark:hover:bg-navy-500",
  approve: "bg-emerald-600 text-white hover:bg-emerald-700",
  return: "border hover:bg-[var(--surface)]",
};

/**
 * Withdrawing a task you sent by mistake. Offered only where it is honest: on
 * the list of what you sent, while the assignee has not touched it yet. Once
 * they accept, the task is part of their record and the right move is to close
 * it with a comment.
 */
function canWithdraw(variant: TaskVariant, status: string): boolean {
  return variant === "sent" && status === "YANGI";
}

function TaskCard({
  task,
  variant,
  people,
}: {
  task: TaskRow;
  variant: TaskVariant;
  people?: Assignee[];
}) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // Opened from the "write a report" shortcut, the journal arrives with its
  // form already out, so the shortcut is one tap and not two.
  const [writeNow, setWriteNow] = useState(false);
  const [pendingAction, setPendingAction] = useState<Action | null>(null);
  const [comment, setComment] = useState("");
  // Only handing in a result carries a file, so the picker lives with the
  // comment box and is cleared with it.
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const actions = actionsFor(variant, task.status);
  // The holder's own lists only; the server checks the same rule.
  const canReport =
    (variant === "execute" || variant === "overdue") &&
    task.kind === "MUDDATSIZ" &&
    REPORTING_STATUSES.includes(task.status);
  const left = daysUntil(task.deadline);
  // In the report this person's part is done; if a chain is still running
  // late after them, that lateness is not theirs to wear on this card.
  const overdue = variant !== "report" && isOverdue(task);
  // Two presses, not a modal: the second press is the confirmation, and it
  // says what it will do rather than asking "are you sure?".
  const [confirmDelete, setConfirmDelete] = useState(false);
  // The author's edit / reassign / reopen share the action row; while one of
  // their forms is open, withdrawing steps aside.
  const manages = variant === "sent" && !!people && manageable(task, people);
  const [managing, setManaging] = useState(false);

  async function withdraw() {
    setBusy(true);
    setError(null);
    const response = await fetch(`/api/tasks/${task.id}/delete`, {
      method: "POST",
    });
    setBusy(false);
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      setError(
        data.error === "ALREADY_STARTED"
          ? t("tasks.deleteTooLate")
          : t("common.error"),
      );
      setConfirmDelete(false);
      return;
    }
    router.refresh();
  }

  async function fire(action: Action, withComment: string) {
    setBusy(true);
    setError(null);

    // Multipart only when there is a file: the route reads both shapes, and a
    // bare verb has no reason to travel as a form.
    let response: Response;
    if (action === "submit" && file) {
      const form = new FormData();
      form.append("action", action);
      form.append("comment", withComment);
      form.append("file", file);
      response = await fetch(`/api/tasks/${task.id}`, {
        method: "POST",
        body: form,
      });
    } else {
      response = await fetch(`/api/tasks/${task.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, comment: withComment }),
      });
    }

    setBusy(false);
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      setError(
        data.error === "TOO_LARGE"
          ? t("tasks.fileTooLarge")
          : data.error === "RESULT_REQUIRED"
            ? t("tasks.resultRequired")
            : data.error === "REASON_REQUIRED"
              ? t("tasks.reasonRequired")
              : t("common.error"),
      );
      return;
    }
    setPendingAction(null);
    setComment("");
    setFile(null);
    router.refresh();
  }

  function onAction(action: Action) {
    if (NEEDS_COMMENT.includes(action)) {
      setPendingAction(action);
      setOpen(true);
      return;
    }
    void fire(action, "");
  }

  const counterpart =
    variant === "inbox" ||
    variant === "execute" ||
    variant === "overdue" ||
    variant === "report"
      ? { label: t("tasks.from"), name: task.from_name, login: task.from_login }
      : { label: t("tasks.to"), name: task.to_name, login: task.to_login };

  return (
    <article className="panel animate-rise p-4 lg:p-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="muted font-mono text-[11px] font-semibold">
              {task.code}
            </span>
            <Badge className={statusTone(task.status)}>
              {t(`status.${task.status}` as MessageKey)}
            </Badge>
            <Badge className={priorityTone(task.priority)}>
              {t(`priority.${task.priority}` as MessageKey)}
            </Badge>
            {/* Only the long kind is marked. Most work is weekly, and a chip on
                every card would say the same thing everywhere and so say
                nothing. */}
            {task.scope === "UMUMIY" && (
              <Badge className="bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-400/30">
                {t("scope.UMUMIY")}
              </Badge>
            )}
            {task.kind === "MUDDATSIZ" && (
              <Badge className={NEUTRAL_TONE}>{t("kind.MUDDATSIZ")}</Badge>
            )}
            {/* Its own word and its own colour (TZ 3.2): quiet open-ended work
                is not late work, and reading it as rose would say it was. */}
            {task.is_silent && (
              <Badge className="bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/30">
                <Icon name="clock" className="mr-1 size-3" />
                {t("tasks.silent")}
              </Badge>
            )}
            {overdue && (
              <Badge className="bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-400/30">
                <Icon name="alert" className="mr-1 size-3" />
                {t("tasks.overdue")}
              </Badge>
            )}
            {variant === "report" && finishedLate(task) && (
              <Badge className="bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/30">
                <Icon name="clock" className="mr-1 size-3" />
                {t("report.finishedLate")}
              </Badge>
            )}
          </div>

          <StageStrip
            names={(task.stage_names ?? "").split(",").filter(Boolean)}
            current={task.current_stage}
            total={task.stage_count}
          />

          <h3 className="mt-2 text-[15px] font-semibold leading-snug">
            {task.title}
          </h3>

          {/* Sits in the collapsed card, not behind "details": this is the one
              thing the executor has to read before touching the task again. */}
          {task.return_comment && (
            <div className="mt-2 rounded-xl border-l-2 border-orange-500 bg-orange-50 px-3 py-2 dark:bg-orange-500/10">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-orange-700 dark:text-orange-300">
                <Icon name="alert" className="mr-1 inline size-3" />
                {t("tasks.returnReason")}
              </p>
              <p className="mt-1 whitespace-pre-line text-sm leading-relaxed">
                {task.return_comment}
              </p>
            </div>
          )}

          <div className="muted mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            {/* On the organisation's list neither side is "me", so both are
                named: who handed it out, and who holds it. */}
            {variant === "org" && (
              <span>
                {t("tasks.from")}: <span className="font-medium">{task.from_name}</span>
              </span>
            )}
            <span>
              {counterpart.label}:{" "}
              <span className="font-medium">{counterpart.name}</span>{" "}
              <span className="font-mono">@{counterpart.login}</span>
            </span>
            {variant === "org" && task.to_department && (
              <span>{t(`dept.${task.to_department}` as MessageKey).split(" — ")[0]}</span>
            )}
            {/* Open-ended work has no date to count down to; what matters is
                when it was last reported on, and how often it should be. */}
            {task.kind === "MUDDATSIZ" ? (
              <>
                <span className="inline-flex items-center gap-1">
                  <Icon name="clock" className="size-3.5" />
                  {t("progress.last")}:{" "}
                  {task.last_report_at ? formatDate(task.last_report_at) : t("progress.never")}
                </span>
                {/* Its own item in the row, so on a phone it wraps whole
                    instead of splitting the line above into two columns. */}
                <span>{t(`rhythm.short.${task.report_rhythm ?? "WEEKLY"}` as MessageKey)}</span>
              </>
            ) : (
              <span className="inline-flex items-center gap-1">
                <Icon name="clock" className="size-3.5" />
                {task.deadline ? formatDate(task.deadline) : t("tasks.noDeadline")}
                {left !== null &&
                  left >= 0 &&
                  task.status !== "BAJARILDI" &&
                  !task.completed_at && (
                    <span className="ml-1">
                      ({left} {t("tasks.daysLeft")})
                    </span>
                  )}
              </span>
            )}
            {task.kind === "MUDDATSIZ" && task.target_value !== null && (
              <span className="tabular-nums">
                {formatNumber(task.last_metric ?? 0)} / {formatNumber(task.target_value)}
                {task.target_unit ? ` ${task.target_unit}` : ""} ·{" "}
                {Math.min(100, Math.round(((task.last_metric ?? 0) / task.target_value) * 100))}%
              </span>
            )}
            {task.completed_at && (
              <span className="inline-flex items-center gap-1">
                <Icon name="check" className="size-3.5" />
                {t("report.done")}: {formatDate(task.completed_at)}
              </span>
            )}
            {task.loyiha_name && (
              <span className="truncate">
                {t("tasks.project")}: {task.loyiha_name}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canReport && !open && (
            <button
              type="button"
              onClick={() => {
                setWriteNow(true);
                setOpen(true);
              }}
              className="rounded-lg border px-2.5 py-1.5 text-xs font-medium transition hover:bg-[var(--surface)]"
            >
              {t("progress.add")}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setWriteNow(false);
              setOpen((v) => !v);
            }}
            className="muted rounded-lg border px-2.5 py-1.5 text-xs font-medium transition hover:bg-[var(--surface)]"
          >
            {t("action.details")}
          </button>
        </div>
      </div>

      {open && (
        <div className="mt-4 space-y-3 border-t pt-4 text-sm">
          {/* What the person before handed in. Without it a handover means
              nothing: the next person cannot see what they are continuing. */}
          {task.stage_count > 1 && task.prev_result_comment && (
            <div>
              <p className="muted mb-1 text-[11px] font-semibold uppercase tracking-wide">
                {t("chain.prevResult")}
              </p>
              <p className="whitespace-pre-line rounded-xl bg-[var(--surface)] px-3 py-2 leading-relaxed">
                {task.prev_result_comment}
              </p>
              {/* Outside the overline: a person's name set in all caps over
                  two lines reads as shouting, not as attribution. */}
              {task.prev_stage_name && (
                <p className="muted mt-1 text-[11px]">
                  {t("chain.prevBy")}: {task.prev_stage_name}
                </p>
              )}
            </div>
          )}
          {task.stage_instruction && (
            <div>
              <p className="muted mb-1 text-[11px] font-semibold uppercase tracking-wide">
                {t("chain.myPart")}
              </p>
              <p className="whitespace-pre-line leading-relaxed">
                {task.stage_instruction}
              </p>
            </div>
          )}
          {task.description && (
            <div>
              <p className="muted mb-1 text-[11px] font-semibold uppercase tracking-wide">
                {t("tasks.description")}
              </p>
              <p className="leading-relaxed">{task.description}</p>
            </div>
          )}
          {task.result_comment && (
            <div>
              <p className="muted mb-1 text-[11px] font-semibold uppercase tracking-wide">
                {t("tasks.result")}
              </p>
              <p className="rounded-xl bg-[var(--surface)] px-3 py-2 leading-relaxed">
                {task.result_comment}
              </p>
            </div>
          )}
          {task.stage_count > 1 && <StageDetail taskId={task.id} />}
          {task.kind === "MUDDATSIZ" && (
            <ProgressJournal
              taskId={task.id}
              canReport={canReport}
              unit={task.target_unit}
              initiallyWriting={writeNow}
            />
          )}
          {/* The file opens to the task's own people only (author, holder,
              reviewer). On the Assembly-wide list the viewer is usually none
              of them, so the name is shown without a link that would refuse. */}
          {task.result_file_name && variant === "org" && (
            <p className="muted flex items-center gap-2 text-xs">
              <Icon name="file" className="size-4 shrink-0" />
              <span className="min-w-0 truncate">{task.result_file_name}</span>
              <span className="shrink-0">· {t("tasks.fileParticipants")}</span>
            </p>
          )}
          {task.result_file_name && variant !== "org" && (
            <a
              href={`/api/tasks/${task.id}/result-file`}
              className="flex items-center gap-2 rounded-xl border px-3 py-2 transition hover:bg-[var(--surface)]"
            >
              <Icon name="file" className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">
                {task.result_file_name}
              </span>
              <span className="muted shrink-0 text-xs tabular-nums">
                {formatBytes(task.result_file_size)}
              </span>
            </a>
          )}
          <p className="muted text-xs">
            {t("tasks.created")}: {formatDateTime(task.created_at)}
            {task.submitted_at
              ? ` · ${t("action.submit")}: ${formatDateTime(task.submitted_at)}`
              : ""}
          </p>
        </div>
      )}

      {pendingAction && (
        <div className="mt-4 space-y-2 border-t pt-4">
          {pendingAction === "submit" && (
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm transition hover:bg-[var(--surface)]">
              <Icon name="paperclip" className="size-4 shrink-0" />
              <span className={`min-w-0 flex-1 truncate ${file ? "" : "muted"}`}>
                {file ? file.name : t("tasks.attachResult")}
              </span>
              {file && (
                <span className="muted shrink-0 text-xs tabular-nums">
                  {formatBytes(file.size)}
                </span>
              )}
              <input
                type="file"
                className="sr-only"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </label>
          )}
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={3}
            autoFocus
            placeholder={
              pendingAction === "submit"
                ? t("form.resultPlaceholder")
                : t("form.commentPlaceholder")
            }
            className="w-full rounded-xl border bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-navy-500"
          />
          {/* Every action that opens this box needs words (TZ 3.4); the
              button waits for them, and this line says why it is waiting. */}
          {!comment.trim() && (
            <p className="muted text-[11px]">
              {t(pendingAction === "submit" ? "tasks.resultRequired" : "tasks.reasonRequired")}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || !comment.trim()}
              onClick={() => void fire(pendingAction, comment)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition disabled:opacity-60 ${ACTION_STYLE[pendingAction]}`}
            >
              {t(actionLabel(pendingAction, task))}
            </button>
            <button
              type="button"
              onClick={() => setPendingAction(null)}
              className="rounded-xl border px-3.5 py-2 text-xs font-medium transition hover:bg-[var(--surface)]"
            >
              {t("action.cancel")}
            </button>
          </div>
        </div>
      )}

      {!pendingAction && (actions.length > 0 || canWithdraw(variant, task.status) || manages) && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-4">
          {actions.map((action) => (
            <button
              key={action}
              type="button"
              disabled={busy}
              onClick={() => onAction(action)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition disabled:opacity-60 ${ACTION_STYLE[action]}`}
            >
              {t(actionLabel(action, task))}
            </button>
          ))}

          {manages && people && (
            <TaskManage task={task} people={people} onModeChange={setManaging} />
          )}

          {canWithdraw(variant, task.status) && !managing &&
            (confirmDelete ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void withdraw()}
                  className="ml-auto rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-60"
                >
                  {t("tasks.deleteConfirm")}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmDelete(false)}
                  className="muted rounded-xl border px-3.5 py-2 text-xs font-medium transition disabled:opacity-60"
                >
                  {t("ai.cancelEdit")}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmDelete(true)}
                className="muted ml-auto inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition hover:border-rose-500/50 hover:text-rose-600 disabled:opacity-60 dark:hover:text-rose-400"
              >
                <Icon name="trash" className="size-3.5" />
                {t("tasks.delete")}
              </button>
            ))}
        </div>
      )}

      {error && <p className="mt-2 text-xs text-rose-600">{error}</p>}
    </article>
  );
}

/* ------------------------------------------------------------------ */
/* Filter bar                                                          */
/* ------------------------------------------------------------------ */

type Filter = "ALL" | "OVERDUE" | Priority;

/**
 * Lateness first, then priority from loudest to quietest — the order someone
 * scanning a backlog actually wants to triage in.
 */
const FILTERS: { key: Filter; label: MessageKey }[] = [
  { key: "ALL", label: "tasks.filter.all" },
  { key: "OVERDUE", label: "tasks.overdue" },
  { key: "KRITIK", label: "priority.KRITIK" },
  { key: "YUQORI", label: "priority.YUQORI" },
  { key: "ORTA", label: "priority.ORTA" },
  { key: "PAST", label: "priority.PAST" },
];

/** Rows rendered before the "show more" button appears. */
const PAGE = 12;

function matches(task: TaskRow, filter: Filter): boolean {
  if (filter === "ALL") return true;
  if (filter === "OVERDUE") return isOverdue(task);
  return task.priority === filter;
}

export function TaskList({
  tasks,
  variant,
  emptyText,
  filterable = true,
  people,
}: {
  tasks: TaskRow[];
  variant: TaskVariant;
  emptyText: string;
  /** Who the author may hand work to — turns on edit / reassign / reopen. */
  people?: Assignee[];
  /** Off where the page itself is already one filtered slice (e.g. overdue). */
  filterable?: boolean;
}) {
  const t = useT();
  const [filter, setFilter] = useState<Filter>("ALL");
  // An uncapped list turned the assign page into a 14,000-pixel scroll on a
  // phone. Show a screenful, then let the reader ask for more.
  const [shown, setShown] = useState(PAGE);

  if (tasks.length === 0) return <EmptyState text={emptyText} />;

  const visible = tasks.filter((task) => matches(task, filter));
  const page = visible.slice(0, shown);

  return (
    <div className="space-y-3">
      {filterable && (
        <div className="flex flex-wrap gap-2">
          {FILTERS.map(({ key, label }) => {
            const count = tasks.filter((task) => matches(task, key)).length;
            const active = key === filter;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                // An empty bucket stays visible (its zero is information) but
                // is not a dead end you can click into.
                disabled={count === 0 && !active}
                onClick={() => setFilter(key)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition duration-150 disabled:cursor-not-allowed disabled:opacity-40 ${
                  active
                    ? "bg-navy-900 text-white dark:bg-navy-600"
                    : "panel hover:bg-[var(--surface)]"
                }`}
              >
                {t(label)}
                <span
                  className={`rounded-full px-1.5 text-[10px] tabular-nums ${
                    active ? "bg-white/20" : "bg-[var(--surface)]"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {visible.length === 0 ? (
        <EmptyState text={t("tasks.filter.empty")} />
      ) : (
        <>
          {page.map((task) => (
            <TaskCard key={task.id} task={task} variant={variant} people={people} />
          ))}
          {visible.length > page.length && (
            <Button
              variant="secondary"
              block
              onClick={() => setShown((count) => count + PAGE)}
            >
              {t("tasks.showMore")} · {visible.length - page.length}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
