import type { createTranslator, MessageKey } from "@/lib/i18n";
import type { TaskGroupProgress } from "@/lib/queries";
import { statusTone } from "@/lib/types";
import { formatDate, percent } from "@/lib/format";
import { Badge, Panel, ProgressBar } from "./ui";
import { Icon } from "./icons";

type T = ReturnType<typeof createTranslator>;

/** Copies listed per group; a twenty-way fan-out would otherwise fill a phone. */
const SHOWN = 6;

/**
 * "3 of 4 departments done": each assignment sent to several recipients, with
 * how far along it is and where every copy stands. Server-rendered — it is a
 * read-out, the copies themselves are acted on from the lists below it.
 *
 * Renders nothing when there are no groups: an empty panel on a page whose
 * author never fans work out would be a box with nothing to say.
 */
export function TaskGroups({
  groups,
  t,
  showAuthor = false,
}: {
  groups: TaskGroupProgress[];
  t: T;
  /** On the Assembly-wide page the author is not "me", so name them. */
  showAuthor?: boolean;
}) {
  if (groups.length === 0) return null;

  const dept = (code: string | null) =>
    code ? t(`dept.${code}` as MessageKey).split(" — ")[0] : t("admin.noDepartment");

  return (
    <Panel title={t("groups.title")}>
      <ul className="divide-y px-4 lg:px-5">
        {groups.map((group) => {
          const share = percent(group.done, group.total);
          const complete = group.done === group.total;
          return (
            <li key={group.id} className="py-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="min-w-0 flex-1 basis-56 text-sm font-semibold">{group.title}</h3>
                <span
                  className={`text-xs font-semibold tabular-nums ${
                    complete ? "text-emerald-700 dark:text-emerald-300" : ""
                  }`}
                >
                  {group.done} / {group.total} {t("groups.done")}
                </span>
              </div>
              <p className="muted mt-0.5 text-[11px]">
                {showAuthor ? `${group.from_name} · ` : ""}
                {formatDate(group.created_at)}
              </p>
              <div className="mt-2">
                <ProgressBar value={share} tone="bg-emerald-600" />
              </div>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {group.members.slice(0, SHOWN).map((member) => (
                  <li key={member.task_id} className="flex min-w-0 items-center gap-2 text-xs">
                    <span className="w-14 shrink-0 font-semibold">{dept(member.department)}</span>
                    <span className="muted min-w-0 flex-1 truncate">{member.to_name}</span>
                    {member.overdue && (
                      <span className="inline-flex shrink-0 text-rose-600 dark:text-rose-400">
                        <Icon name="alert" className="size-3.5" />
                        <span className="sr-only">{t("tasks.overdue")}</span>
                      </span>
                    )}
                    <Badge className={`${statusTone(member.status)} shrink-0`}>
                      {t(`status.${member.status}` as MessageKey)}
                    </Badge>
                  </li>
                ))}
                {group.members.length > SHOWN && (
                  <li className="muted text-xs sm:col-span-2">
                    {t("groups.more")}: <span className="tabular-nums">{group.members.length - SHOWN}</span>
                  </li>
                )}
              </ul>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
