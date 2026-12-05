"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useT } from "@/components/i18n-provider";
import { Button, EmptyState, Panel, Select } from "@/components/ui";
import { ROLES, isExternal, type Role } from "@/lib/types";
import type { StaffRow } from "@/lib/admin";
import type { MessageKey } from "@/lib/i18n";

/** Refusals the route names; anything else falls back to the generic one. */
const ERRORS: Record<string, MessageKey> = {
  IS_RAIS: "admin.coord.errRais",
  EXTERNAL: "admin.coord.errExternal",
  ALREADY: "admin.coord.errAlready",
  NOT_COORDINATOR: "admin.coord.errNot",
  BAD_ROLE: "admin.coord.errRole",
  NOT_FOUND: "admin.coord.errInactive",
  DEPARTMENT_REQUIRED: "admin.errDepartment",
  MANAGER_REQUIRED: "admin.errManager",
  KLASTER_REQUIRED: "admin.errScope",
};

/** Roles someone can return to when standing down: staff, never the chair. */
const RETURN_ROLES = ROLES.filter(
  (role) => role !== "RAIS" && role !== "KOORDINATOR" && !isExternal(role),
);

/**
 * The administration panel's "Coordinators" block: who holds the management
 * coordinator role now, appointing another member of staff, and standing one
 * down. Only the role changes — the rest of the card is kept by the server
 * (`setCoordinator`), so this is never a way to wipe a department or manager.
 */
export function CoordinatorsPanel({ staff }: { staff: StaffRow[] }) {
  const t = useT();
  const router = useRouter();
  const [pick, setPick] = useState("");
  const [standingDown, setStandingDown] = useState<number | null>(null);
  // Least privilege by default: the administrator raises it if needed.
  const [returnRole, setReturnRole] = useState<Role>("ISHCHI");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const active = staff.filter((person) => person.is_active === 1);
  const coordinators = active.filter((person) => person.role === "KOORDINATOR");
  const eligible = active
    .filter((person) => person.role !== "RAIS" && person.role !== "KOORDINATOR" && !isExternal(person.role))
    .sort((a, b) => a.full_name.localeCompare(b.full_name));

  const dept = (code: string | null) =>
    code ? t(`dept.${code}` as MessageKey).split(" — ")[0] : t("admin.noDepartment");

  async function send(payload: Record<string, unknown>, done: MessageKey) {
    setBusy(true);
    setNotice(null);
    const response = await fetch("/api/admin/coordinators", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => null);
    setBusy(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => ({}))) as { error?: string } | undefined;
      const key = data?.error ? ERRORS[data.error] : undefined;
      setNotice({ ok: false, text: t(key ?? "admin.errFailed") });
      return;
    }
    setNotice({ ok: true, text: t(done) });
    setPick("");
    setStandingDown(null);
    setReturnRole("ISHCHI");
    router.refresh();
  }

  return (
    <Panel title={`${t("admin.coord.title")}: ${coordinators.length}`}>
      <div className="space-y-4 p-4 lg:p-5">
        <p className="muted text-xs leading-relaxed">{t("admin.coord.hint")}</p>

        {coordinators.length === 0 ? (
          <EmptyState text={t("admin.coord.empty")} bare />
        ) : (
          <ul className="divide-y rounded-xl border">
            {coordinators.map((person) => (
              <li key={person.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="truncate text-sm font-medium">{person.full_name}</p>
                  <p className="muted truncate text-xs">
                    <span className="font-mono">@{person.login}</span> · {dept(person.department)}
                    {person.position ? ` · ${person.position}` : ""}
                  </p>
                </div>
                {standingDown === person.id ? (
                  <div className="flex w-full flex-wrap items-end gap-2 sm:w-auto">
                    <label className="block min-w-0 flex-1 sm:w-56 sm:flex-none">
                      <span className="muted mb-1.5 block text-[11px] font-semibold uppercase tracking-wide">
                        {t("admin.coord.returnTo")}
                      </span>
                      <Select value={returnRole} onChange={(e) => setReturnRole(e.target.value as Role)}>
                        {RETURN_ROLES.map((role) => (
                          <option key={role} value={role}>
                            {t(`role.${role}` as MessageKey)}
                          </option>
                        ))}
                      </Select>
                    </label>
                    <Button
                      variant="danger"
                      disabled={busy}
                      onClick={() =>
                        void send({ userId: person.id, appoint: false, role: returnRole }, "admin.coord.revoked")
                      }
                    >
                      {t("admin.coord.confirmRevoke")}
                    </Button>
                    <Button variant="secondary" disabled={busy} onClick={() => setStandingDown(null)}>
                      {t("action.cancel")}
                    </Button>
                  </div>
                ) : (
                  <Button variant="secondary" disabled={busy} onClick={() => setStandingDown(person.id)}>
                    {t("admin.coord.revoke")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}

        <div className="grid grid-cols-[minmax(0,1fr)] items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
          <label className="block">
            <span className="muted mb-1.5 block text-[11px] font-semibold uppercase tracking-wide">
              {t("admin.coord.appointLabel")}
            </span>
            <Select value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">{t("admin.coord.pick")}</option>
              {eligible.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.full_name} — {t(`role.${person.role}` as MessageKey)}, {dept(person.department)}
                </option>
              ))}
            </Select>
          </label>
          <Button
            icon="plus"
            disabled={busy || !pick}
            title={!pick ? t("admin.coord.pickFirst") : undefined}
            onClick={() => void send({ userId: Number(pick), appoint: true }, "admin.coord.appointed")}
          >
            {t("admin.coord.appoint")}
          </Button>
        </div>

        {notice && (
          <p
            role={notice.ok ? "status" : "alert"}
            className={`text-xs ${notice.ok ? "text-emerald-700 dark:text-emerald-300" : "text-rose-600 dark:text-rose-400"}`}
          >
            {notice.text}
          </p>
        )}
      </div>
    </Panel>
  );
}
