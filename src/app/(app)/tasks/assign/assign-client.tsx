"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { useT } from "@/components/i18n-provider";
import { Icon } from "@/components/icons";
import { Badge, DateField, FIELD, Select } from "@/components/ui";
import { ChainRow, type ChainStage } from "@/components/chain-row";
import { TaskList } from "@/components/task-list";
import type { Assignee } from "@/components/task-manage";
import { initials } from "@/lib/format";
import {
  PRIORITIES,
  REPORT_RHYTHMS,
  TASK_KINDS,
  TASK_STATUSES,
  priorityTone,
  statusTone,
  type Priority,
  type ReportRhythm,
  type TaskKind,
  type TaskRow,
  TASK_SCOPES,
  type TaskScope,
  isManager,
  type Role,
} from "@/lib/types";
import type { MessageKey } from "@/lib/i18n";
import { priorityRefusal, type PriorityRoom } from "@/lib/priority-rules";

export interface Candidate {
  id: number;
  login: string;
  full_name: string;
  role: string;
  position: string | null;
  group: string;
}

/** The head who answers for a department — what "send it to GR" means. */
export interface DepartmentHead {
  department: string;
  id: number;
  full_name: string;
}

export interface ProjectOption {
  id: number;
  code: string;
  name: string;
}

/** Matches MAX_STAGES on the server, which is the rule that actually holds. */
const MAX_STAGES = 8;

/** Server refusals worth naming. Anything else is a generic failure. */
const CHAIN_ERROR: Record<string, MessageKey> = {
  TOO_MANY_STAGES: "chain.max",
  ADJACENT_DUPLICATE: "chain.duplicate",
  CHAIN_AND_MANY: "many.notWithChain",
  BAD_REVIEWER: "reviewer.bad",
  SELF_REVIEW: "reviewer.self",
  RATE_LIMITED: "many.rateLimited",
  FORBIDDEN: "chain.forbidden",
  REQUIRED: "form.required",
  DEADLINE_REQUIRED: "form.deadlineRequired",
  KRITIK_LIMIT: "priority.full.KRITIK",
  YUQORI_LIMIT: "priority.full.YUQORI",
};

/**
 * Tab order for the "who you can assign to" strip.
 *
 * My own team first because it is the common case, then the departments, then
 * the two lead rosters, and leadership last: handing work upward is rare and
 * should read as the deliberate thing it is. `NO_DEPT` sits at the end and is
 * only ever present while somebody is still missing a department — it is a
 * defect made visible rather than a category of person.
 */
const GROUP_ORDER = [
  "TEAM",
  "GR",
  "FR",
  "BR",
  "PR",
  "AI_LAB",
  "UYUSHMA",
  "LOYIHA",
  "LEADERSHIP",
  "NO_DEPT",
];

/** Leadership is marked apart from the rest, as the TZ asks. */
const SET_APART = new Set(["LEADERSHIP", "NO_DEPT"]);

/** Everyone the author may assign to, in one list — the tab before the rest. */
const ALL = "ALL";

function groupLabel(group: string, t: (key: MessageKey) => string): string {
  if (group === ALL) return t("common.all");
  if (group === "TEAM") return t("team.title");
  if (group === "UYUSHMA") return t("role.UYUSHMA_RAISI");
  if (group === "LOYIHA") return t("role.LOYIHA_RAHBARI");
  if (group === "LEADERSHIP") return t("form.leadership");
  if (group === "NO_DEPT") return t("admin.noDepartment");
  return t(`dept.${group}` as MessageKey).split(" — ")[0];
}

