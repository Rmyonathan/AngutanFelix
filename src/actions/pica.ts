"use server";

import { revalidatePath } from "next/cache";
import { AuditAction, PicaStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/session";
import { canManageTrips, hasPermission } from "@/lib/auth/rbac";
import { tryParseDateOnly } from "@/lib/dates";
import { emptyToNull, type ActionResult } from "@/lib/actions/types";

const picaSchema = z.object({
  picaNo: z.string().trim().min(1, "No. PICA wajib"),
  date: z.string().min(1, "Tanggal wajib"),
  problem: z.string().trim().min(1, "Problem wajib"),
  identification: z.string().trim().min(1, "Identifikasi wajib"),
  correctiveAction: z.string().trim().min(1, "Corrective action wajib"),
  issuedBy: z.string().trim().min(1, "Issued By wajib"),
  pic: z.string().trim().min(1, "PIC wajib"),
  dueDate: z.string().optional().nullable(),
  status: z.nativeEnum(PicaStatus).default(PicaStatus.OPEN),
});

export type PicaInput = z.input<typeof picaSchema>;

function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

async function assertPicaWrite() {
  const session = await requireSession();
  const allowed =
    canManageTrips(session.user.role) ||
    hasPermission(session.user.role, "breakdown:write") ||
    hasPermission(session.user.role, "*");
  if (!allowed) {
    throw new Error("Forbidden: ADMIN/OWNER only");
  }
  return session;
}

function mapPicaData(data: z.infer<typeof picaSchema>) {
  const date = tryParseDateOnly(data.date);
  if (!date) throw new Error("Tanggal tidak valid");
  const dueStr = emptyToNull(data.dueDate ?? null);
  const dueDate = dueStr ? tryParseDateOnly(dueStr) : null;
  if (dueStr && !dueDate) throw new Error("Due date tidak valid");

  return {
    picaNo: data.picaNo,
    date,
    problem: data.problem,
    identification: data.identification,
    correctiveAction: data.correctiveAction,
    issuedBy: data.issuedBy,
    pic: data.pic,
    dueDate,
    status: data.status,
  };
}

export async function createPicaItem(
  raw: PicaInput
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await assertPicaWrite();
    const parsed = picaSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Data PICA tidak valid",
      };
    }

    const row = await prisma.$transaction(async (tx) => {
      const created = await tx.picaItem.create({
        data: mapPicaData(parsed.data),
      });
      await tx.auditLog.create({
        data: {
          userId: session.user.id,
          action: AuditAction.CREATE,
          tableName: "PicaItem",
          recordId: created.id,
          oldData: Prisma.JsonNull,
          newData: toJson(created),
        },
      });
      return created;
    });

    revalidatePath("/operations/pica");
    return { success: true, data: { id: row.id } };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Gagal menyimpan PICA",
    };
  }
}

export async function updatePicaItem(
  id: string,
  raw: PicaInput
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await assertPicaWrite();
    const parsed = picaSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Data PICA tidak valid",
      };
    }

    const existing = await prisma.picaItem.findUnique({ where: { id } });
    if (!existing) return { success: false, error: "PICA tidak ditemukan" };

    const row = await prisma.$transaction(async (tx) => {
      const updated = await tx.picaItem.update({
        where: { id },
        data: mapPicaData(parsed.data),
      });
      await tx.auditLog.create({
        data: {
          userId: session.user.id,
          action: AuditAction.UPDATE,
          tableName: "PicaItem",
          recordId: id,
          oldData: toJson(existing),
          newData: toJson(updated),
        },
      });
      return updated;
    });

    revalidatePath("/operations/pica");
    return { success: true, data: { id: row.id } };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Gagal update PICA",
    };
  }
}

export async function updatePicaStatus(
  id: string,
  status: PicaStatus
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await assertPicaWrite();
    const existing = await prisma.picaItem.findUnique({ where: { id } });
    if (!existing) return { success: false, error: "PICA tidak ditemukan" };

    await prisma.$transaction(async (tx) => {
      const updated = await tx.picaItem.update({
        where: { id },
        data: { status },
      });
      await tx.auditLog.create({
        data: {
          userId: session.user.id,
          action: AuditAction.UPDATE,
          tableName: "PicaItem",
          recordId: id,
          oldData: toJson(existing),
          newData: toJson(updated),
        },
      });
    });

    revalidatePath("/operations/pica");
    return { success: true, data: { id } };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Gagal ubah status PICA",
    };
  }
}

export async function deletePicaItem(
  id: string
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await assertPicaWrite();
    const existing = await prisma.picaItem.findUnique({ where: { id } });
    if (!existing) return { success: false, error: "PICA tidak ditemukan" };

    await prisma.$transaction(async (tx) => {
      await tx.picaItem.delete({ where: { id } });
      await tx.auditLog.create({
        data: {
          userId: session.user.id,
          action: AuditAction.DELETE,
          tableName: "PicaItem",
          recordId: id,
          oldData: toJson(existing),
          newData: Prisma.JsonNull,
        },
      });
    });

    revalidatePath("/operations/pica");
    return { success: true, data: { id } };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Gagal hapus PICA",
    };
  }
}
