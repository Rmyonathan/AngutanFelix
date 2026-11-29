import { redirect } from "next/navigation";
import { PicaClient } from "@/components/operations/pica-client";
import { requireSession } from "@/lib/auth/session";
import { canManageTrips, hasPermission } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { todayDateOnly } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function PicaPage() {
  const session = await requireSession();
  const canRead =
    hasPermission(session.user.role, "operations:read") ||
    canManageTrips(session.user.role) ||
    hasPermission(session.user.role, "breakdown:read");
  if (!canRead) redirect("/dashboard?error=forbidden");

  const canWrite =
    canManageTrips(session.user.role) ||
    hasPermission(session.user.role, "breakdown:write") ||
    hasPermission(session.user.role, "*");

  const items = await prisma.picaItem.findMany({
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
  });

  return (
    <PicaClient
      canWrite={canWrite}
      today={todayDateOnly()}
      items={items.map((item) => ({
        id: item.id,
        picaNo: item.picaNo,
        date: item.date.toISOString().slice(0, 10),
        problem: item.problem,
        identification: item.identification,
        correctiveAction: item.correctiveAction,
        issuedBy: item.issuedBy,
        pic: item.pic,
        dueDate: item.dueDate ? item.dueDate.toISOString().slice(0, 10) : null,
        status: item.status,
      }))}
    />
  );
}