export function AssignForm({
  candidates,
  heads,
  projects,
  room,
}: {
  candidates: Candidate[];
  /** One per department whose head this author may assign to. */
  heads: DepartmentHead[];
  projects: ProjectOption[];
  /** What the TZ 3.5 limits are judged against, counted on the server. */
  room: PriorityRoom;
}) {
  const t = useT();
  const router = useRouter();

  const groups = useMemo(() => {
    const present = new Set(candidates.map((c) => c.group));
    return GROUP_ORDER.filter((g) => present.has(g));
  }, [candidates]);

  // "All" comes first whenever there is more than one tab. It opens by default
  // for whoever has no team of their own — the coordinator and the chairman's
  // side reach the whole Assembly, and making them click through five tabs to
  // find a person is the opposite of what the post is for. A head still opens
  // on their own team, the common case.
  const tabs = groups.length > 1 ? [ALL, ...groups] : groups;
  const [group, setGroup] = useState<string>(
    groups.includes("TEAM") ? "TEAM" : (tabs[0] ?? "TEAM"),
  );
  const [query, setQuery] = useState("");
  const [toUserId, setToUserId] = useState<number | null>(null);
  // Empty and off by default: handing work to one person is the common case
  // and must not cost a single extra tap, so the queue does not exist on
  // screen until somebody asks for it.
  const [chainMode, setChainMode] = useState(false);
  const [chain, setChain] = useState<ChainStage[]>([]);
  const [chainNote, setChainNote] = useState<string | null>(null);
  const nextKey = useRef(0);
  // Several recipients: the same assignment, one copy each, so every
  // department accepts and is reviewed on its own. Off by default, and never
  // together with a chain — a chain is one piece of work passed along.
  const [manyMode, setManyMode] = useState(false);
  const [many, setMany] = useState<number[]>([]);
  // Who checks the result: the author by default; another head or the
  // coordinator when the author hands the review over (per task).
  const [reviewerId, setReviewerId] = useState("");
  const reviewers = useMemo(
    () => candidates.filter((candidate) => isManager(candidate.role as Role)),
    [candidates],
  );
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<Priority>("ORTA");
  const [scope, setScope] = useState<TaskScope>("HAFTALIK");
  // TZ 3.1. Deadline-bound by default: most assignments are the person's own
  // to finish, and open-ended work is the deliberate choice.
  const [kind, setKind] = useState<TaskKind>("MUDDATLI");
  const [rhythm, setRhythm] = useState<ReportRhythm>("WEEKLY");
  const [target, setTarget] = useState("");
  const [targetUnit, setTargetUnit] = useState("");
  const [deadline, setDeadline] = useState("");
  const [loyihaId, setLoyihaId] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  // A search looks through everyone, whatever tab is open: somebody typing a
  // name wants that person, not to first guess their department.
  const needle = query.trim().toLowerCase();
  const visible = needle
    ? candidates.filter((c) =>
        [c.full_name, c.login, c.position ?? ""].some((field) =>
          field.toLowerCase().includes(needle),
        ),
      )
    : group === ALL
      ? candidates
      : candidates.filter((c) => c.group === group);
  // Name the department on each row whenever the list mixes departments.
  const mixed = Boolean(needle) || group === ALL;

  /**
   * A tap on a person either chooses them or adds them to the end of the
   * queue. Both refusals are stated on the spot rather than silently ignored:
   * a control that does nothing reads as a broken control.
   */
  function toggleMany(id: number) {
    setMany((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  }

  function pick(candidate: Candidate) {
    if (manyMode) {
      toggleMany(candidate.id);
      return;
    }
    if (!chainMode) {
      setToUserId(candidate.id);
      return;
    }
    setChainNote(null);
    if (chain.length >= MAX_STAGES) {
      setChainNote(t("chain.max"));
      return;
    }
    if (chain[chain.length - 1]?.userId === candidate.id) {
      setChainNote(t("chain.duplicate"));
      return;
    }
    setChain((list) => [
      ...list,
      {
        key: nextKey.current++,
        userId: candidate.id,
        name: candidate.full_name,
        instruction: "",
        reviewNext: false,
      },
    ]);
  }

  function moveStage(index: number, delta: -1 | 1) {
    setChain((list) => {
      const target = index + delta;
      if (target < 0 || target >= list.length) return list;
      const next = [...list];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function toggleManyMode() {
    setManyMode((on) => {
      if (on) setMany([]);
      else {
        setChainMode(false);
        setChain([]);
        setChainNote(null);
        if (toUserId) setMany([toUserId]);
      }
      return !on;
    });
  }

  function toggleChainMode() {
    setManyMode(false);
    setMany([]);
    setChainNote(null);
    setChainMode((on) => {
      if (on) setChain([]);
      // Whoever was already picked becomes the first turn, so switching mode
      // never throws away a choice the author has already made.
      else if (toUserId) {
        const chosen = candidates.find((c) => c.id === toUserId);
        if (chosen)
          setChain([
            {
              key: nextKey.current++,
              userId: chosen.id,
              name: chosen.full_name,
              instruction: "",
              reviewNext: false,
            },
          ]);
      }
      return !on;
    });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const nobody = manyMode
      ? many.length === 0
      : chainMode
        ? chain.length === 0
        : !toUserId;
    if (!title.trim() || nobody) {
      setMessage({ ok: false, text: t("form.required") });
      return;
    }
    if (kind === "MUDDATLI" && !deadline) {
      setMessage({ ok: false, text: t("form.deadlineRequired") });
      return;
    }
    setBusy(true);
    setMessage(null);
    const response = await fetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        description,
        priority,
        scope,
        kind,
        // Open-ended work carries no date, even one typed before the kind
        // was switched.
        deadline: kind === "MUDDATLI" ? deadline || null : null,
        reportRhythm: kind === "MUDDATSIZ" ? rhythm : null,
        targetValue: kind === "MUDDATSIZ" && target.trim() ? target.trim() : null,
        targetUnit:
          kind === "MUDDATSIZ" && target.trim() ? targetUnit.trim() || null : null,
        loyihaId: loyihaId ? Number(loyihaId) : null,
        reviewerId: reviewerId ? Number(reviewerId) : null,
        // One shape or the other, never both: a chain of one is what a plain
        // assignment already is on the server.
        ...(manyMode
          ? { toUserIds: many }
          : chainMode && chain.length > 0
          ? {
              stages: chain.map((stage) => ({
                toUserId: stage.userId,
                instruction: stage.instruction.trim() || null,
                reviewNext: stage.reviewNext,
              })),
            }
          : { toUserId }),
      }),
    });
    setBusy(false);
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      const key = data.error ? CHAIN_ERROR[data.error] : undefined;
      setMessage({ ok: false, text: key ? t(key) : t("common.error") });
      return;
    }
    setTitle("");
    setDescription("");
    setDeadline("");
    setLoyihaId("");
    setReviewerId("");
    setScope("HAFTALIK");
    setToUserId(null);
    setChain([]);
    setChainMode(false);
    setChainNote(null);
    setMany([]);
    setManyMode(false);
    setMessage({ ok: true, text: t("form.success") });
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="panel p-5 xl:sticky xl:top-24">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Icon name="plus" className="size-4" />
        {t("form.newTask")}
      </h2>

      {/* Departments you can assign to */}
      <div className="mt-4 flex flex-wrap gap-1.5">
        {tabs.map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={g === group}
            onClick={() => {
              setGroup(g);
              setQuery("");
              setToUserId(null);
            }}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition duration-150 ${
              g === group
                ? "bg-navy-900 text-white dark:bg-navy-600"
                : SET_APART.has(g)
                  ? "border border-amber-500/50 text-amber-700 hover:bg-[var(--surface)] dark:text-amber-400"
                  : "border hover:bg-[var(--surface)]"
            }`}
          >
            {groupLabel(g, t)}
            <span className="ml-1.5 opacity-60">
              {g === ALL ? candidates.length : candidates.filter((c) => c.group === g).length}
            </span>
          </button>
        ))}
      </div>

      {/* One assignment can pass through several people in turn. Off by
          default — the toggle is the only thing this feature adds to the
          screen until somebody switches it on. */}
      <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 transition duration-150 hover:bg-[var(--surface)]">
        <input
          type="checkbox"
          checked={chainMode}
          onChange={toggleChainMode}
          className="mt-0.5 size-4 shrink-0 accent-navy-700"
        />
        <span className="min-w-0">
          <span className="block text-xs font-semibold leading-snug">
            {t("chain.enable")}
          </span>
          <span className="muted block text-[11px] leading-snug">
            {t("chain.hint")}
          </span>
        </span>
      </label>

      <label className="mt-2 flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 transition duration-150 hover:bg-[var(--surface)]">
        <input
          type="checkbox"
          checked={manyMode}
          onChange={toggleManyMode}
          className="mt-0.5 size-4 shrink-0 accent-navy-700"
        />
        <span className="min-w-0">
          <span className="block text-xs font-semibold leading-snug">
            {t("many.enable")}
          </span>
          <span className="muted block text-[11px] leading-snug">
            {t("many.hint")}
          </span>
        </span>
      </label>

      {/* "To GR, FR and PR" in one tap each: a department is reached
          through the head who answers for it. */}
      {manyMode && heads.length > 0 && (
        <div className="mt-3">
          <p className="muted mb-1.5 text-[11px] font-semibold uppercase tracking-wide">
            {t("many.departments")}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {heads.map((head) => {
              const on = many.includes(head.id);
              return (
                <button
                  key={head.department}
                  type="button"
                  aria-pressed={on}
                  title={head.full_name}
                  onClick={() => toggleMany(head.id)}
                  className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition duration-150 ${
                    on
                      ? "bg-navy-900 text-white dark:bg-navy-600"
                      : "border hover:bg-[var(--surface)]"
                  }`}
                >
                  {on && <Icon name="check" className="size-3.5" />}
                  {groupLabel(head.department, t)}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Search, once the list is long enough to need it. */}
      {candidates.length > 6 && (
        <label className="mt-3 block">
          <span className="sr-only">{t("assign.search")}</span>
          <span className="relative block">
            <span className="muted pointer-events-none absolute inset-y-0 left-0 grid w-9 place-items-center">
              <Icon name="search" className="size-4" />
            </span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("assign.search")}
              className={`${FIELD} pl-9`}
            />
          </span>
        </label>
      )}

      {/* Executor picker */}
      <div
        className={`scroll-thin mt-3 space-y-1 overflow-y-auto pr-1 ${
          mixed ? "max-h-80" : "max-h-56"
        }`}
      >
        {visible.length === 0 && (
          <p className="muted rounded-xl border border-dashed px-3 py-2.5 text-xs">
            {t("assign.noMatch")}
          </p>
        )}
        {visible.map((candidate) => {
          // In chain mode a person can hold more than one turn (A → B → A is
          // an ordinary rework loop), so the marker is every position they
          // occupy, not a tick.
          const spots = chain
            .map((stage, index) => (stage.userId === candidate.id ? index + 1 : 0))
            .filter(Boolean);
          const chosen = manyMode
            ? many.includes(candidate.id)
            : chainMode
              ? spots.length > 0
              : toUserId === candidate.id;
          return (
            <button
              key={candidate.id}
              type="button"
              onClick={() => pick(candidate)}
              className={`flex w-full items-center gap-3 rounded-xl border p-2.5 text-left transition ${
                chosen
                  ? "border-navy-500 bg-navy-50 dark:bg-navy-900/40"
                  : "hover:bg-[var(--surface)]"
              }`}
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-navy-900 text-[11px] font-bold text-white dark:bg-navy-700">
                {initials(candidate.full_name)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">
                  {candidate.full_name}
                </span>
                <span className="muted block truncate text-xs">
                  {mixed && (
                    <span className="font-semibold text-[var(--ink)]">
                      {groupLabel(candidate.group, t)} ·{" "}
                    </span>
                  )}
                  <span className="font-mono">@{candidate.login}</span>
                  {candidate.position ? ` · ${candidate.position}` : ""}
                </span>
              </span>
              {chainMode
                ? spots.length > 0 && (
                    <span className="shrink-0 rounded-full bg-navy-900 px-2 py-0.5 text-[10px] font-bold tabular-nums text-white dark:bg-navy-600">
                      {spots.join(", ")}
                    </span>
                  )
                : chosen && (
                    <Icon name="check" className="size-4 text-navy-600" />
                  )}
            </button>
          );
        })}
      </div>

      {chainMode && (
        <div className="mt-3">
          {chain.length === 0 ? (
            <p className="muted rounded-xl border border-dashed px-3 py-2.5 text-xs">
              {t("chain.add")}
            </p>
          ) : (
            <>
              <p className="muted mb-1.5 text-[11px] font-semibold uppercase tracking-wide">
                {t("chain.title")}
              </p>
              <ol className="space-y-2">
                {chain.map((stage, index) => (
                  <ChainRow
                    key={stage.key}
                    stage={stage}
                    index={index}
                    isLast={index === chain.length - 1}
                    onChange={(patch) =>
                      setChain((list) =>
                        list.map((item) =>
                          item.key === stage.key ? { ...item, ...patch } : item,
                        ),
                      )
                    }
                    onMove={(delta) => moveStage(index, delta)}
                    onRemove={() =>
                      setChain((list) =>
                        list.filter((item) => item.key !== stage.key),
                      )
                    }
                  />
                ))}
              </ol>
              {/* The order in one line, because the order is the feature. */}
              <p className="mt-2 text-xs leading-relaxed">
                {chain.map((stage) => stage.name).join(" → ")}
                {/* "Bosqich: 3", not "3 bosqich" — the count after the word
                    sidesteps four languages worth of plural agreement. */}
                <span className="muted ml-1.5">
                  · {t("chain.stages")}:{" "}
                  <span className="tabular-nums">{chain.length}</span>
                </span>
              </p>
            </>
          )}
          {chainNote && (
            <p className="mt-2 text-xs text-rose-600 dark:text-rose-400">
              {chainNote}
            </p>
          )}
        </div>
      )}

      {manyMode && (
        <p className="muted mt-3 text-xs">
          {many.length === 0
            ? t("many.none")
            : `${t("many.count")}: `}
          {many.length > 0 && (
            <span className="font-semibold tabular-nums text-[var(--ink)]">{many.length}</span>
          )}
        </p>
      )}

      {/* Fields */}
      <div className="mt-4 space-y-3">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t("form.titlePlaceholder")}
          className={FIELD}
        />
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          placeholder={t("form.descriptionPlaceholder")}
          className={`${FIELD} resize-y`}
        />

        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
          {/* TZ 3.1 first: who the execution depends on decides what follows
              — a deadline, or a report rhythm in its place. */}
          <label className="block sm:col-span-2">
            <span className="muted mb-1.5 block text-[11px] font-semibold uppercase tracking-wide">
              {t("form.kind")}
            </span>
            <Select value={kind} onChange={(e) => setKind(e.target.value as TaskKind)}>
              {TASK_KINDS.map((value) => (
                <option key={value} value={value}>
                  {t(`kind.${value}` as MessageKey)}
                </option>
              ))}
            </Select>
            <span className="muted mt-1 block text-[11px]">
              {t(`kind.${kind}.hint` as MessageKey)}
            </span>
          </label>

          {/* Kind before priority: it decides which list the assignment lands
              in, and priority only orders it once it is there. */}
          <label className="block">
            <span className="muted mb-1.5 block text-[11px] font-semibold uppercase tracking-wide">
              {t("form.scope")}
            </span>
            <Select
              value={scope}
              onChange={(e) => setScope(e.target.value as TaskScope)}
            >
              {TASK_SCOPES.map((value) => (
                <option key={value} value={value}>
                  {t(`scope.${value}` as MessageKey)}
                </option>
              ))}
            </Select>
          </label>

          <label className="block">
            <span className="muted mb-1.5 block text-[11px] font-semibold uppercase tracking-wide">
              {t("form.priority")}
            </span>
            <Select
              value={priority}
              onChange={(e) => setPriority(e.target.value as Priority)}
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p} disabled={priorityRefusal(p, room) !== null}>
                  {t(`priority.${p}` as MessageKey)}
                </option>
              ))}
            </Select>
            {/* A disabled option says why it is disabled (TZ 3.5), in the
                same words the server would refuse with. */}
            {PRIORITIES.filter((p) => priorityRefusal(p, room) !== null).map((p) => (
              <span key={p} className="muted mt-1 block text-[11px]">
                {t(`priority.full.${p}` as MessageKey)}
              </span>
            ))}
          </label>

          {kind === "MUDDATLI" ? (
            <label className="block">
              <span className="muted mb-1.5 block text-[11px] font-semibold uppercase tracking-wide">
                {t("form.deadline")}
              </span>
              <DateField
                value={deadline}
                required
                onChange={(e) => setDeadline(e.target.value)}
              />
              {!deadline && (
                <span className="muted mt-1 block text-[11px]">
                  {t("form.deadlineRequired")}
                </span>
              )}
            </label>
          ) : (
            <label className="block">
              <span className="muted mb-1.5 block text-[11px] font-semibold uppercase tracking-wide">
                {t("form.rhythm")}
              </span>
              <Select
                value={rhythm}
                onChange={(e) => setRhythm(e.target.value as ReportRhythm)}
              >
                {REPORT_RHYTHMS.map((value) => (
                  <option key={value} value={value}>
                    {t(`rhythm.${value}` as MessageKey)}
                  </option>
                ))}
              </Select>
            </label>
          )}

          {/* Optional in the TZ: some open-ended work has a number to reach,
              some only has to be kept moving. With one, progress is a share of
              it; without, only the rhythm is watched. */}
          {kind === "MUDDATSIZ" && (
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2 sm:col-span-2">
              <input
                type="text"
                inputMode="decimal"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder={t("form.target")}
                aria-label={t("form.target")}
                className={FIELD}
              />
              <input
                type="text"
                value={targetUnit}
                maxLength={40}
                onChange={(e) => setTargetUnit(e.target.value)}
                placeholder={t("form.targetUnit")}
                aria-label={t("form.targetUnit")}
                className={FIELD}
              />
            </div>
          )}

          <label className="block sm:col-span-2">
            <span className="muted mb-1.5 block text-[11px] font-semibold uppercase tracking-wide">
              {t("reviewer.label")}
            </span>
            <Select value={reviewerId} onChange={(e) => setReviewerId(e.target.value)}>
              <option value="">{t("reviewer.me")}</option>
              {reviewers.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.full_name} — {t(`role.${person.role}` as MessageKey)}
                </option>
              ))}
            </Select>
            <span className="muted mt-1 block text-[11px]">{t("reviewer.hint")}</span>
          </label>

          <label className="block sm:col-span-2">
            <span className="muted mb-1.5 block text-[11px] font-semibold uppercase tracking-wide">
              {t("form.project")}
            </span>
            <Select
              value={loyihaId}
              onChange={(e) => setLoyihaId(e.target.value)}
            >
              <option value="">{t("form.noProject")}</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.code} — {project.name}
                </option>
              ))}
            </Select>
          </label>
        </div>
      </div>

      {message && (
        <p
          className={`mt-3 rounded-xl px-3 py-2 text-sm font-medium ${
            message.ok
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
              : "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300"
          }`}
        >
          {message.text}
        </p>
      )}

      <button
        type="submit"
        disabled={busy}
        className="mt-4 w-full rounded-xl bg-navy-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-navy-800 disabled:opacity-60 dark:bg-navy-600 dark:hover:bg-navy-500"
      >
        {busy ? t("common.loading") : t("action.create")}
      </button>
    </form>
  );
}

