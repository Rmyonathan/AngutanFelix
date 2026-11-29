import {
  BreakdownComponent,
  CommissioningStatus,
  DeliveryOrderStatus,
  InvoiceStatus,
  UnitStatus,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  calculateMiningKpi,
  type MiningKpiResult,
} from "@/lib/calculations/mining-kpi";
import { computeDoHpp, DO_HPP_INCLUDE } from "@/lib/finance/do-hpp";
import {
  dateOnlyRange,
  diffDays,
  monthEnd,
  monthStart,
  parseDateOnly,
} from "@/lib/dates";

export type RouteFinancialRow = {
  routeCode: string;
  routeName: string;
  ritase: number;
  tonase: number;
  revenue: number;
  hpp: number;
  hppPerTon: number;
  marginPerTon: number;
  ratePerTon: number;
};

export type ExecutiveMiningData = {
  kpi: MiningKpiResult;
  mtdKpi: MiningKpiResult;
  outlook: {
    monthPlanTotal: number;
    mtdActualTon: number;
    elapsedDays: number;
    remainingDays: number;
    mtdAvgDailyTon: number;
    fullDailyPlanTon: number;
    outlookA: number;
    outlookB: number;
    outlookC: number;
  };
  readiness: {
    totalUnits: number;
    readyInCharge: number;
    processCommissioning: number;
    notCommissioned: number;
    activeBreakdown: number;
    rfuCount: number;
  };
  componentPareto: {
    component: string;
    hours: number;
    count: number;
  }[];
  isPeriodLocked: boolean;
  avgRealizedRatePerTon: number;
  routeFinancials: RouteFinancialRow[];
  arAging: {
    openCount: number;
    totalOutstanding: number;
    overdueCount: number;
    overdueAmount: number;
  };
};

const COMPONENT_LABELS: Record<BreakdownComponent, string> = {
  ENGINE: "Engine",
  CABIN_FRAME: "Cabin & Frame",
  WHEEL_TYRE: "Wheel & Tyre",
  TRANSMISSION: "Transmission",
  HYDRAULIC: "Hydraulic",
  ELECTRICAL: "Electrical",
  OTHER: "Lainnya",
};

