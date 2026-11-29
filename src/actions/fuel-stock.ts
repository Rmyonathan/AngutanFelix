"use server";

import { revalidatePath } from "next/cache";
import { AuditAction, Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/session";
import { canManageTrips, hasPermission } from "@/lib/auth/rbac";
import { tryParseDateOnly } from "@/lib/dates";
import { optionalNumber, type ActionResult } from "@/lib/actions/types";

const optNum = z.preprocess(optionalNumber, z.number().min(0).nullable());

const fuelStockSchema = z.object({
  id: z.string().optional().nullable(),
  date: z.string().min(1, "Tanggal wajib"),
  openingStock: z.coerce.number().min(0, "Stok awal >= 0"),
  deliveryIn: z.coerce.number().min(0).default(0),
  totalizerStart: optNum,
  totalizerEnd: optNum,
  fuelOutDtHauling: z.coerce.number().min(0).default(0),
  fuelOutLv: z.coerce.number().min(0).default(0),
  fuelOutGenset: z.coerce.number().min(0).default(0),
  fuelOutRunningUnit: z.coerce.number().min(0).default(0),
  borrowedMtp: z.coerce.number().min(0).default(0),
  fuelPricePerLiter: z.coerce.number().min(0).default(0),
  notes: z.string().optional().nullable(),
});

export type FuelStockInput = z.input<typeof fuelStockSchema>;

function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

async function assertFuelStockWrite() {
  const session = await requireSession();
  const allowed =
    canManageTrips(session.user.role) ||
    hasPermission(session.user.role, "hpp:write") ||
    hasPermission(session.user.role, "*");
  if (!allowed) {
    throw new Error("Forbidden: ADMIN/FINANCE/OWNER only");
  }
  return session;
}

export async function upsertFuelStockLog(
  raw: FuelStockInput
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await assertFuelStockWrite();
    const parsed = fuelStockSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Data tidak valid",
      };
    }

    const d = parsed.data;
    const date = tryParseDateOnly(d.date);
    if (!date) return { success: false, error: "Tanggal tidak valid" };

    const totalOut =
      d.fuelOutDtHauling +
      d.fuelOutLv +
      d.fuelOutGenset +
      d.fuelOutRunningUnit;
    const closingStock = Number(
      (d.openingStock + d.deliveryIn - totalOut + d.borrowedMtp).toFixed(2)
    );

    const payload = {
      date,
      openingStock: d.openingStock,
      deliveryIn: d.deliveryIn,
      totalizerStart: d.totalizerStart ?? null,
      totalizerEnd: d.totalizerEnd ?? null,
      fuelOutDtHauling: d.fuelOutDtHauling,
      fuelOutLv: d.fuelOutLv,
      fuelOutGenset: d.fuelOutGenset,
      fuelOutRunningUnit: d.fuelOutRunningUnit,
      borrowedMtp: d.borrowedMtp,
      closingStock,
      fuelPricePerLiter: d.fuelPricePerLiter,
      notes: d.notes?.trim() || null,
    };

    const row = await prisma.$transaction(async (tx) => {
      const existing = d.id
        ? await tx.fuelStockLog.findUnique({ where: { id: d.id } })
        : await tx.fuelStockLog.findUnique({ where: { date } });

      const saved = existing
        ? await tx.fuelStockLog.update({
            where: { id: existing.id },
            data: payload,
          })
        : await tx.fuelStockLog.create({ data: payload });

      await tx.auditLog.create({
        data: {
          userId: session.user.id,
          action: existing ? AuditAction.UPDATE : AuditAction.CREATE,
          tableName: "FuelStockLog",
          recordId: saved.id,
          oldData: existing ? toJson(existing) : Prisma.JsonNull,
          newData: toJson(saved),
        },
      });
      return saved;
    });

    revalidatePath("/operations/solar");
    revalidatePath("/dashboard");
    return { success: true, data: { id: row.id } };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Gagal menyimpan stok FT",
    };
  }
}

export async function deleteFuelStockLog(
  id: string
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await assertFuelStockWrite();
    const existing = await prisma.fuelStockLog.findUnique({ where: { id } });
    if (!existing) return { success: false, error: "Data tidak ditemukan" };

    await prisma.$transaction(async (tx) => {
      await tx.fuelStockLog.delete({ where: { id } });
      await tx.auditLog.create({
        data: {
          userId: session.user.id,
          action: AuditAction.DELETE,
          tableName: "FuelStockLog",
          recordId: id,
          oldData: toJson(existing),
          newData: Prisma.JsonNull,
        },
      });
    });

    revalidatePath("/operations/solar");
    revalidatePath("/dashboard");
    return { success: true, data: { id } };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Gagal hapus stok FT",
    };
  }
}
