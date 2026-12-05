import Link from "next/link";
import { redirect } from "next/navigation";
import { createTranslator, type MessageKey } from "@/lib/i18n";
import { currentLocale, requireUser } from "@/lib/session";
import { overseesWork } from "@/lib/oversight";
import {
  ORG_BUCKETS,
  ORG_PAGE,
  departmentStats,
  orgTasks,
  taskGroups,
  workload,
  type OrgBucket,
} from "@/lib/queries";
import { DEPARTMENTS } from "@/lib/types";
import { formatNumber, percent } from "@/lib/format";
import { Button, EmptyState, FIELD, PageHeader, Panel, ProgressBar, TableWrap, Td, Th } from "@/components/ui";
import { TaskList } from "@/components/task-list";
import { TaskGroups } from "@/components/task-groups";
import { Icon } from "@/components/icons";

type Search = Promise<Record<string, string | string[] | undefined>>;

const one = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value) ?? "";

/**
 * The whole Assembly's work in one place — for the chairman's side and the
 * management coordinator (`overseesWork`). Three questions, in the order they
 * are asked: which department is behind, what exactly is outstanding, and who
 * is carrying it.
 *
 * Filters live in the URL, so a filtered view is a link that can be sent to
 * somebody, and the page stays a server component.
 */
export default async function OrgTasksPage({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  if (!overseesWork(user)) redirect("/dashboard");

  const locale = await currentLocale(user);
  const t = createTranslator(locale);
  const params = await searchParams;

  const view = one(params.view) === "people" ? "people" : "tasks";
  const rawDept = one(params.department);
  const department =
    rawDept === "NONE" || (DEPARTMENTS as string[]).includes(rawDept) ? rawDept : "";
  const rawBucket = one(params.bucket);
  const bucket = (ORG_BUCKETS as readonly string[]).includes(rawBucket)
    ? (rawBucket as OrgBucket)
    : null;
  const q = one(params.q).slice(0, 100);
  const page = Math.max(1, Number(one(params.page)) || 1);

  const departments = (await departmentStats()).map((row) => ({
    ...row,
    total: Number(row.total),
    done: Number(row.done),
    active: Number(row.active),
    overdue: Number(row.overdue),
  }));

  /** A link to this page with some filters changed and the page reset. */
  const href = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams();
    const merged: Record<string, string | null> = {
      view: view === "people" ? "people" : null,
      department: department || null,
      bucket,
      q: q || null,
      ...patch,
    };
    for (const [key, value] of Object.entries(merged)) if (value) next.set(key, value);
    const query = next.toString();
    return query ? `/tasks/org?${query}` : "/tasks/org";
  };

  return (
    <>
      <PageHeader title={t("org.title")} description={t("org.desc")} />

      {/* Which department is behind. Each row opens that department's
          outstanding work; the overdue count opens only its late work. */}
      <Panel title={t("org.departments")}>
        <ul className="divide-y px-4 py-1 lg:px-5">
          {departments.map((row) => {
            const share = percent(row.done, row.total);
            return (
              <li key={row.department} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <Link
                  href={href({ view: null, department: row.department, bucket: "open", page: null })}
                  className="min-w-0 flex-1 basis-48 rounded-lg outline-none focus-visible:ring-4 focus-visible:ring-navy-500/25"
                >
                  <span className="block truncate text-sm font-semibold">
                    {t(`dept.${row.department}` as MessageKey).split(" — ")[0]}
                  </span>
                  <span className="muted block truncate text-xs">
                    {row.head_name ?? t("org.noHead")}
                  </span>
                </Link>
                <div className="w-full basis-40 sm:w-40">
                  <ProgressBar value={share} tone="bg-emerald-600" />
                  <p className="muted mt-1 text-[11px] tabular-nums">
                    {t("org.doneOf")} {formatNumber(row.done)} / {formatNumber(row.total)} · {share}%
                  </p>
                </div>
                <span className="w-20 text-right text-xs tabular-nums">
                  {formatNumber(row.active)} <span className="muted">{t("org.open")}</span>
                </span>
                <Link
                  href={href({ view: null, department: row.department, bucket: "overdue", page: null })}
                  className={`inline-flex min-h-10 w-24 items-center justify-end gap-1 rounded-lg text-xs tabular-nums outline-none focus-visible:ring-4 focus-visible:ring-navy-500/25 ${
                    row.overdue > 0 ? "font-semibold text-rose-600 dark:text-rose-400" : "muted"
                  }`}
                >
                  {row.overdue > 0 && <Icon name="alert" className="size-3.5" aria-hidden />}
                  {formatNumber(row.overdue)} {t("org.late")}
                </Link>
              </li>
            );
          })}
        </ul>
      </Panel>

      <nav className="mt-6 flex gap-1.5" aria-label={t("org.title")}>
        {(["tasks", "people"] as const).map((key) => (
          <Link
            key={key}
            href={key === "people" ? "/tasks/org?view=people" : href({ view: null })}
            aria-current={view === key ? "page" : undefined}
            className={`inline-flex min-h-10 items-center rounded-xl px-4 text-sm font-semibold transition duration-150 ${
              view === key ? "bg-navy-900 text-white dark:bg-navy-600" : "panel hover:bg-[var(--surface)]"
            }`}
          >
            {t(key === "tasks" ? "org.tab.tasks" : "org.tab.people")}
          </Link>
        ))}
      </nav>

      <div className="mt-4">
        {view === "people" ? (
          <People t={t} />
        ) : (
          <Tasks
            t={t}
            href={href}
            department={department}
            bucket={bucket}
            q={q}
            page={page}
          />
        )}
      </div>
    </>
  );
}

