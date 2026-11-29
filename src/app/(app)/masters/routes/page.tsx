import { RoutesClient } from "@/components/masters/routes-client";
import { prisma } from "@/lib/prisma";
import { getCurrentSession } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";

export const dynamic = "force-dynamic";

export default async function MastersRoutesPage() {
  const session = await getCurrentSession();
  const canWrite =
    !!session &&
    (hasPermission(session.user.role, "masters:write") ||
      hasPermission(session.user.role, "*"));

  const routes = await prisma.haulingRoute.findMany({
    orderBy: { code: "asc" },
  });

  return (
    <RoutesClient
      canWrite={canWrite}
      routes={routes.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        distanceKm: r.distanceKm,
        targetRitPerUnitDay: r.targetRitPerUnitDay,
        targetPayloadTon: r.targetPayloadTon,
        useEgiAverageWeight: r.useEgiAverageWeight,
        ratePerTon: r.ratePerTon,
        effectiveFrom: r.effectiveFrom
          ? r.effectiveFrom.toISOString().slice(0, 10)
          : null,
        effectiveTo: r.effectiveTo
          ? r.effectiveTo.toISOString().slice(0, 10)
          : null,
        isActive: r.isActive,
      }))}
    />
  );
}
