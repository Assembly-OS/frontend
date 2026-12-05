import { overseesWork, seesEverything } from "@/lib/oversight";
import { redirect } from "next/navigation";
import { homePath } from "@/lib/permissions";
import Link from "next/link";
import { createTranslator, type MessageKey } from "@/lib/i18n";
import { currentLocale, requireUser } from "@/lib/session";
import {
  counters,
  deskCounts,
  departmentStats,
  orgTotals,
  rais,
  recentTasks,
  teamStats,
  uyushmaStats,
} from "@/lib/queries";
import {
  Badge,
  EmptyState,
  MetricStrip,
  PageHeader,
  Panel,
  StatCard,
} from "@/components/ui";
import { PieChart, type PieSlice } from "@/components/pie-chart";
import { ScopeChip } from "@/components/metric-note";
import { CrmBlock } from "./crm-block";
import { ChairmanHome } from "./chairman-home";
import { SignalsPanel } from "./signals-panel";
import { TierSettingsPanel } from "./tier-settings";
import { signalSettings, tierSettings } from "@/lib/settings";
import { Icon } from "@/components/icons";
import { formatDate, formatMoney, formatNumber, initials, percent } from "@/lib/format";
import { isManager, priorityTone, receivesTasks, statusTone, isExternal } from "@/lib/types";

