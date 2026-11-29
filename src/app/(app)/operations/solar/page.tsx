import { redirect } from "next/navigation";
import { DeliveryOrderStatus } from "@prisma/client";
import { FuelConsumptionView } from "@/components/operations/fuel-consumption-view";
import { requireSession } from "@/lib/auth/session";
import { canManageTrips, canViewFuel, hasPermission } from "@/lib/auth/rbac";
import { getFuelConsumption } from "@/lib/operations/fuel-consumption";
import { dateOnlyRange, monthStart, todayDateOnly, tryParseDateOnly } from "@/lib/dates";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

function dateParam(v: string | undefined, fallback: string): string {
  return v && tryParseDateOnly(v) ? v.slice(0, 10) : fallback;
}

export default async function FuelConsumptionPage({
  searchParams,
}: {
  searchParams: { from?: string; to?: string; unitId?: string; threshold?: string };
}) {
  const session = await requireSession();
  if (!canViewFuel(session.user.role)) redirect("/dashboard?error=forbidden");

  const today = todayDateOnly();
  const from = dateParam(searchParams.from, monthStart(today));
  let to = dateParam(searchParams.to, today);
  if (to < from) to = from;
  const threshold = Math.min(100, Math.max(5, Number(searchParams.threshold) || 15));

  const canWriteStock =
    canManageTrips(session.user.role) ||
    hasPermission(session.user.role, "hpp:write") ||
    hasPermission(session.user.role, "*");

  const [data, stockLogs, latestStock, doAgg] = await Promise.all([
    getFuelConsumption({
      from,
      to,
      unitId: searchParams.unitId || null,
      thresholdPercent: threshold,
    }),
    prisma.fuelStockLog.findMany({
      where: { date: dateOnlyRange(from, to) },
      orderBy: { date: "desc" },
    }),
    prisma.fuelStockLog.findFirst({
      orderBy: { date: "desc" },
      select: { closingStock: true, date: true },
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
        ...(searchParams.unitId ? { unitId: searchParams.unitId } : {}),
      },
      select: { kmHauling: true },
    }),
  ]);

  let totalFuelOut = 0;
  let totalDtHauling = 0;
  let totalDeliveryIn = 0;
  for (const s of stockLogs) {
    totalFuelOut +=
      s.fuelOutDtHauling +
      s.fuelOutLv +
      s.fuelOutGenset +
      s.fuelOutRunningUnit;
    totalDtHauling += s.fuelOutDtHauling;
    totalDeliveryIn += s.deliveryIn;
  }

  const dtKm = doAgg.reduce((acc, d) => acc + (d.kmHauling ?? 0), 0);
  const dtRitase = doAgg.length;

  return (
    <FuelConsumptionView
      data={data}
      today={today}
      canWriteStock={canWriteStock}
      ftSummary={{
        totalFuelOut,
        totalDtHauling,
        totalDeliveryIn,
        latestClosingStock: latestStock?.closingStock ?? 0,
        dtKm,
        dtRitase,
        burnLPerKm: dtKm > 0 ? totalDtHauling / dtKm : 0,
        burnLPerRit: dtRitase > 0 ? totalDtHauling / dtRitase : 0,
      }}
      stockLogs={stockLogs.map((s) => ({
        id: s.id,
        date: s.date.toISOString().slice(0, 10),
        openingStock: s.openingStock,
        deliveryIn: s.deliveryIn,
        totalizerStart: s.totalizerStart,
        totalizerEnd: s.totalizerEnd,
        fuelOutDtHauling: s.fuelOutDtHauling,
        fuelOutLv: s.fuelOutLv,
        fuelOutGenset: s.fuelOutGenset,
        fuelOutRunningUnit: s.fuelOutRunningUnit,
        borrowedMtp: s.borrowedMtp,
        closingStock: s.closingStock,
        fuelPricePerLiter: s.fuelPricePerLiter,
        notes: s.notes,
      }))}
    />
  );
}