type T = ReturnType<typeof createTranslator>;

async function Tasks({
  t,
  href,
  department,
  bucket,
  q,
  page,
}: {
  t: T;
  href: (patch: Record<string, string | null>) => string;
  department: string;
  bucket: OrgBucket | null;
  q: string;
  page: number;
}) {
  const { rows, total } = await orgTasks({ department, bucket, q, page });
  const pages = Math.max(1, Math.ceil(total / ORG_PAGE));

  const chip = (active: boolean) =>
    `inline-flex min-h-10 items-center rounded-xl px-3 text-xs font-semibold transition duration-150 ${
      active ? "bg-navy-900 text-white dark:bg-navy-600" : "panel hover:bg-[var(--surface)]"
    }`;

  return (
    <div className="space-y-3">
      {/* The first page only: the groups are the latest, not a filtered slice. */}
      {page === 1 && !q && !department && !bucket && (
        <div className="mb-3">
          <TaskGroups groups={await taskGroups()} t={t} showAuthor />
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        <Link href={href({ bucket: null, page: null })} className={chip(!bucket)} aria-current={!bucket ? "true" : undefined}>
          {t("common.all")}
        </Link>
        {ORG_BUCKETS.map((key) => (
          <Link key={key} href={href({ bucket: key, page: null })} className={chip(bucket === key)} aria-current={bucket === key ? "true" : undefined}>
            {t(`org.bucket.${key}` as MessageKey)}
          </Link>
        ))}
      </div>

      {/* A plain GET form: the filters stay in the URL and it works without
          JavaScript, which the Mini App sometimes has to. */}
      <form action="/tasks/org" className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto]">
        {bucket && <input type="hidden" name="bucket" value={bucket} />}
        <label className="sr-only" htmlFor="org-dept">{t("org.department")}</label>
        <select id="org-dept" name="department" defaultValue={department} className={`${FIELD} cursor-pointer`}>
          <option value="">{t("org.allDepartments")}</option>
          {DEPARTMENTS.map((code) => (
            <option key={code} value={code}>
              {t(`dept.${code}` as MessageKey).split(" — ")[0]}
            </option>
          ))}
          <option value="NONE">{t("admin.noDepartment")}</option>
        </select>
        <label className="sr-only" htmlFor="org-q">{t("org.search")}</label>
        <input id="org-q" name="q" defaultValue={q} placeholder={t("org.search")} className={FIELD} />
        <Button type="submit" variant="secondary" icon="search">
          {t("org.apply")}
        </Button>
      </form>

      <p className="muted text-xs tabular-nums">
        {t("org.found")}: {formatNumber(total)}
      </p>

      <TaskList
        tasks={rows}
        variant="org"
        filterable={false}
        emptyText={t("org.empty")}
      />

      {pages > 1 && (
        <nav className="flex items-center justify-between gap-2" aria-label={t("org.pages")}>
          {page > 1 ? (
            <Button variant="secondary" href={href({ page: String(page - 1) })}>
              {t("org.prev")}
            </Button>
          ) : (
            <span />
          )}
          <span className="muted text-xs tabular-nums">
            {page} / {pages}
          </span>
          {page < pages ? (
            <Button variant="secondary" href={href({ page: String(page + 1) })}>
              {t("org.next")}
            </Button>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}

async function People({ t }: { t: T }) {
  const people = await workload();
  if (people.length === 0) return <EmptyState text={t("org.noPeople")} />;
  return (
    <Panel>
      <TableWrap>
        <thead className="sticky top-0 bg-[var(--panel)]">
          <tr>
            <Th>{t("org.person")}</Th>
            <Th numeric>{t("org.open")}</Th>
            <Th numeric>{t("org.bucket.overdue")}</Th>
            <Th numeric>{t("org.bucket.review")}</Th>
            <Th numeric>{t("org.bucket.done")}</Th>
          </tr>
        </thead>
        <tbody>
          {people.map((person) => (
            <tr key={person.id}>
              <Td>
                <Link href={`/reports/${person.id}`} className="font-medium hover:underline">
                  {person.full_name}
                </Link>
                <span className="muted block text-xs">
                  {[
                    person.department
                      ? t(`dept.${person.department}` as MessageKey).split(" — ")[0]
                      : null,
                    person.position,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </Td>
              <Td numeric>{formatNumber(person.open)}</Td>
              <Td
                numeric
                className={person.overdue > 0 ? "font-semibold text-rose-600 dark:text-rose-400" : "muted"}
              >
                {formatNumber(person.overdue)}
              </Td>
              <Td numeric>{formatNumber(person.review)}</Td>
              <Td numeric className="muted">{formatNumber(person.done)}</Td>
            </tr>
          ))}
        </tbody>
      </TableWrap>
    </Panel>
  );
}
