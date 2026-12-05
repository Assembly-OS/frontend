"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useT } from "./i18n-provider";
import { Button, DateField, FIELD, Select } from "./ui";
import { PRIORITIES, type Priority, type TaskRow } from "@/lib/types";
import type { MessageKey } from "@/lib/i18n";

/** Someone the work can be handed to — the author's assignable list. */
export interface Assignee {
  id: number;
  full_name: string;
  /** Department code, or the assign form's group, shown beside the name. */
  group: string;
}

type Mode = "edit" | "reassign" | "reopen";

/** Mirrors MOVABLE in the reassign route; the server holds the rule. */
const MOVABLE = ["YANGI", "QABUL_QILINDI", "BAJARILMOQDA", "QAYTARILDI", "RAD_ETILDI"];
const CLOSED = ["BAJARILDI", "RAD_ETILDI"];

/** Server refusals with words of their own; anything else is generic. */
const ERRORS: Record<string, MessageKey> = {
  FORBIDDEN: "manage.error.forbidden",
  CLOSED: "manage.error.closed",
  BAD_STATE: "manage.error.state",
  SAME_PERSON: "manage.error.same",
  SELF_REVIEW: "reviewer.self",
  ADJACENT_DUPLICATE: "chain.duplicate",
  DEADLINE_REQUIRED: "form.deadlineRequired",
  REASON_REQUIRED: "tasks.reasonRequired",
  REQUIRED: "form.required",
  KRITIK_LIMIT: "priority.full.KRITIK",
  YUQORI_LIMIT: "priority.full.YUQORI",
};

/** Whether any of the three applies to this task at all. */
export function manageable(task: TaskRow, people: Assignee[]): boolean {
  return (
    !CLOSED.includes(task.status) ||
    (MOVABLE.includes(task.status) && people.length > 0) ||
    task.status === "BAJARILDI"
  );
}

/**
 * What the author of an assignment can still do to it once it is out:
 * change its terms, hand it to someone else, or reopen it after approval.
 *
 * Shown only on the author's own list. The routes check the same rights
 * (`/api/tasks/[id]/edit`, `/reassign`, and the `reopen` action), so a stale
 * page offering a button is refused with a reason, not obeyed.
 */
