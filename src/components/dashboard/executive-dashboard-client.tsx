"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileDown, Lock, Unlock } from "lucide-react";
import { lockPeriod } from "@/actions/period-lock";
import type { ExecutiveMiningData } from "@/lib/dashboard/get-executive-mining-data";
import type { DashboardData } from "@/lib/dashboard/get-owner-dashboard";
import { RevenueHppProfitChart } from "@/components/dashboard/revenue-hpp-chart";
import { UnitPerformanceTable } from "@/components/dashboard/unit-performance-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { addDays, monthStart } from "@/lib/dates";
import { cn, formatNumber, formatRupiah } from "@/lib/utils";

export type PeriodMode = "daily" | "weekly" | "mtd" | "ytd";

export function ExecutiveDashboardClient({
  mode,
  from,
  to,
  today,
  periodLabel,
  mining,
  financeData,
  canSeeFinanceTab,
  canLockPeriod,
}: {
  mode: PeriodMode;
  from: string;
  to: string;
  today: string;
  periodLabel: string;
  mining: ExecutiveMiningData;
  financeData: DashboardData;
  canSeeFinanceTab: boolean;
  canLockPeriod: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"ops" | "finance">("ops");
  const [lockMsg, setLockMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const { kpi, outlook, readiness, componentPareto, routeFinancials, arAging } =
    mining;
  const wf = kpi.waterfall;

  function switchMode(next: PeriodMode) {
    let f = today;
    const t = today;
    if (next === "daily") {
      f = today;
    } else if (next === "weekly") {
      f = addDays(today, -6);
    } else if (next === "mtd") {
      f = monthStart(today);
    } else if (next === "ytd") {
      f = `${today.slice(0, 4)}-01-01`;
    }
    router.push(`/dashboard?mode=${next}&from=${f}&to=${t}`);
  }

  function handleWeekDateChange(endDate: string) {
    if (!endDate) return;
    const start = addDays(endDate, -6);
    router.push(`/dashboard?mode=weekly&from=${start}&to=${endDate}`);
  }

  function handleToggleLock() {
    setLockMsg(null);
    const nextLock = !mining.isPeriodLocked;
    startTransition(async () => {
      const res = await lockPeriod({ startDate: from, endDate: to, lock: nextLock });
      if (!res.success) {
        setLockMsg(res.error);
        return;
      }
      setLockMsg(
        nextLock
          ? `Periode ${from} s/d ${to} dikunci (${res.data.dos} DO, ${res.data.plans} plan, ${res.data.logs} log jam).`
          : `Kunci periode ${from} s/d ${to} dibuka.`
      );
      router.refresh();
    });
  }

  const weekStart = mode === "weekly" ? from : addDays(to, -6);
  const weekEnd = to;
  const pptxUrl = `/api/reports/weekly-pkp-pptx?weekStart=${weekStart}&weekEnd=${weekEnd}`;

  const rate = mining.avgRealizedRatePerTon;
  const rpPa = wf.varPa * rate;
  const rpUaOwner = wf.varUaOwner * rate;
  const rpUaInternal = wf.varUaInternal * rate;
  const rpPty = wf.varPty * rate;

  const profitPerEwh =
    kpi.ewhHours > 0 ? financeData.finansialHariIni.profit / kpi.ewhHours : 0;

  return (
    <div className="space-y-6">
      {/* Period Selector & Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-neutral-200 bg-neutral-50 p-1">
            {(
              [
                ["daily", "Daily"],
                ["weekly", "Weekly"],
                ["mtd", "MTD"],
                ["ytd", "YTD"],
              ] as [PeriodMode, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => switchMode(key)}
                className={cn(
                  "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                  mode === key
                    ? "bg-neutral-900 text-white"
                    : "text-neutral-600 hover:text-neutral-900"
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {mode === "weekly" && (
            <label className="flex items-center gap-1.5 text-xs text-neutral-500">
              Akhir Minggu:
              <Input
                type="date"
                className="h-8 w-36 text-xs"
                value={to}
                max={today}
                onChange={(e) => handleWeekDateChange(e.target.value)}
              />
            </label>
          )}

          <span className="text-xs font-medium text-neutral-600">
            {periodLabel}
          </span>
          {mining.isPeriodLocked && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
              <Lock className="h-3 w-3" />
              Locked
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={pptxUrl}
            className="inline-flex h-8 items-center rounded-md border border-neutral-300 bg-white px-3 text-xs font-medium text-neutral-800 hover:bg-neutral-50"
          >
            <FileDown className="mr-1.5 h-3.5 w-3.5" />
            Export Weekly PPTX
          </a>

          {canLockPeriod && (
            <Button
              type="button"
              size="sm"
              variant={mining.isPeriodLocked ? "outline" : "default"}
              onClick={handleToggleLock}
              disabled={pending}
            >
              {mining.isPeriodLocked ? (
                <>
                  <Unlock className="mr-1.5 h-3.5 w-3.5" />
                  Buka Kunci
                </>
              ) : (
                <>
                  <Lock className="mr-1.5 h-3.5 w-3.5" />
                  Kunci Periode
                </>
              )}
            </Button>
          )}
        </div>
      </div>

      {lockMsg && (
        <div className="rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-2.5 text-xs text-neutral-800">
          {lockMsg}
        </div>
      )}

      {/* Role-Gated Tabs */}
      <div className="flex items-center gap-2 border-b border-neutral-200">
        <button
          type="button"
          onClick={() => setTab("ops")}
          className={cn(
            "border-b-2 px-4 py-2 text-sm font-medium transition-colors",
            tab === "ops"
              ? "border-neutral-900 text-neutral-900"
              : "border-transparent text-neutral-500 hover:text-neutral-900"
          )}
        >
          Produksi &amp; Plant KPI
        </button>
        {canSeeFinanceTab && (
          <button
            type="button"
            onClick={() => setTab("finance")}
            className={cn(
              "border-b-2 px-4 py-2 text-sm font-medium transition-colors",
              tab === "finance"
                ? "border-neutral-900 text-neutral-900"
                : "border-transparent text-neutral-500 hover:text-neutral-900"
            )}
          >
            Owner Profit &amp; Lost/Gain
          </button>
        )}
      </div>

      {tab === "ops" ? (
        <div className="space-y-6">
          {/* KPI Cards */}
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiBox
              title="Actual vs Plan Tonnage"
              value={`${formatNumber(kpi.actualTon, 1)} t`}
              sub={`Plan: ${formatNumber(kpi.planTon, 1)} t (${
                kpi.planTon > 0
                  ? `${formatNumber((kpi.actualTon / kpi.planTon) * 100, 1)}%`
                  : "—"
              }) · ${kpi.actualRit} rit`}
            />
            <KpiBox
              title="Physical Availability (PA)"
              value={`${formatNumber(kpi.actualPa * 100, 1)}%`}
              sub={`Target: ${formatNumber(kpi.targetPa * 100, 0)}% · BD ${formatNumber(kpi.bdHours, 1)}j / MOHH ${formatNumber(kpi.mohh, 1)}j`}
            />
            <KpiBox
              title="Use of Availability (UA)"
              value={`${formatNumber(kpi.actualUa * 100, 1)}%`}
              sub={`Target: ${formatNumber(kpi.targetUa * 100, 0)}% · EWH ${formatNumber(kpi.ewhHours, 1)}j`}
            />
            <KpiBox
              title="Productivity (PTY)"
              value={`${formatNumber(kpi.actualPty, 1)} t/EWH`}
              sub={`Target: ${formatNumber(kpi.targetPty, 1)} t/EWH`}
            />
          </section>

          {/* Waterfall Lost & Gain */}
          <Card>
            <CardHeader>
              <CardTitle>Waterfall Lost &amp; Gain (Plan → Actual Ton)</CardTitle>
              <CardDescription>
                Dekomposisi selisih tonase akibat PA, UA (Owner vs Internal), dan Productivity
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-3 sm:grid-cols-6">
                <WaterfallStep label="Plan Ton" value={wf.planTon} isBase />
                <WaterfallStep label="Loss/Gain PA" value={wf.varPa} />
                <WaterfallStep label="Loss UA · Owner" value={wf.varUaOwner} />
                <WaterfallStep label="Loss UA · Internal" value={wf.varUaInternal} />
                <WaterfallStep label="Loss/Gain PTY" value={wf.varPty} />
                <WaterfallStep label="Actual Ton" value={wf.actualTon} isBase />
              </div>
            </CardContent>
          </Card>

          {/* Monthly Outlook + Fleet Readiness & Pareto */}
          <section className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Monthly Outlook (Sisa {outlook.remainingDays} Hari)</CardTitle>
                <CardDescription>
                  MTD Actual: {formatNumber(outlook.mtdActualTon, 1)} t · Target Bulan:{" "}
                  {formatNumber(outlook.monthPlanTotal, 1)} t
                </CardDescription>
              </CardHeader>
              <CardContent>
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-neutral-200 text-xs uppercase text-neutral-500">
                      <th className="py-2">Skenario</th>
                      <th className="py-2 text-right">Proyeksi Akhir Bulan</th>
                      <th className="py-2 text-right">% Plan</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-neutral-100">
                      <td className="py-2.5">
                        <span className="font-medium">Outlook A</span>
                        <span className="block text-xs text-neutral-500">
                          Stop berlanjut (0 t/hari sisa bulan)
                        </span>
                      </td>
                      <td className="py-2.5 text-right font-semibold tabular-nums">
                        {formatNumber(outlook.outlookA, 1)} t
                      </td>
                      <td className="py-2.5 text-right tabular-nums">
                        {outlook.monthPlanTotal > 0
                          ? `${formatNumber((outlook.outlookA / outlook.monthPlanTotal) * 100, 1)}%`
                          : "—"}
                      </td>
                    </tr>
                    <tr className="border-b border-neutral-100">
                      <td className="py-2.5">
                        <span className="font-medium">Outlook B</span>
                        <span className="block text-xs text-neutral-500">
                          Restart @ rata-rata MTD ({formatNumber(outlook.mtdAvgDailyTon, 1)} t/hari)
                        </span>
                      </td>
                      <td className="py-2.5 text-right font-semibold tabular-nums">
                        {formatNumber(outlook.outlookB, 1)} t
                      </td>
                      <td className="py-2.5 text-right tabular-nums">
                        {outlook.monthPlanTotal > 0
                          ? `${formatNumber((outlook.outlookB / outlook.monthPlanTotal) * 100, 1)}%`
                          : "—"}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5">
                        <span className="font-medium">Outlook C</span>
                        <span className="block text-xs text-neutral-500">
                          Restart @ Full Plan ({formatNumber(outlook.fullDailyPlanTon, 1)} t/hari)
                        </span>
                      </td>
                      <td className="py-2.5 text-right font-semibold tabular-nums">
                        {formatNumber(outlook.outlookC, 1)} t
                      </td>
                      <td className="py-2.5 text-right tabular-nums">
                        {outlook.monthPlanTotal > 0
                          ? `${formatNumber((outlook.outlookC / outlook.monthPlanTotal) * 100, 1)}%`
                          : "—"}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Fleet Readiness &amp; Plant Pareto</CardTitle>
                <CardDescription>
                  Total {readiness.totalUnits} unit · RFU {readiness.rfuCount} · Active BD{" "}
                  {readiness.activeBreakdown}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-2.5">
                    <p className="text-neutral-500">Ready in Charge</p>
                    <p className="mt-1 text-lg font-bold tabular-nums">
                      {readiness.readyInCharge}
                    </p>
                  </div>
                  <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-2.5">
                    <p className="text-neutral-500">Commissioning</p>
                    <p className="mt-1 text-lg font-bold tabular-nums">
                      {readiness.processCommissioning}
                    </p>
                  </div>
                  <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-2.5">
                    <p className="text-neutral-500">Not Commissioned</p>
                    <p className="mt-1 text-lg font-bold tabular-nums">
                      {readiness.notCommissioned}
                    </p>
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-semibold text-neutral-700">
                    Component Pareto (Jam BD)
                  </p>
                  {componentPareto.length === 0 ? (
                    <p className="text-xs text-neutral-400">
                      Tidak ada breakdown pada periode ini.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {componentPareto.slice(0, 5).map((item) => {
                        const maxH = Math.max(componentPareto[0]?.hours ?? 1, 1);
                        const pct = Math.min(100, Math.round((item.hours / maxH) * 100));
                        return (
                          <div key={item.component} className="space-y-1 text-xs">
                            <div className="flex justify-between">
                              <span>
                                {item.component} ({item.count}×)
                              </span>
                              <span className="tabular-nums font-medium">
                                {formatNumber(item.hours, 1)} jam
                              </span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-neutral-100">
                              <div
                                className="h-full rounded-full bg-neutral-900"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </section>
        </div>
      ) : (
        /* Tab 2: Owner Profit & Lost/Gain (Director / Finance only) */
        <div className="space-y-6">
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiBox
              title="Revenue Periode"
              value={formatRupiah(financeData.finansialHariIni.revenue)}
              sub={`Avg rate: ${formatRupiah(rate)}/t`}
            />
            <KpiBox
              title="Gross Profit"
              value={formatRupiah(financeData.finansialHariIni.profit)}
              sub={`Margin: ${formatRupiah(financeData.finansialHariIni.profitPerTon)}/t`}
            />
            <KpiBox
              title="Profit / EWH"
              value={formatRupiah(profitPerEwh)}
              sub={`${formatNumber(kpi.ewhHours, 1)} jam EWH`}
            />
            <KpiBox
              title="Piutang Usaha (AR)"
              value={formatRupiah(arAging.totalOutstanding)}
              sub={`${arAging.openCount} invoice terbuka · ${arAging.overdueCount} jatuh tempo (${formatRupiah(arAging.overdueAmount)})`}
            />
          </section>

          <Card>
            <CardHeader>
              <CardTitle>Estimasi Lost &amp; Gain dalam Rupiah</CardTitle>
              <CardDescription>
                Konversi deviasi tonase waterfall menggunakan rata-rata tarif{" "}
                {formatRupiah(rate)}/ton
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-4">
              <WaterfallStep label="Dampak PA" value={rpPa} isMoney />
              <WaterfallStep label="Dampak UA · Owner" value={rpUaOwner} isMoney />
              <WaterfallStep label="Dampak UA · Internal" value={rpUaInternal} isMoney />
              <WaterfallStep label="Dampak PTY" value={rpPty} isMoney />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>HPP &amp; Margin per Rute (PTR / RTP / PTP)</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-neutral-200 text-xs uppercase text-neutral-500">
                    <th className="py-2">Rute</th>
                    <th className="py-2 text-right">Ritase</th>
                    <th className="py-2 text-right">Tonase</th>
                    <th className="py-2 text-right">Revenue</th>
                    <th className="py-2 text-right">HPP/Ton</th>
                    <th className="py-2 text-right">Margin/Ton</th>
                  </tr>
                </thead>
                <tbody>
                  {routeFinancials.map((rf) => (
                    <tr key={rf.routeCode} className="border-b border-neutral-100">
                      <td className="py-2 font-medium">
                        {rf.routeCode} — {rf.routeName}
                      </td>
                      <td className="py-2 text-right tabular-nums">{rf.ritase}</td>
                      <td className="py-2 text-right tabular-nums">
                        {formatNumber(rf.tonase, 1)} t
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {formatRupiah(rf.revenue)}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {formatRupiah(rf.hppPerTon)}
                      </td>
                      <td className="py-2 text-right font-semibold tabular-nums">
                        {formatRupiah(rf.marginPerTon)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          <section className="grid gap-6 lg:grid-cols-5">
            <Card className="lg:col-span-3">
              <CardHeader>
                <CardTitle>Revenue vs HPP vs Profit</CardTitle>
                <CardDescription>
                  Perbandingan bulanan (6 bulan s/d periode terpilih)
                </CardDescription>
              </CardHeader>
              <CardContent>
                <RevenueHppProfitChart data={financeData.monthlyChart} />
              </CardContent>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>Akses Cepat Keuangan</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <Link href="/finance/profitabilitas" className="block font-medium hover:underline">
                  Rincian HPP per unit →
                </Link>
                <Link href="/finance/piutang" className="block font-medium hover:underline">
                  Penagihan &amp; Piutang (AR) →
                </Link>
                <Link href="/operations/solar" className="block font-medium hover:underline">
                  Konsumsi Solar &amp; Stok FT →
                </Link>
              </CardContent>
            </Card>
          </section>

          <Card>
            <CardHeader>
              <CardTitle>Performa Masing-Masing Unit</CardTitle>
            </CardHeader>
            <CardContent>
              <UnitPerformanceTable
                rows={financeData.unitPerformance}
                showDays={financeData.days > 1}
              />
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

function KpiBox({
  title,
  value,
  sub,
}: {
  title: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-4">
      <p className="text-[11px] font-medium uppercase tracking-wide text-neutral-500">
        {title}
      </p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-neutral-900">
        {value}
      </p>
      {sub && <p className="mt-1 text-xs text-neutral-500">{sub}</p>}
    </div>
  );
}

function WaterfallStep({
  label,
  value,
  isBase,
  isMoney,
}: {
  label: string;
  value: number;
  isBase?: boolean;
  isMoney?: boolean;
}) {
  const pos = value >= 0;
  return (
    <div
      className={cn(
        "rounded-lg border p-3",
        isBase
          ? "border-neutral-300 bg-neutral-50"
          : pos
            ? "border-emerald-200 bg-emerald-50/50"
            : "border-red-200 bg-red-50/50"
      )}
    >
      <p className="text-[11px] font-medium text-neutral-600">{label}</p>
      <p
        className={cn(
          "mt-1 text-base font-bold tabular-nums",
          isBase
            ? "text-neutral-900"
            : pos
              ? "text-emerald-700"
              : "text-red-700"
        )}
      >
        {!isBase && pos ? "+" : ""}
        {isMoney ? formatRupiah(value) : `${formatNumber(value, 1)} t`}
      </p>
    </div>
  );
}
