import { redirect } from "next/navigation";
import {
  CommissioningStatus,
  HaulingShift,
  UnitStatusCode,
} from "@prisma/client";
import { UnitHoursClient } from "@/components/operations/unit-hours-client";
import { requireSession } from "@/lib/auth/session";
import { canManageTrips } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import {
  addDays,
  parseDateOnly,
  parseWibDateTime,
  todayDateOnly,
  tryParseDateOnly,
} from "@/lib/dates";

export const dynamic = "force-dynamic";

function computeClippedBdHours(
  breakdowns: { startTime: Date; endTime: Date | null }[],
  shiftStart: Date,
  shiftEnd: Date
): number {
  let totalMs = 0;
  for (const bd of breakdowns) {
    const s = bd.startTime > shiftStart ? bd.startTime : shiftStart;
    const eRaw = bd.endTime ?? shiftEnd;
    const e = eRaw < shiftEnd ? eRaw : shiftEnd;
    if (e > s) {
      totalMs += e.getTime() - s.getTime();
    }
  }
  const hours = totalMs / 3_600_000;
  return Math.min(12, Math.round(hours * 100) / 100);
}

export default async function UnitHoursPage({
  searchParams,
}: {
  searchParams?: { date?: string; shift?: string };
}) {
  const session = await requireSession();
  if (!canManageTrips(session.user.role)) {
    redirect("/dashboard?error=forbidden");
  }

  const today = todayDateOnly();
  const selectedDate =
    searchParams?.date && tryParseDateOnly(searchParams.date)
      ? searchParams.date
      : today;
  const selectedShift: HaulingShift =
    searchParams?.shift === "NIGHT" ? HaulingShift.NIGHT : HaulingShift.DAY;

  const dateObj = parseDateOnly(selectedDate);

  // 12-hour shift window in WIB: DAY = 06:00-18:00, NIGHT = 18:00-06:00(+1d)
  const shiftStart =
    selectedShift === HaulingShift.DAY
      ? parseWibDateTime(`${selectedDate}T06:00`)
      : parseWibDateTime(`${selectedDate}T18:00`);
  const shiftEnd =
    selectedShift === HaulingShift.DAY
      ? parseWibDateTime(`${selectedDate}T18:00`)
      : parseWibDateTime(`${addDays(selectedDate, 1)}T06:00`);

  const [units, logs, breakdowns, routes, plans] = await Promise.all([
    prisma.masterUnit.findMany({
      where: { commissioningStatus: CommissioningStatus.READY_IN_CHARGE },
      select: { id: true, unitNumber: true, egiCode: true },
      orderBy: { unitNumber: "asc" },
    }),
    prisma.dailyUnitStatusLog.findMany({
      where: { date: dateObj, shift: selectedShift },
    }),
    prisma.breakdownHistory.findMany({
      where: {
        startTime: { lt: shiftEnd },
        OR: [{ endTime: null }, { endTime: { gt: shiftStart } }],
      },
      select: { unitId: true, startTime: true, endTime: true },
    }),
    prisma.haulingRoute.findMany({
      where: { isActive: true },
      select: { id: true, code: true, name: true, targetRitPerUnitDay: true, targetPayloadTon: true },
      orderBy: { code: "asc" },
    }),
    prisma.productionPlan.findMany({
      include: { route: { select: { code: true, name: true } } },
      orderBy: [{ date: "desc" }, { shift: "asc" }],
      take: 60,
    }),
  ]);

  const bdByUnit = new Map<string, { startTime: Date; endTime: Date | null }[]>();
  for (const bd of breakdowns) {
    const list = bdByUnit.get(bd.unitId) ?? [];
    list.push(bd);
    bdByUnit.set(bd.unitId, list);
  }

  const logsByUnit = new Map<string, typeof logs>();
  for (const l of logs) {
    const list = logsByUnit.get(l.unitId) ?? [];
    list.push(l);
    logsByUnit.set(l.unitId, list);
  }

  const matrixRows = units.map((u) => {
    const unitLogs = logsByUnit.get(u.id) ?? [];
    const autoBdHours = computeClippedBdHours(
      bdByUnit.get(u.id) ?? [],
      shiftStart,
      shiftEnd
    );
    const hasSaved = unitLogs.length > 0;
    const isLocked = unitLogs.some((l) => l.isLocked);

    const hours: Record<UnitStatusCode, number> = {
      EWH: 0,
      S9_STOP_OPS: 0,
      S_RAIN: 0,
      S_NO_OP: 0,
      D_QUEUE: 0,
      D_INTERNAL: 0,
      BD: 0,
    };

    if (hasSaved) {
      for (const l of unitLogs) {
        hours[l.statusCode] = l.durationHours;
      }
    } else {
      hours.BD = autoBdHours;
      hours.EWH = Number(Math.max(0, 12 - autoBdHours).toFixed(2));
    }

    return {
      unitId: u.id,
      unitNumber: u.unitNumber,
      egiCode: u.egiCode,
      autoBdHours,
      hasSaved,
      isLocked,
      hours,
      notes: unitLogs.find((l) => l.notes)?.notes ?? "",
    };
  });

  return (
    <UnitHoursClient
      selectedDate={selectedDate}
      selectedShift={selectedShift}
      matrixRows={matrixRows}
      routes={routes}
      plans={plans.map((p) => ({
        id: p.id,
        date: p.date.toISOString().slice(0, 10),
        routeId: p.routeId,
        routeCode: p.route.code,
        routeName: p.route.name,
        shift: p.shift,
        plannedUnits: p.plannedUnits,
        plannedRit: p.plannedRit,
        plannedTon: p.plannedTon,
        mohhPerUnit: p.mohhPerUnit,
        targetPa: p.targetPa,
        targetUa: p.targetUa,
        targetPty: p.targetPty,
        isLocked: p.isLocked,
      }))}
    />
  );
}
