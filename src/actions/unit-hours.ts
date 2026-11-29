"use server";

import { revalidatePath } from "next/cache";
import {
  AuditAction,
  HaulingShift,
  Prisma,
  UnitStatusCode,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/session";
import { canManageTrips } from "@/lib/auth/rbac";
import { addDays, parseDateOnly, tryParseDateOnly } from "@/lib/dates";
import { UNIT_STATUS_COLUMNS } from "@/lib/operations/unit-status-meta";
import type { ActionResult } from "@/lib/actions/types";

const MOHH_HOURS = 12;

const unitEntrySchema = z.object({
  unitId: z.string().min(1),
  unitNumber: z.string().optional(),
  hours: z.record(z.nativeEnum(UnitStatusCode), z.coerce.number().min(0).max(12)),
  notes: z.string().optional().nullable(),
});

const saveMatrixSchema = z.object({
  date: z.string().min(1),
  shift: z.nativeEnum(HaulingShift),
  entries: z.array(unitEntrySchema).min(1, "Minimal 1 unit"),
});

export type SaveUnitHoursInput = z.infer<typeof saveMatrixSchema>;

const planRangeSchema = z.object({
  startDate: z.string().min(1, "Tanggal mulai wajib"),
  endDate: z.string().min(1, "Tanggal selesai wajib"),
  routeId: z.string().min(1, "Pilih rute"),
  shift: z.nativeEnum(HaulingShift),
  plannedUnits: z.coerce.number().int().min(1, "Minimal 1 unit"),
  plannedRit: z.coerce.number().int().min(1, "Minimal 1 rit"),
  plannedTon: z.coerce.number().positive("Target tonase harus > 0"),
  mohhPerUnit: z.coerce.number().positive().default(12),
  targetPa: z.coerce.number().min(0.01).max(1).default(0.85),
  targetUa: z.coerce.number().min(0.01).max(1).default(0.70),
  targetPty: z.coerce.number().positive().default(28.0),
});

export type PlanRangeInput = z.input<typeof planRangeSchema>;

function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export async function saveDailyUnitHours(
  raw: SaveUnitHoursInput
): Promise<ActionResult<{ savedUnits: number }>> {
  try {
    const session = await requireSession();
    if (!canManageTrips(session.user.role)) {
      return { success: false, error: "Forbidden: ADMIN/OWNER only" };
    }

    const parsed = saveMatrixSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Data tidak valid",
      };
    }

    const date = tryParseDateOnly(parsed.data.date);
    if (!date) return { success: false, error: "Tanggal tidak valid" };

    for (const entry of parsed.data.entries) {
      const total = UNIT_STATUS_COLUMNS.reduce(
        (acc, col) => acc + (entry.hours[col.code] ?? 0),
        0
      );
      if (Math.abs(total - MOHH_HOURS) > 0.01) {
        return {
          success: false,
          error: `Unit ${entry.unitNumber ?? entry.unitId}: total jam harus ${MOHH_HOURS} jam (saat ini ${total.toFixed(2)} jam)`,
        };
      }
    }

    const unitIds = parsed.data.entries.map((e) => e.unitId);

    const savedUnits = await prisma.$transaction(async (tx) => {
      const existing = await tx.dailyUnitStatusLog.findMany({
        where: {
          date,
          shift: parsed.data.shift,
          unitId: { in: unitIds },
        },
      });
      const lockedUnits = new Set(
        existing.filter((x) => x.isLocked).map((x) => x.unitId)
      );
      if (lockedUnits.size > 0) {
        throw new Error(
          `Periode ${parsed.data.date} (${parsed.data.shift}) sudah dikunci (Period Lock). Buka kunci dulu di Dashboard.`
        );
      }

      let count = 0;
      for (const entry of parsed.data.entries) {
        if (lockedUnits.has(entry.unitId)) continue;

        const prevForUnit = existing.filter((x) => x.unitId === entry.unitId);
        await tx.dailyUnitStatusLog.deleteMany({
          where: {
            date,
            shift: parsed.data.shift,
            unitId: entry.unitId,
            isLocked: false,
          },
        });

        const toCreate = UNIT_STATUS_COLUMNS.filter(
          (col) => (entry.hours[col.code] ?? 0) > 0
        ).map((col) => ({
          unitId: entry.unitId,
          date,
          shift: parsed.data.shift,
          statusCode: col.code,
          lossOwner: col.defaultOwner,
          durationHours: Number((entry.hours[col.code] ?? 0).toFixed(2)),
          notes: entry.notes?.trim() || null,
        }));

        if (toCreate.length > 0) {
          await tx.dailyUnitStatusLog.createMany({ data: toCreate });
        }

        await tx.auditLog.create({
          data: {
            userId: session.user.id,
            action: prevForUnit.length > 0 ? AuditAction.UPDATE : AuditAction.CREATE,
            tableName: "DailyUnitStatusLog",
            recordId: `${parsed.data.date}_${parsed.data.shift}_${entry.unitId}`,
            oldData: prevForUnit.length > 0 ? toJson(prevForUnit) : Prisma.JsonNull,
            newData: toJson(toCreate),
          },
        });
        count++;
      }
      return count;
    });

    revalidatePath("/operations/unit-hours");
    revalidatePath("/dashboard");
    return { success: true, data: { savedUnits } };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Gagal menyimpan jam operasi",
    };
  }
}