export default async function DashboardPage() {
  const user = await requireUser();
  // The dashboard is the staff's work; someone outside the Assembly lands on
  // the part of it that is theirs (TZ 4.3).
  if (isExternal(user.role)) redirect(homePath(user.role));
  const locale = await currentLocale(user);
  const t = createTranslator(locale);

  const c = await counters(user.id);
  const recent = await recentTasks(user.id, 6);
  const manager = isManager(user.role);
  const receives = receivesTasks(user.role);
  const chairman = await rais();

  return (
    <>
      <PageHeader
        title={`${t("dashboard.greeting")}, ${user.full_name.split(" ")[0]}`}
        description={`${t(`role.${user.role}` as MessageKey)}${
          user.position ? ` · ${user.position}` : ""
        }`}
        action={
          chairman && chairman.id !== user.id ? (
            <Link
              href={`/chat/${chairman.login}`}
              className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-navy-800 dark:bg-navy-600 dark:hover:bg-navy-500"
            >
              <Icon name="chat" className="size-4" />
              {t("nav.chatRais")}
            </Link>
          ) : null
        }
      />

      {/* Personal counters — the Rais tracks what they handed out, not an inbox */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-5">
        {receives ? (
          <>
            <StatCard
              label={t("dashboard.newTasks")}
              value={c.incoming}
              metric="incoming"
              icon="inbox"
              tone="navy"
              href="/tasks/inbox"
            />
            <StatCard
              label={t("dashboard.inWork")}
              value={c.inWork}
              metric="inWork"
              icon="play"
              tone="gold"
              href="/tasks/execute"
            />
            {manager ? (
              <StatCard
                label={t("dashboard.onReview")}
                value={c.onReview}
                icon="check"
                tone="emerald"
              metric="onReview"
                href="/tasks/review"
              />
            ) : (
              <StatCard
                label={t("dashboard.completed")}
                value={c.completed}
              metric="completed"
                icon="check"
                tone="emerald"
              />
            )}
            <StatCard
              label={t("dashboard.overdue")}
              value={c.overdue}
              metric="overdue"
              icon="alert"
              tone={c.overdue > 0 ? "rose" : "slate"}
              href="/tasks/overdue"
            />
            {/* TZ 3.2: "Jim" is its own figure beside "overdue", in its own
                colour — quiet open-ended work is not late work. Full width
                below the four on a phone rather than alone in half a row. */}
            <div className="col-span-2 xl:col-span-1">
              <StatCard
                label={t("dashboard.silent")}
                value={c.silent}
                metric="silent"
                icon="clock"
                tone={c.silent > 0 ? "gold" : "slate"}
                href="/tasks/execute"
              />
            </div>
          </>
        ) : (
          <>
            <StatCard
              label={t("dashboard.sent")}
              value={c.sent}
              metric="sent"
              hint={`${t("stats.active")}: ${c.sentActive}`}
              icon="send"
              tone="navy"
              href="/tasks/assign"
            />
            <StatCard
              label={t("dashboard.onReview")}
              value={c.onReview}
              icon="check"
              tone="gold"
              metric="onReview"
              href="/tasks/review"
            />
            <StatCard
              label={t("dashboard.completed")}
              value={c.sentDone}
              metric="sentDone"
              icon="check"
              tone="emerald"
            />
            <StatCard
              label={t("dashboard.overdue")}
              value={c.sentOverdue}
              metric="sentOverdue"
              icon="alert"
              tone={c.sentOverdue > 0 ? "rose" : "slate"}
              href="/tasks/overdue"
            />
            <div className="col-span-2 xl:col-span-1">
              <StatCard
                label={t("dashboard.silent")}
                value={c.sentSilent}
                metric="sentSilent"
                icon="clock"
                tone={c.sentSilent > 0 ? "gold" : "slate"}
                href="/tasks/assign"
              />
            </div>
          </>
        )}
      </div>

      {/* TZ 8.4: the chairman's four blocks come first — what needs him,
          the clusters, the month's results, the decisions due. */}
      {/* The coordinator's desk — and the assistant's: both hand out work
          across the Assembly and also receive it, so the counters above are
          the inbox and this strip is what they sent, by where it stands. */}
      {overseesWork(user) && receives && <CoordinatorDesk userId={user.id} t={t} />}

      {overseesWork(user) && <ChairmanHome user={user} t={t} locale={locale} />}

      {/* TZ 7.5: the six signals, for whoever manages people or projects. */}
      {manager && (
        <div className="mt-6">
          <SignalsPanel user={user} t={t} />
        </div>
      )}

      {/* Rais command centre */}
      {/* The chairman's view of the whole Assembly — and his assistant's,
          who is asked the same questions about it. */}
      {overseesWork(user) && <CommandCentre t={t} />}

      {/* The CRM at a glance, plus whatever is about to go wrong. */}
      <CrmBlock user={user} t={t} />

      {seesEverything(user) && (
        <div className="mt-6">
          <TierSettingsPanel tiers={await tierSettings()} signals={await signalSettings()} />
        </div>
      )}

      {/* items-start: without it the short right column stretches the tall left
          panel — or the reverse — and the difference renders as dead space. */}
      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-3">
        {/* Recent activity */}
        <Panel
          title={t("dashboard.recent")}
          className="xl:col-span-2"
          action={
            <Link
              href={receives ? "/tasks/inbox" : "/tasks/assign"}
              className="muted inline-flex items-center gap-1 text-xs font-medium hover:underline"
            >
              {t("nav.tasks")}
              <Icon name="arrow" className="size-3.5" />
            </Link>
          }
        >
          {recent.length === 0 ? (
            <EmptyState bare text={t("dashboard.noRecent")} icon="inbox" />
          ) : (
            <ul className="divide-y">
              {recent.map((task) => (
                <li key={task.id} className="flex items-center gap-3 px-5 py-3">
                  <span className="muted mt-0.5 shrink-0 font-mono text-[11px] font-semibold">
                    {task.code}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{task.title}</p>
                    <p className="muted mt-0.5 truncate text-xs">
                      {task.from_user_id === user.id
                        ? `${t("tasks.to")}: ${task.to_name}`
                        : `${t("tasks.from")}: ${task.from_name}`}
                      {" · "}
                      {formatDate(task.deadline)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Badge className={priorityTone(task.priority)}>
                      {t(`priority.${task.priority}` as MessageKey)}
                    </Badge>
                    <Badge className={statusTone(task.status)}>
                      {t(`status.${task.status}` as MessageKey)}
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <div className="min-w-0 space-y-6">
          <Panel title={t("dashboard.quickActions")}>
            <div className="grid gap-2 p-4">
              {receives && (
                <>
                  <QuickLink href="/tasks/inbox" icon="inbox" label={t("nav.inbox")} badge={c.incoming} />
                  <QuickLink href="/tasks/execute" icon="play" label={t("nav.execute")} badge={c.inWork} />
                </>
              )}
              {manager && (
                <>
                  <QuickLink href="/tasks/assign" icon="send" label={t("nav.assign")} />
                  <QuickLink href="/tasks/review" icon="check" label={t("nav.review")} badge={c.onReview} />
                </>
              )}
              <QuickLink href="/chat" icon="chat" label={t("nav.chat")} badge={c.unread} />
              <QuickLink href="/kpi" icon="chart" label={t("kpi.mine")} />
              {manager && (
                <QuickLink href="/statistics" icon="chart" label={t("nav.statistics")} />
              )}
              {overseesWork(user) && (
                <QuickLink href="/tasks/org" icon="chart" label={t("nav.org")} />
              )}
            </div>
          </Panel>

          {manager && c.team > 0 && <TeamPanel userId={user.id} t={t} />}
        </div>
      </div>
    </>
  );
}

function QuickLink({
  href,
  icon,
  label,
  badge,
}: {
  href: string;
  icon: "inbox" | "play" | "send" | "check" | "chat" | "chart";
  label: string;
  badge?: number;
}) {
  return (
    <Link
      href={href}
      className="flex items-center gap-3 rounded-xl border px-3 py-2.5 text-sm font-medium transition hover:bg-[var(--surface)]"
    >
      <Icon name={icon} className="size-4" />
      <span className="flex-1 truncate">{label}</span>
      {!!badge && (
        <span className="min-w-5 rounded-full bg-navy-900 px-1.5 text-center text-[11px] font-bold text-white dark:bg-navy-600">
          {badge}
        </span>
      )}
      <Icon name="arrow" className="muted size-3.5" />
    </Link>
  );
}

async function TeamPanel({
  userId,
  t,
}: {
  userId: number;
  t: (key: MessageKey) => string;
}) {
  const team = (await teamStats(userId)).slice(0, 6);
  return (
    <Panel
      title={t("dashboard.myTeam")}
      action={
        <Link href="/team" className="muted text-xs font-medium hover:underline">
          {t("action.details")}
        </Link>
      }
    >
      <PieChart
        stacked
        totalLabel={t("stats.tasks")}
        emptyText={t("common.noData")}
        otherLabel={t("common.other")}
        slices={team.map((member) => ({
          key: String(member.id),
          code: initials(member.full_name),
          label: member.full_name,
          hint: `${t("stats.active")}: ${member.active} · ${t(
            "stats.rate",
          )} ${percent(member.done, member.total)}%`,
          value: member.total,
        }))}
      />
    </Panel>
  );
}

async function CoordinatorDesk({
  userId,
  t,
}: {
  userId: number;
  t: (key: MessageKey) => string;
}) {
  const d = await deskCounts(userId);
  return (
    <section className="mt-6" aria-labelledby="desk-title">
      <h2 id="desk-title" className="mb-3 text-sm font-semibold">
        {t("desk.title")}
      </h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        <StatCard label={t("desk.created")} value={d.created} icon="send" tone="navy" href="/tasks/assign" />
        <StatCard
          label={t("desk.pendingReview")}
          value={d.pendingReview}
          icon="check"
          tone={d.pendingReview > 0 ? "gold" : "slate"}
          href="/tasks/review"
        />
        <StatCard label={t("desk.approved")} value={d.approved} icon="check" tone="emerald" href="/tasks/assign" />
        <StatCard
          label={t("desk.returned")}
          value={d.returned}
          icon="arrow"
          tone="slate"
          href="/tasks/assign"
        />
        <StatCard label={t("desk.rejected")} value={d.rejected} icon="close" tone="slate" href="/tasks/assign" />
        <StatCard
          label={t("desk.overdue")}
          value={d.overdue}
          icon="alert"
          tone={d.overdue > 0 ? "rose" : "slate"}
          href="/tasks/overdue"
        />
      </div>
    </section>
  );
}

async function CommandCentre({ t }: { t: (key: MessageKey) => string }) {
  const totals = await orgTotals();
  const depts = await departmentStats();
  const top = [...(await uyushmaStats())]
    .sort((a, b) => b.tasks_total - a.tasks_total)
    .slice(0, 5);

  return (
    <section className="mt-6">
      <div className="mb-3 flex items-center gap-2">
        <Icon name="chart" className="size-4" />
        <h2 className="text-sm font-semibold">{t("dashboard.command")}</h2>
        <ScopeChip scope="org" />
      </div>

      <MetricStrip
        items={[
          {
            label: t("dashboard.allTasks"),
            value: totals.tasks,
            hint: `${t("dashboard.completed")}: ${totals.done}`,
          },
          { label: t("dashboard.activeUsers"), value: totals.users },
          {
            label: t("dashboard.uyushmalar"),
            value: totals.uyushmalar,
            hint: `${formatNumber(totals.members)} ${t("stats.members")}`,
            href: "/statistics",
          },
          {
            label: t("dashboard.projects"),
            value: totals.loyihalar,
            hint: `${formatMoney(totals.budget, t)} ${t("stats.sum")}`,
            href: "/statistics",
          },
        ]}
      />

      <div className="mt-4 grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-2">
        <Panel title={t("dashboard.byDepartment")}>
          <PieChart
            totalLabel={t("dashboard.allTasks")}
            emptyText={t("common.noData")}
            slices={depts.map((dept): PieSlice => ({
              key: dept.department,
              code: t(`dept.${dept.department}` as MessageKey).split(" — ")[0],
              label: t(`dept.${dept.department}` as MessageKey),
              hint: dept.head_name,
              value: dept.total,
            })).concat(
              // Work that belongs to no department, drawn as its own neutral
              // slice. Without it the ring summed to less than the total in
              // the strip above it — the audit's 41 beside 67 — and the
              // missing share had no name on screen.
              totals.unassigned > 0
                ? [
                    {
                      key: "NO_DEPT",
                      code: t("admin.noDepartment"),
                      label: t("admin.noDepartment"),
                      hint: t("dashboard.noDeptHint"),
                      value: totals.unassigned,
                      neutral: true,
                    },
                  ]
                : [],
            )}
          />
        </Panel>

        <Panel
          title={t("stats.top")}
          action={
            <Link
              href="/statistics"
              className="muted text-xs font-medium hover:underline"
            >
              {t("action.details")}
            </Link>
          }
        >
          <PieChart
            totalLabel={t("stats.tasks")}
            emptyText={t("common.noData")}
            otherLabel={t("common.other")}
            slices={top.map((uyushma) => ({
              key: String(uyushma.id),
              code: uyushma.short_name.split(" ")[0].slice(0, 4).toUpperCase(),
              label: uyushma.name,
              hint: `${uyushma.region} · ${t("stats.rate")} ${percent(
                uyushma.tasks_done,
                uyushma.tasks_total,
              )}%`,
              value: uyushma.tasks_total,
            }))}
          />
        </Panel>
      </div>
    </section>
  );
}
