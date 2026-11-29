"use server";

import { revalidatePath } from "next/cache";
import { AuditAction, DeliveryOrderStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/session";
import { canVerifyFieldDocs, hasPermission, ROLES } from "@/lib/auth/rbac";
import { dateOnlyRange, tryParseDateOnly } from "@/lib/dates";
import type { ActionResult } from "@/lib/actions/types";

const periodLockSchema = z.object({
  startDate: z.string().min(1),
  endDate: z.string().min(1),
  lock: z.boolean(),
});

export type PeriodLockInput = z.infer<typeof periodLockSchema>;

function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export async function canLockPeriodRole(role: string): Promise<boolean> {
  return (
    role === ROLES.OWNER ||
    role === ROLES.MANAGER ||
    role === ROLES.ADMIN ||
    hasPermission(role, "*") ||
    canVerifyFieldDocs(role)
  );
}

export async function lockPeriod(
  raw: PeriodLockInput
): Promise<ActionResult<{ dos: number; plans: number; logs: number }>> {
  try {
    const session = await requireSession();
    if (!(await canLockPeriodRole(session.user.role))) {
      return {
        success: false,
        error: "Forbidden: hanya SPV / Director / Admin yang dapat mengunci periode",
      };
    }

    const parsed = periodLockSchema.safeParse(raw);
    if (!parsed.success) {
      return { success: false, error: "Parameter periode tidak valid" };
    }

    const { startDate, endDate, lock } = parsed.data;
    const s = tryParseDateOnly(startDate);
    const e = tryParseDateOnly(endDate);
    if (!s || !e) return { success: false, error: "Tanggal tidak valid" };

    const range = dateOnlyRange(startDate, endDate);

    const counts = await prisma.$transaction(async (tx) => {
      const [dos, plans, logs] = await Promise.all([
        tx.deliveryOrder.updateMany({
          where: {
            date: range,
            status: {
              in: [
                DeliveryOrderStatus.VERIFIED,
                DeliveryOrderStatus.INVOICED,
                DeliveryOrderStatus.COMPLETED,
              ],
            },
          },
          data: { isLocked: lock },
        }),
        tx.productionPlan.updateMany({
          where: { date: range },
          data: { isLocked: lock },
        }),
        tx.dailyUnitStatusLog.updateMany({
          where: { date: range },
          data: { isLocked: lock },
        }),
      ]);

      await tx.auditLog.create({
        data: {
          userId: session.user.id,
          action: AuditAction.UPDATE,
          tableName: "PeriodLock",
          recordId: `${startDate}_${endDate}`,
          oldData: Prisma.JsonNull,
          newData: toJson({
            startDate,
            endDate,
            lock,
            deliveryOrders: dos.count,
            productionPlans: plans.count,
            unitStatusLogs: logs.count,
          }),
        },
      });

      return { dos: dos.count, plans: plans.count, logs: logs.count };
    });

    revalidatePath("/dashboard");
    revalidatePath("/operations/unit-hours");
    revalidatePath("/operations/import");
    revalidatePath("/operations/trips");
    return { success: true, data: counts };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Gagal mengubah kunci periode",
    };
  }
}