export type CopiedUnitMap = Record<
  string,
  { hours: Partial<Record<UnitStatusCode, number>>; notes: string }
>;

export async function copyYesterdayUnitHours(
  dateStr: string,
  shift: HaulingShift
): Promise<ActionResult<CopiedUnitMap>> {
  try {
    const session = await requireSession();
    if (!canManageTrips(session.user.role)) {
      return { success: false, error: "Forbidden" };
    }

    const yesterdayStr = addDays(dateStr, -1);
    const yesterday = parseDateOnly(yesterdayStr);

    const logs = await prisma.dailyUnitStatusLog.findMany({
      where: { date: yesterday, shift },
    });

    if (logs.length === 0) {
      return {
        success: false,
        error: `Belum ada data jam operasi pada ${yesterdayStr} (${shift})`,
      };
    }

    const map: CopiedUnitMap = {};
    for (const log of logs) {
      if (!map[log.unitId]) {
        map[log.unitId] = { hours: {}, notes: log.notes ?? "" };
      }
      map[log.unitId].hours[log.statusCode] =
        (map[log.unitId].hours[log.statusCode] ?? 0) + log.durationHours;
      if (log.notes && !map[log.unitId].notes) {
        map[log.unitId].notes = log.notes;
      }
    }

    return { success: true, data: map };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Gagal menyalin status kemarin",
    };
  }
}

export async function upsertProductionPlans(
  raw: PlanRangeInput
): Promise<ActionResult<{ count: number }>> {
  try {
    const session = await requireSession();
    if (!canManageTrips(session.user.role)) {
      return { success: false, error: "Forbidden: ADMIN/OWNER only" };
    }

    const parsed = planRangeSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Data plan tidak valid",
      };
    }

    const d = parsed.data;
    const start = tryParseDateOnly(d.startDate);
    const end = tryParseDateOnly(d.endDate);
    if (!start || !end) return { success: false, error: "Tanggal tidak valid" };
    if (end < start) {
      return { success: false, error: "Tanggal selesai harus >= tanggal mulai" };
    }

    const dates: string[] = [];
    let cur = d.startDate;
    while (cur <= d.endDate) {
      dates.push(cur);
      if (dates.length > 90) {
        return { success: false, error: "Maksimal 90 hari per sekali generate" };
      }
      cur = addDays(cur, 1);
    }

    const count = await prisma.$transaction(async (tx) => {
      let saved = 0;
      for (const dateStr of dates) {
        const dt = parseDateOnly(dateStr);
        const existing = await tx.productionPlan.findUnique({
          where: {
            date_routeId_shift: {
              date: dt,
              routeId: d.routeId,
              shift: d.shift,
            },
          },
        });
        if (existing?.isLocked) {
          throw new Error(
            `Plan tanggal ${dateStr} sudah dikunci (Period Lock). Buka kunci dulu di Dashboard.`
          );
        }

        const upserted = await tx.productionPlan.upsert({
          where: {
            date_routeId_shift: {
              date: dt,
              routeId: d.routeId,
              shift: d.shift,
            },
          },
          update: {
            plannedUnits: d.plannedUnits,
            plannedRit: d.plannedRit,
            plannedTon: d.plannedTon,
            mohhPerUnit: d.mohhPerUnit,
            targetPa: d.targetPa,
            targetUa: d.targetUa,
            targetPty: d.targetPty,
          },
          create: {
            date: dt,
            routeId: d.routeId,
            shift: d.shift,
            plannedUnits: d.plannedUnits,
            plannedRit: d.plannedRit,
            plannedTon: d.plannedTon,
            mohhPerUnit: d.mohhPerUnit,
            targetPa: d.targetPa,
            targetUa: d.targetUa,
            targetPty: d.targetPty,
          },
        });

        await tx.auditLog.create({
          data: {
            userId: session.user.id,
            action: existing ? AuditAction.UPDATE : AuditAction.CREATE,
            tableName: "ProductionPlan",
            recordId: upserted.id,
            oldData: existing ? toJson(existing) : Prisma.JsonNull,
            newData: toJson(upserted),
          },
        });
        saved++;
      }
      return saved;
    });

    revalidatePath("/operations/unit-hours");
    revalidatePath("/dashboard");
    return { success: true, data: { count } };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Gagal menyimpan plan produksi",
    };
  }
}

export async function deleteProductionPlan(
  id: string
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await requireSession();
    if (!canManageTrips(session.user.role)) {
      return { success: false, error: "Forbidden: ADMIN/OWNER only" };
    }

    const existing = await prisma.productionPlan.findUnique({ where: { id } });
    if (!existing) return { success: false, error: "Plan tidak ditemukan" };
    if (existing.isLocked) {
      return { success: false, error: "Plan sudah dikunci" };
    }

    await prisma.$transaction(async (tx) => {
      await tx.productionPlan.delete({ where: { id } });
      await tx.auditLog.create({
        data: {
          userId: session.user.id,
          action: AuditAction.DELETE,
          tableName: "ProductionPlan",
          recordId: id,
          oldData: toJson(existing),
          newData: Prisma.JsonNull,
        },
      });
    });

    revalidatePath("/operations/unit-hours");
    revalidatePath("/dashboard");
    return { success: true, data: { id } };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Gagal hapus plan",
    };
  }
}