export async function getExecutiveMiningData(params: {
  from: string;
  to: string;
  today: string;
}): Promise<ExecutiveMiningData> {
  const { from, to, today } = params;
  const mStart = monthStart(to);
  const mEnd = monthEnd(to);

  const [
    kpi,
    mtdKpi,
    monthPlans,
    units,
    openBreakdowns,
    periodBreakdowns,
    lockedCounts,
    routes,
    periodDos,
    openInvoices,
  ] = await Promise.all([
    calculateMiningKpi({ startDate: from, endDate: to }),
    calculateMiningKpi({ startDate: mStart, endDate: to }),
    prisma.productionPlan.findMany({
      where: { date: dateOnlyRange(mStart, mEnd) },
      select: { plannedTon: true },
    }),
    prisma.masterUnit.findMany({
      select: { id: true, commissioningStatus: true, status: true },
    }),
    prisma.breakdownHistory.findMany({
      where: { endTime: null },
      select: { unitId: true },
    }),
    prisma.breakdownHistory.findMany({
      where: { date: dateOnlyRange(from, to) },
      select: { component: true, downtimeHours: true },
    }),
    Promise.all([
      prisma.deliveryOrder.count({
        where: { date: dateOnlyRange(from, to), isLocked: true },
      }),
      prisma.productionPlan.count({
        where: { date: dateOnlyRange(from, to), isLocked: true },
      }),
      prisma.dailyUnitStatusLog.count({
        where: { date: dateOnlyRange(from, to), isLocked: true },
      }),
    ]),
    prisma.haulingRoute.findMany({
      where: { isActive: true },
      select: { id: true, code: true, name: true, ratePerTon: true },
      orderBy: { code: "asc" },
    }),
    prisma.deliveryOrder.findMany({
      where: {
        date: dateOnlyRange(from, to),
        status: {
          in: [
            DeliveryOrderStatus.VERIFIED,
            DeliveryOrderStatus.INVOICED,
            DeliveryOrderStatus.COMPLETED,
          ],
        },
      },
      include: {
        ...DO_HPP_INCLUDE,
        route: { select: { id: true, code: true, name: true, ratePerTon: true } },
      },
    }),
    prisma.invoice.findMany({
      where: { status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIAL] } },
      select: {
        totalAmount: true,
        paidAmount: true,
        withholdingAmount: true,
        dueDate: true,
      },
    }),
  ]);

  // Monthly Outlook
  const monthPlanTotal = monthPlans.reduce((s, p) => s + p.plannedTon, 0);
  const daysInMonth = diffDays(mStart, mEnd) + 1;
  const elapsedDays = Math.max(1, diffDays(mStart, to) + 1);
  const remainingDays = Math.max(0, diffDays(to, mEnd));
  const mtdAvgDailyTon = mtdKpi.actualTon / elapsedDays;
  const fullDailyPlanTon = daysInMonth > 0 ? monthPlanTotal / daysInMonth : 0;

  const outlookA = mtdKpi.actualTon;
  const outlookB = mtdKpi.actualTon + remainingDays * mtdAvgDailyTon;
  const outlookC = mtdKpi.actualTon + remainingDays * fullDailyPlanTon;

  // Fleet Readiness
  const readyInCharge = units.filter(
    (u) => u.commissioningStatus === CommissioningStatus.READY_IN_CHARGE
  ).length;
  const processCommissioning = units.filter(
    (u) => u.commissioningStatus === CommissioningStatus.PROCESS_COMMISSIONING
  ).length;
  const notCommissioned = units.filter(
    (u) => u.commissioningStatus === CommissioningStatus.NOT_COMMISSIONED
  ).length;

  const bdUnitIds = new Set<string>([
    ...units
      .filter((u) => u.status === UnitStatus.BREAKDOWN)
      .map((u) => u.id),
    ...openBreakdowns.map((b) => b.unitId),
  ]);
  const activeBreakdown = bdUnitIds.size;
  const rfuCount = Math.max(0, readyInCharge - activeBreakdown);

  // Component Pareto
  const paretoMap = new Map<string, { hours: number; count: number }>();
  for (const b of periodBreakdowns) {
    const label = b.component
      ? COMPONENT_LABELS[b.component]
      : "Belum Diklasifikasi";
    const cur = paretoMap.get(label) ?? { hours: 0, count: 0 };
    cur.hours += b.downtimeHours ?? 0;
    cur.count += 1;
    paretoMap.set(label, cur);
  }
  const componentPareto = Array.from(paretoMap.entries())
    .map(([component, v]) => ({ component, hours: v.hours, count: v.count }))
    .sort((a, b) => b.hours - a.hours);

  // Route Financials
  const hppMap = computeDoHpp(periodDos);
  const routeAgg = new Map<
    string,
    {
      routeCode: string;
      routeName: string;
      ratePerTon: number;
      ritase: number;
      tonase: number;
      revenue: number;
      hpp: number;
    }
  >();
  for (const r of routes) {
    routeAgg.set(r.id, {
      routeCode: r.code,
      routeName: r.name,
      ratePerTon: r.ratePerTon,
      ritase: 0,
      tonase: 0,
      revenue: 0,
      hpp: 0,
    });
  }

  let totalRev = 0;
  let totalTon = 0;
  for (const d of periodDos) {
    const ton = d.netWeight ?? d.netto ?? 0;
    const hppRes = hppMap.get(d.id);
    const rev = hppRes?.revenue ?? ton * d.ratePerTon;
    const hpp = hppRes?.totalHpp ?? 0;
    totalRev += rev;
    totalTon += ton;

    if (d.routeId && routeAgg.has(d.routeId)) {
      const bucket = routeAgg.get(d.routeId)!;
      bucket.ritase += 1;
      bucket.tonase += ton;
      bucket.revenue += rev;
      bucket.hpp += hpp;
    }
  }

  const routeRates = routes.filter((r) => r.ratePerTon > 0).map((r) => r.ratePerTon);
  const fallbackRate =
    routeRates.length > 0
      ? routeRates.reduce((a, b) => a + b, 0) / routeRates.length
      : 0;
  const avgRealizedRatePerTon = totalTon > 0 ? totalRev / totalTon : fallbackRate;

  const routeFinancials: RouteFinancialRow[] = Array.from(routeAgg.values()).map(
    (b) => ({
      routeCode: b.routeCode,
      routeName: b.routeName,
      ritase: b.ritase,
      tonase: b.tonase,
      revenue: b.revenue,
      hpp: b.hpp,
      hppPerTon: b.tonase > 0 ? b.hpp / b.tonase : 0,
      marginPerTon: b.tonase > 0 ? (b.revenue - b.hpp) / b.tonase : 0,
      ratePerTon: b.ratePerTon,
    })
  );

  // AR Aging
  const todayDate = parseDateOnly(today);
  let totalOutstanding = 0;
  let overdueCount = 0;
  let overdueAmount = 0;
  for (const inv of openInvoices) {
    const rem = Math.max(
      0,
      inv.totalAmount - inv.paidAmount - inv.withholdingAmount
    );
    totalOutstanding += rem;
    if (inv.dueDate < todayDate && rem > 0) {
      overdueCount += 1;
      overdueAmount += rem;
    }
  }

  return {
    kpi,
    mtdKpi,
    outlook: {
      monthPlanTotal,
      mtdActualTon: mtdKpi.actualTon,
      elapsedDays,
      remainingDays,
      mtdAvgDailyTon,
      fullDailyPlanTon,
      outlookA,
      outlookB,
      outlookC,
    },
    readiness: {
      totalUnits: units.length,
      readyInCharge,
      processCommissioning,
      notCommissioned,
      activeBreakdown,
      rfuCount,
    },
    componentPareto,
    isPeriodLocked: lockedCounts[0] + lockedCounts[1] + lockedCounts[2] > 0,
    avgRealizedRatePerTon,
    routeFinancials,
    arAging: {
      openCount: openInvoices.length,
      totalOutstanding,
      overdueCount,
      overdueAmount,
    },
  };
}
