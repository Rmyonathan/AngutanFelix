"use server";

import { revalidatePath } from "next/cache";
import { AuditAction, Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";
import { emptyToNull, type ActionResult } from "@/lib/actions/types";

const routeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, "Kode rute wajib")
    .max(20, "Kode maksimal 20 karakter")
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().min(1, "Nama rute wajib"),
  distanceKm: z.coerce.number().positive("Jarak harus > 0"),
  targetRitPerUnitDay: z.coerce.number().int().min(1, "Target rit minimal 1"),
  targetPayloadTon: z.coerce.number().positive("Target muatan harus > 0").default(50),
  useEgiAverageWeight: z.coerce.boolean().default(false),
  ratePerTon: z.coerce.number().min(0, "Tarif/ton >= 0").default(0),
  effectiveFrom: z.string().optional().nullable(),
  effectiveTo: z.string().optional().nullable(),
  isActive: z.coerce.boolean().default(true),
});

export type RouteInput = z.input<typeof routeSchema>;

function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

async function assertMasterWrite() {
  const session = await requireSession();
  if (
    !hasPermission(session.user.role, "masters:write") &&
    !hasPermission(session.user.role, "*")
  ) {
    throw new Error("Forbidden: ADMIN/OWNER only");
  }
  return session;
}

function mapRouteData(data: z.infer<typeof routeSchema>) {
  const from = emptyToNull(data.effectiveFrom ?? null);
  const to = emptyToNull(data.effectiveTo ?? null);
  return {
    code: data.code,
    name: data.name,
    distanceKm: data.distanceKm,
    targetRitPerUnitDay: data.targetRitPerUnitDay,
    targetPayloadTon: data.targetPayloadTon,
    useEgiAverageWeight: data.useEgiAverageWeight,
    ratePerTon: data.ratePerTon,
    effectiveFrom: from ? new Date(from) : null,
    effectiveTo: to ? new Date(to) : null,
    isActive: data.isActive,
  };
}

export async function createRoute(
  raw: RouteInput
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await assertMasterWrite();
    const parsed = routeSchema.safeParse(raw);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid" };
    }

    const row = await prisma.$transaction(async (tx) => {
      const created = await tx.haulingRoute.create({
        data: mapRouteData(parsed.data),
      });
      await tx.auditLog.create({
        data: {
          userId: session.user.id,
          action: AuditAction.CREATE,
          tableName: "HaulingRoute",
          recordId: created.id,
          oldData: Prisma.JsonNull,
          newData: toJson(created),
        },
      });
      return created;
    });

    revalidatePath("/masters/routes");
    revalidatePath("/dashboard");
    return { success: true, data: { id: row.id } };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Gagal menyimpan rute",
    };
  }
}

export async function updateRoute(
  id: string,
  raw: RouteInput
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await assertMasterWrite();
    const parsed = routeSchema.safeParse(raw);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid" };
    }

    const existing = await prisma.haulingRoute.findUnique({ where: { id } });
    if (!existing) return { success: false, error: "Rute tidak ditemukan" };

    const row = await prisma.$transaction(async (tx) => {
      const updated = await tx.haulingRoute.update({
        where: { id },
        data: mapRouteData(parsed.data),
      });
      await tx.auditLog.create({
        data: {
          userId: session.user.id,
          action: AuditAction.UPDATE,
          tableName: "HaulingRoute",
          recordId: id,
          oldData: toJson(existing),
          newData: toJson(updated),
        },
      });
      return updated;
    });

    revalidatePath("/masters/routes");
    revalidatePath("/dashboard");
    return { success: true, data: { id: row.id } };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Gagal update rute",
    };
  }
}

export async function deleteRoute(id: string): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await assertMasterWrite();
    const existing = await prisma.haulingRoute.findUnique({
      where: { id },
      include: { _count: { select: { deliveryOrders: true } } },
    });
    if (!existing) return { success: false, error: "Rute tidak ditemukan" };
    const { _count, ...row } = existing;
    if (_count.deliveryOrders > 0) {
      return {
        success: false,
        error: "Rute sudah dipakai di DO — nonaktifkan saja, jangan dihapus",
      };
    }

    await prisma.$transaction(async (tx) => {
      await tx.haulingRoute.delete({ where: { id } });
      await tx.auditLog.create({
        data: {
          userId: session.user.id,
          action: AuditAction.DELETE,
          tableName: "HaulingRoute",
          recordId: id,
          oldData: toJson(row),
          newData: Prisma.JsonNull,
        },
      });
    });

    revalidatePath("/masters/routes");
    revalidatePath("/dashboard");
    return { success: true, data: { id } };
  } catch (err) {
    const message =
      err instanceof Error && err.message.includes("Foreign key")
        ? "Rute masih dipakai di data DO — nonaktifkan saja"
        : err instanceof Error
          ? err.message
          : "Gagal hapus rute";
    return { success: false, error: message };
  }
}
