import { getDictionary, createTranslator, type MessageKey } from "@/lib/i18n";
import { currentLocale, requireUser } from "@/lib/session";
import { counters, pulse } from "@/lib/queries";
import { I18nProvider } from "@/components/i18n-provider";
import { AppShell, type NavItem } from "@/components/app-shell";
import { LiveUpdates } from "@/components/live-updates";
import { isAssociationRole, isExternal, isManager, receivesTasks } from "@/lib/types";
import { canRead } from "@/lib/crm-access";
import { canSubmitToAi } from "@/lib/agents/access";
import { readsMeetings } from "@/lib/meeting-visibility";
import { may, overseesWork, readsAudit } from "@/lib/permissions";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();
  const locale = await currentLocale(user);
  const dict = getDictionary(locale);
  const t = createTranslator(locale);
  const c = await counters(user.id);

  const manager = isManager(user.role);

  /**
   * Four labelled groups, not thirteen flat rows.
   *
   * The sidebar had grown one entry per feature until it was a list nobody
   * scanned — three of them beginning with "AI" and two of those doing quite
   * different things. Grouping by *what the person came to do* costs nothing
   * and makes the column readable at a glance. The order is deliberate: your
   * own work first, the outside world second, the machine third, the
   * management view last.
   */
  // Someone outside the Assembly (TZ 4.3) has no dashboard — its figures are
  // the staff's work — and lands on his project or his association's
  // meetings instead; see `homePath`.
  const nav: NavItem[] = isExternal(user.role)
    ? []
    : [{ href: "/dashboard", labelKey: "nav.dashboard", icon: "grid" }];

  /* --- Ish: your own queue ------------------------------------------ */

  // Nobody assigns work to the Rais, so those two pages are not shown to them.
  if (receivesTasks(user.role)) {
    nav.push(
      {
        href: "/tasks/inbox",
        labelKey: "nav.inbox",
        icon: "inbox",
        badge: c.incoming,
        group: "nav.group.work",
      },
      {
        href: "/tasks/execute",
        labelKey: "nav.execute",
        icon: "play",
        badge: c.inWork,
        group: "nav.group.work",
      },
    );
  }

  if (manager) {
    nav.push(
      {
        href: "/tasks/assign",
        labelKey: "nav.assign",
        icon: "send",
        group: "nav.group.work",
      },
      {
        href: "/tasks/review",
        labelKey: "nav.review",
        icon: "check",
        badge: c.onReview,
        group: "nav.group.work",
      },
    );
  } else if (c.onReview > 0) {
    // A stage of a chain can name its own reviewer — normally the person whose
    // turn is next, who is very often a rank-and-file employee. Without this
    // the work they are meant to check has nowhere to appear, and the
    // "prepare, then check" chain the feature exists for cannot finish.
    nav.push({
      href: "/tasks/review",
      labelKey: "nav.review",
      icon: "check",
      badge: c.onReview,
      group: "nav.group.work",
    });
  }

  nav.push({
    href: "/chat",
    labelKey: "nav.chat",
    icon: "chat",
    badge: c.unread,
    group: "nav.group.work",
  });
  // TZ 5: every member of staff has a KPI card; a manager's page also rolls
  // up the people in his reach.
  if (!isExternal(user.role) && user.role !== "RAIS") {
    nav.push({
      href: "/kpi",
      labelKey: "nav.kpi",
      icon: "chart",
      group: "nav.group.work",
    });
  }

  /* --- Hamkorlar: the outside world --------------------------------- */

  // First in the group on purpose. A project is the thing people are working
  // on; the company directory and the commitments list are ways of slicing
  // it. Somebody arriving to find out what is happening wants the former.
  // TZ 4.2: an association's people see no projects at all.
  if (may(user, "viewProjects")) {
    nav.push({
      href: "/projects",
      labelKey: "nav.projects",
      icon: "folder",
      group: "nav.group.partners",
    });
  }
  // The companies and agreements base is the staff's (TZ 4.3).
  if (canRead(user)) {
    nav.push({
      href: "/companies",
      labelKey: "nav.companies",
      icon: "users",
      group: "nav.group.partners",
    });
    nav.push({
      href: "/agreements",
      labelKey: "nav.agreements",
      icon: "check",
      group: "nav.group.partners",
    });
  }
  // TZ 6.1: the associations — all of them for the staff, their own for an
  // association's chairman and representative.
  if (canRead(user) || isAssociationRole(user.role)) {
    nav.push({
      href: "/associations",
      labelKey: "nav.associations",
      icon: "users",
      group: "nav.group.partners",
    });
  }
  // Shown to whoever the register lets in: since block 4 every member of
  // staff, who files the meetings he sat in (TZ 4.2), and an association's
  // people, who see their association's.
  if (readsMeetings(user)) {
    nav.push({
      href: "/meetings",
      labelKey: "nav.meetings",
      icon: "file",
      group: "nav.group.partners",
    });
  }

  /* --- AI ------------------------------------------------------------ */

  nav.push({
    href: "/assistant",
    labelKey: "nav.assistant",
    icon: "chat",
    group: "nav.group.ai",
  });
  // The memory: what the chat answers from, and the library it is fed with.
  nav.push({
    href: "/knowledge",
    labelKey: "nav.knowledge",
    icon: "library",
    group: "nav.group.ai",
  });
  if (canSubmitToAi(user)) {
    nav.push({
      href: "/ai",
      labelKey: "nav.ai",
      icon: "shield",
      group: "nav.group.ai",
    });
    // `/partners` is gone from the menu, not from the app: its suggestions and
    // history now sit on the company card, where the reader is already looking.
    // The route still answers for anyone holding a link to it.
  }

  /* --- Boshqaruv: the management view -------------------------------- */

  if (manager) {
    nav.push({
      href: "/team",
      labelKey: "nav.team",
      icon: "users",
      group: "nav.group.manage",
    });
    // The whole Assembly's assignments, for those who oversee its work.
    if (overseesWork(user)) {
      nav.push({
        href: "/tasks/org",
        labelKey: "nav.org",
        icon: "grid",
        group: "nav.group.manage",
      });
    }
    nav.push({
      href: "/statistics",
      labelKey: "nav.statistics",
      icon: "chart",
      group: "nav.group.manage",
    });
    // The chairman's KPI view is the roll-up, under management.
    if (user.role === "RAIS") {
      nav.push({
        href: "/kpi",
        labelKey: "nav.kpi",
        icon: "chart",
        group: "nav.group.manage",
      });
    }
    // Weekly review — who did what, Monday to Sunday.
    nav.push({
      href: "/reports",
      labelKey: "nav.reports",
      icon: "calendar",
      group: "nav.group.manage",
    });
  }

  // TZ 4.4: the audit journal, for the chairman and the head of AI Lab.
  if (readsAudit(user.role)) {
    nav.push({
      href: "/audit",
      labelKey: "nav.audit",
      icon: "shield",
      group: "nav.group.manage",
    });
  }

  nav.push({ href: "/profile", labelKey: "nav.profile", icon: "user" });

  return (
    <I18nProvider locale={locale} dict={dict}>
      <AppShell
        nav={nav}
        locale={locale}
        user={{
          full_name: user.full_name,
          login: user.login,
          roleLabel: t(`role.${user.role}` as MessageKey),
          departmentLabel: user.department
            ? t(`dept.${user.department}` as MessageKey).split(" — ")[0]
            : null,
        }}
      >
        {children}
      </AppShell>
      <LiveUpdates initial={await pulse(user)} />
    </I18nProvider>
  );
}
