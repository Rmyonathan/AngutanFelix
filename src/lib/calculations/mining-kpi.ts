import {
  DeliveryOrderStatus,
  LossOwner,
  UnitStatusCode,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { parseDateOnly } from "@/lib/dates";

export type MiningKpiParams = {
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  routeId?: string;
};

export type MiningKpiResult = {
  startDate: string;
  endDate: string;
  routeId: string | null;
  planTon: number;
  planRit: number;
  plannedUnits: number;
  actualTon: number;
  actualRit: number;
  mohh: number;
  ewhHours: number;
  bdHours: number;
  standbyHours: number;
  delayHours: number;
  ownerLossHours: number;
  internalLossHours: number;
  targetPa: number;
  targetUa: number;
  targetPty: number;
  actualPa: number;
  actualUa: number;
  actualPty: number;
  waterfall: {
    planTon: number;
    afterPa: number;
    varPa: number;
    afterUa: number;
    varUaTotal: number;
    varUaOwner: number;
    varUaInternal: number;
    varPty: number;
    actualTon: number;
  };
};

type PlanInput = {
  plannedUnits: number;
  plannedRit: number;
  plannedTon: number;
  mohhPerUnit: number;
  targetPa: number;
  targetUa: number;
  targetPty: number;
};

type LogInput = {
  statusCode: UnitStatusCode;
  lossOwner: LossOwner;
  durationHours: number;
};

type DoInput = {
  netWeight: number | null;
  netto: number | null;
};

/** Pure calculation helper for Mining KPI & Lost/Gain Waterfall. */
export function computeMiningKpiFromData(
  params: MiningKpiParams,
  plans: PlanInput[],
  logs: LogInput[],
  dos: DoInput[]
): MiningKpiResult {
  let planTon = 0;
  let planRit = 0;
  let plannedUnits = 0;
  let weightSum = 0;
  let weightedPa = 0;
  let weightedUa = 0;
  let weightedPty = 0;

  for (const p of plans) {
    planTon += p.plannedTon;
    planRit += p.plannedRit;
    plannedUnits += p.plannedUnits;
    const w = p.plannedUnits * p.mohhPerUnit;
    weightSum += w;
    weightedPa += p.targetPa * w;
    weightedUa += p.targetUa * w;
    weightedPty += p.targetPty * w;
  }

  const targetPa = weightSum > 0 ? weightedPa / weightSum : 0.85;
  const targetUa = weightSum > 0 ? weightedUa / weightSum : 0.70;
  const targetPty = weightSum > 0 ? weightedPty / weightSum : 28.0;

  let mohh = 0;
  let ewhHours = 0;
  let bdHours = 0;
  let standbyHours = 0;
  let delayHours = 0;
  let ownerLossHours = 0;
  let internalLossHours = 0;

  for (const l of logs) {
    const h = l.durationHours;
    mohh += h;
    if (l.statusCode === UnitStatusCode.EWH) {
      ewhHours += h;
    } else if (l.statusCode === UnitStatusCode.BD) {
      bdHours += h;
    } else if (
      l.statusCode === UnitStatusCode.S9_STOP_OPS ||
      l.statusCode === UnitStatusCode.S_RAIN ||
      l.statusCode === UnitStatusCode.S_NO_OP
    ) {
      standbyHours += h;
    } else if (
      l.statusCode === UnitStatusCode.D_QUEUE ||
      l.statusCode === UnitStatusCode.D_INTERNAL
    ) {
      delayHours += h;
    }

    if (l.statusCode !== UnitStatusCode.EWH && l.statusCode !== UnitStatusCode.BD) {
      if (l.lossOwner === LossOwner.OWNER_PKP) {
        ownerLossHours += h;
      } else if (l.lossOwner === LossOwner.INTERNAL) {
        internalLossHours += h;
      }
    }
  }

  let actualTon = 0;
  for (const d of dos) {
    actualTon += d.netWeight ?? d.netto ?? 0;
  }
  const actualRit = dos.length;

  const actualPa = mohh > 0 ? (mohh - bdHours) / mohh : 0;
  const availableHours = mohh - bdHours;
  const actualUa = availableHours > 0 ? ewhHours / availableHours : 0;
  const actualPty = ewhHours > 0 ? actualTon / ewhHours : 0;

  // Waterfall Variance (Plan Ton -> Actual Ton)
  const afterPa = mohh * actualPa * targetUa * targetPty;
  const varPa = afterPa - planTon;

  const afterUa = mohh * actualPa * actualUa * targetPty;
  const varUaTotal = afterUa - afterPa;

  const totalOwnerInternal = ownerLossHours + internalLossHours;
  const varUaOwner =
    totalOwnerInternal > 0
      ? varUaTotal * (ownerLossHours / totalOwnerInternal)
      : 0;
  const varUaInternal = varUaTotal - varUaOwner;

  const varPty = actualTon - afterUa;

  return {
    startDate: params.startDate,
    endDate: params.endDate,
    routeId: params.routeId ?? null,
    planTon,
    planRit,
    plannedUnits,
    actualTon,
    actualRit,
    mohh,
    ewhHours,
    bdHours,
    standbyHours,
    delayHours,
    ownerLossHours,
    internalLossHours,
    targetPa,
    targetUa,
    targetPty,
    actualPa,
    actualUa,
    actualPty,
    waterfall: {
      planTon,
      afterPa,
      varPa,
      afterUa,
      varUaTotal,
      varUaOwner,
      varUaInternal,
      varPty,
      actualTon,
    },
  };
}

/**
 * Aggregates ProductionPlan, DailyUnitStatusLog, and VERIFIED/INVOICED/COMPLETED
 * DeliveryOrder records for any date range (Daily, Weekly, MTD, YTD).
 */
export async function calculateMiningKpi(
  params: MiningKpiParams
): Promise<MiningKpiResult> {
  const start = parseDateOnly(params.startDate);
  const end = parseDateOnly(params.endDate);

  const [plans, logs, dos] = await Promise.all([
    prisma.productionPlan.findMany({
      where: {
        date: { gte: start, lte: end },
        ...(params.routeId ? { routeId: params.routeId } : {}),
      },
      select: {
        plannedUnits: true,
        plannedRit: true,
        plannedTon: true,
        mohhPerUnit: true,
        targetPa: true,
        targetUa: true,
        targetPty: true,
      },
    }),
    prisma.dailyUnitStatusLog.findMany({
      where: {
        date: { gte: start, lte: end },
      },
      select: {
        statusCode: true,
        lossOwner: true,
        durationHours: true,
      },
    }),
    prisma.deliveryOrder.findMany({
      where: {
        date: { gte: start, lte: end },
        status: {
          in: [
            DeliveryOrderStatus.VERIFIED,
            DeliveryOrderStatus.INVOICED,
            DeliveryOrderStatus.COMPLETED,
          ],
        },
        ...(params.routeId ? { routeId: params.routeId } : {}),
      },
      select: {
        netWeight: true,
        netto: true,
      },
    }),
  ]);

  return computeMiningKpiFromData(params, plans, logs, dos);
}
