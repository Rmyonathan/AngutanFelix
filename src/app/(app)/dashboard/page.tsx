import { redirect } from "next/navigation";
import { ExecutiveDashboardClient, type PeriodMode } from "@/components/dashboard/executive-dashboard-client";
import { getOwnerDashboardData, type DashboardData } from "@/lib/dashboard/get-owner-dashboard";
import { getExecutiveMiningData, type ExecutiveMiningData } from "@/lib/dashboard/get-executive-mining-data";
import { canLockPeriodRole } from "@/actions/period-lock";
import { requireSession } from "@/lib/auth/session";
import { canViewDashboard, hasPermission, ROLES } from "@/lib/auth/rbac";
import {
  addDays,
  monthEnd,
  monthLabel,
  monthStart,
  parseDateOnly,
  todayDateOnly,
  tryParseDateOnly,
} from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function OwnerDashboardPage({
  searchParams,
}: {
  searchParams: {
    mode?: string;
    date?: string;
    from?: string;
    to?: string;
    month?: string;
  };
}) {
  const session = await requireSession();
  if (!canViewDashboard(session.user.role)) redirect("/upload");

  const today = todayDateOnly();
  const { mode, from, to } = resolveRange(searchParams, today);

  const canSeeFinanceTab =
    session.user.role === ROLES.OWNER ||
    session.user.role === ROLES.FINANCE ||
    hasPermission(session.user.role, "hpp:write") ||
    hasPermission(session.user.role, "billing:write") ||
    hasPermission(session.user.role, "*");

  const canLockPeriod = await canLockPeriodRole(session.user.role);

  let financeData: DashboardData | null = null;
  let miningData: ExecutiveMiningData | null = null;
  let loadError: string | null = null;

  try {
    [financeData, miningData] = await Promise.all([
      getOwnerDashboardData({ from, to }),
      getExecutiveMiningData({ from, to, today }),
    ]);
  } catch (e) {
    loadError = e instanceof Error ? e.message : String(e);
  }

  const periodLabel = describeRange(from, to, today);

  return (
    <div>
      <header className="mb-4">
        <h1 className="text-2xl font-bold tracking-tight text-neutral-900 sm:text-3xl">
          Executive Dashboard — Site PKP
        </h1>
        <p className="mt-1 text-sm text-neutral-500">
          Produksi, Plant KPI (PA / UA / PTY), Lost &amp; Gain Waterfall, dan Profitabilitas
        </p>
      </header>

      {loadError || !financeData || !miningData ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
          <p className="font-semibold">Dashboard gagal dimuat.</p>
          <p className="mt-1">Coba refresh halaman. Jika tetap gagal, cek koneksi database.</p>
          <p className="mt-2 font-mono text-xs text-red-500">{loadError}</p>
        </div>
      ) : (
        <ExecutiveDashboardClient
          mode={mode}
          from={from}
          to={to}
          today={today}
          periodLabel={periodLabel}
          mining={miningData}
          financeData={financeData}
          canSeeFinanceTab={canSeeFinanceTab}
          canLockPeriod={canLockPeriod}
        />
      )}
    </div>
  );
}

function resolveRange(
  sp: {
    mode?: string;
    date?: string;
    from?: string;
    to?: string;
    month?: string;
  },
  today: string
): { mode: PeriodMode; from: string; to: string } {
  const clamp = (d: string) => (d > today ? today : d);
  const rawMode = sp.mode as PeriodMode | undefined;
  const mode: PeriodMode =
    rawMode === "daily" || rawMode === "weekly" || rawMode === "mtd" || rawMode === "ytd"
      ? rawMode
      : "daily";

  if (sp.month && /^\d{4}-\d{2}$/.test(sp.month)) {
    const start = `${sp.month}-01`;
    return { mode: "mtd", from: clamp(start), to: clamp(monthEnd(start)) };
  }
  const f = tryParseDateOnly(sp.from) ? sp.from!.slice(0, 10) : null;
  const t = tryParseDateOnly(sp.to) ? sp.to!.slice(0, 10) : null;
  if (f || t) {
    let a = clamp(f ?? t!);
    let b = clamp(t ?? f!);
    if (a > b) [a, b] = [b, a];
    return { mode, from: a, to: b };
  }
  if (sp.date && tryParseDateOnly(sp.date)) {
    const d = clamp(sp.date.slice(0, 10));
    return { mode: "daily", from: d, to: d };
  }
  if (mode === "weekly") {
    return { mode, from: addDays(today, -6), to: today };
  }
  if (mode === "mtd") {
    return { mode, from: monthStart(today), to: today };
  }
  if (mode === "ytd") {
    return { mode, from: `${today.slice(0, 4)}-01-01`, to: today };
  }
  return { mode: "daily", from: today, to: today };
}

function describeRange(from: string, to: string, today: string): string {
  const fmt = (d: string, opts: Intl.DateTimeFormatOptions) =>
    parseDateOnly(d).toLocaleDateString("id-ID", { ...opts, timeZone: "UTC" });
  if (from === to) {
    return fmt(from, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  }
  if (from === monthStart(from) && (to === monthEnd(from) || (to === today && from.slice(0, 7) === today.slice(0, 7)))) {
    return to === monthEnd(from) ? monthLabel(from) : `${monthLabel(from)} (s/d ${fmt(to, { day: "numeric", month: "short" })})`;
  }
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return `${fmt(from, sameYear ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" })} – ${fmt(to, { day: "numeric", month: "short", year: "numeric" })}`;
}
