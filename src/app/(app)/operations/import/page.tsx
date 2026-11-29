import { redirect } from "next/navigation";
import { ImportClient } from "@/components/operations/import-client";
import { requireSession } from "@/lib/auth/session";
import { canManageTrips } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function OperationsImportPage() {
  const session = await requireSession();
  if (!canManageTrips(session.user.role)) {
    redirect("/dashboard?error=forbidden");
  }

  const [units, drivers, routes] = await Promise.all([
    prisma.masterUnit.findMany({
      select: {
        id: true,
        unitNumber: true,
        egiCode: true,
        defaultAverageTon: true,
      },
      orderBy: { unitNumber: "asc" },
    }),
    prisma.masterDriver.findMany({
      select: { id: true, name: true, driverId: true },
      orderBy: { name: "asc" },
    }),
    prisma.haulingRoute.findMany({
      where: { isActive: true },
      select: {
        id: true,
        code: true,
        name: true,
        distanceKm: true,
        ratePerTon: true,
        useEgiAverageWeight: true,
      },
      orderBy: { code: "asc" },
    }),
  ]);

  return <ImportClient units={units} drivers={drivers} routes={routes} />;
}