export function SentTasks({
  tasks,
  people,
}: {
  tasks: TaskRow[];
  /** The author's assignable list, for reassigning. */
  people: Assignee[];
}) {
  const t = useT();
  const [status, setStatus] = useState<string>("ALL");

  const counts = useMemo(() => {
    const map: Record<string, number> = { ALL: tasks.length };
    for (const task of tasks) map[task.status] = (map[task.status] ?? 0) + 1;
    return map;
  }, [tasks]);

  const filtered =
    status === "ALL" ? tasks : tasks.filter((task) => task.status === status);

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setStatus("ALL")}
          className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
            status === "ALL"
              ? "bg-navy-900 text-white dark:bg-navy-600"
              : "border hover:bg-[var(--surface)]"
          }`}
        >
          {t("common.all")} {counts.ALL}
        </button>
        {TASK_STATUSES.filter((s) => counts[s]).map((s) => (
          <button key={s} type="button" onClick={() => setStatus(s)}>
            <Badge
              className={`${statusTone(s)} ${
                status === s ? "ring-2" : ""
              } cursor-pointer px-3 py-1.5`}
            >
              {t(`status.${s}` as MessageKey)} {counts[s]}
            </Badge>
          </button>
        ))}
      </div>
      <TaskList
        tasks={filtered}
        variant="sent"
        people={people}
        emptyText={t("tasks.empty.assign")}
      />
    </div>
  );
}

export function PriorityLegend() {
  const t = useT();
  return (
    <div className="flex flex-wrap gap-1.5">
      {PRIORITIES.map((p) => (
        <Badge key={p} className={priorityTone(p)}>
          {t(`priority.${p}` as MessageKey)}
        </Badge>
      ))}
    </div>
  );
}