export function TaskManage({
  task,
  people,
  onModeChange,
}: {
  task: TaskRow;
  people: Assignee[];
  /** Told when a form opens or closes, so the row can make room. */
  onModeChange?: (open: boolean) => void;
}) {
  const t = useT();
  const router = useRouter();
  const [mode, setModeState] = useState<Mode | null>(null);
  const setMode = (next: Mode | null) => {
    setModeState(next);
    onModeChange?.(next !== null);
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? "");
  const [deadline, setDeadline] = useState(task.deadline ?? "");
  const [priority, setPriority] = useState<Priority>(task.priority);
  const [toUserId, setToUserId] = useState("");
  const [note, setNote] = useState("");

  const canEdit = !CLOSED.includes(task.status);
  const canMove = MOVABLE.includes(task.status) && people.length > 0;
  const canReopen = task.status === "BAJARILDI";
  if (!canEdit && !canMove && !canReopen) return null;

  function close() {
    setMode(null);
    setError(null);
    setNote("");
  }

  async function send(url: string, body: unknown) {
    setBusy(true);
    setError(null);
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      const key = data.error ? ERRORS[data.error] : undefined;
      setError(key ? t(key) : t("common.error"));
      return;
    }
    close();
    router.refresh();
  }

  function save() {
    const body: Record<string, unknown> = { title, description, priority, note };
    if (task.kind === "MUDDATLI") body.deadline = deadline;
    void send(`/api/tasks/${task.id}/edit`, body);
  }

  const elsewhere = people.filter((person) => person.id !== task.to_user_id);

  return (
    // Lives inside the card's action row (a wrapping flex row): the buttons
    // sit beside the others, and an open form takes the full width below.
    <>
      {mode === null && (
        <>
          {canEdit && (
            <Button variant="secondary" size="md" onClick={() => setMode("edit")}>
              {t("manage.edit")}
            </Button>
          )}
          {canMove && (
            <Button variant="secondary" size="md" icon="users" onClick={() => setMode("reassign")}>
              {t("manage.reassign")}
            </Button>
          )}
          {canReopen && (
            <Button variant="secondary" size="md" onClick={() => setMode("reopen")}>
              {t("manage.reopen")}
            </Button>
          )}
        </>
      )}

      {mode === "edit" && (
        <div className="w-full space-y-3">
          <label className="block">
            <span className="muted mb-1.5 block text-[11px] font-semibold uppercase tracking-wide">
              {t("manage.title")}
            </span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} className={FIELD} />
          </label>
          <label className="block">
            <span className="muted mb-1.5 block text-[11px] font-semibold uppercase tracking-wide">
              {t("tasks.description")}
            </span>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className={`${FIELD} resize-y`}
            />
          </label>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
            {task.kind === "MUDDATLI" ? (
              <label className="block">
                <span className="muted mb-1.5 block text-[11px] font-semibold uppercase tracking-wide">
                  {t("form.deadline")}
                </span>
                <DateField value={deadline} onChange={(e) => setDeadline(e.target.value)} />
              </label>
            ) : (
              <p className="muted self-end text-[11px]">{t("manage.noDeadline")}</p>
            )}
            <label className="block">
              <span className="muted mb-1.5 block text-[11px] font-semibold uppercase tracking-wide">
                {t("form.priority")}
              </span>
              <Select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {t(`priority.${p}` as MessageKey)}
                  </option>
                ))}
              </Select>
            </label>
          </div>
          <NoteField value={note} onChange={setNote} hint={t("manage.noteHint")} />
          <Actions
            busy={busy}
            disabled={!title.trim() || (task.kind === "MUDDATLI" && !deadline)}
            label={t("manage.save")}
            onConfirm={save}
            onCancel={close}
          />
        </div>
      )}

      {mode === "reassign" && (
        <div className="w-full space-y-3">
          <label className="block">
            <span className="muted mb-1.5 block text-[11px] font-semibold uppercase tracking-wide">
              {t("manage.newHolder")}
            </span>
            <Select value={toUserId} onChange={(e) => setToUserId(e.target.value)}>
              <option value="">{t("manage.pick")}</option>
              {elsewhere.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.full_name}
                  {person.group && person.group !== "TEAM" ? ` (${groupName(person.group, t)})` : ""}
                </option>
              ))}
            </Select>
            <span className="muted mt-1 block text-[11px]">{t("manage.reassignHint")}</span>
          </label>
          <NoteField value={note} onChange={setNote} hint={t("manage.noteHint")} />
          <Actions
            busy={busy}
            disabled={!toUserId}
            label={t("manage.reassign")}
            onConfirm={() =>
              void send(`/api/tasks/${task.id}/reassign`, { toUserId: Number(toUserId), note })
            }
            onCancel={close}
          />
        </div>
      )}

      {mode === "reopen" && (
        <div className="w-full space-y-3">
          <NoteField value={note} onChange={setNote} hint={t("manage.reopenHint")} required />
          <Actions
            busy={busy}
            disabled={!note.trim()}
            label={t("manage.reopen")}
            onConfirm={() =>
              void send(`/api/tasks/${task.id}`, { action: "reopen", comment: note })
            }
            onCancel={close}
          />
        </div>
      )}

      {error && (
        <p role="alert" className="w-full text-xs text-rose-600 dark:text-rose-400">
          {error}
        </p>
      )}
    </>
  );
}

function groupName(group: string, t: (key: MessageKey) => string): string {
  if (["GR", "FR", "BR", "PR", "AI_LAB"].includes(group))
    return t(`dept.${group}` as MessageKey).split(" — ")[0];
  return "";
}

function NoteField({
  value,
  onChange,
  hint,
  required = false,
}: {
  value: string;
  onChange: (value: string) => void;
  hint: string;
  required?: boolean;
}) {
  const t = useT();
  return (
    <label className="block">
      <span className="muted mb-1.5 block text-[11px] font-semibold uppercase tracking-wide">
        {t(required ? "manage.reason" : "manage.note")}
      </span>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={2}
        className={`${FIELD} resize-y`}
      />
      <span className="muted mt-1 block text-[11px]">{hint}</span>
    </label>
  );
}

function Actions({
  busy,
  disabled,
  label,
  onConfirm,
  onCancel,
}: {
  busy: boolean;
  disabled: boolean;
  label: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-wrap gap-2">
      <Button size="md" disabled={busy || disabled} onClick={onConfirm}>
        {busy ? t("common.loading") : label}
      </Button>
      <Button variant="secondary" size="md" disabled={busy} onClick={onCancel}>
        {t("action.cancel")}
      </Button>
    </div>
  );
}
