"use server";

import { revalidatePath } from "next/cache";
import {
  AuditAction,
  DeliveryOrderStatus,
  HaulingShift,
  Prisma,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/session";
import { canManageTrips } from "@/lib/auth/rbac";
import { parseWibDateTime, tryParseDateOnly } from "@/lib/dates";
import { nextInternalTripId } from "@/lib/operations/trip-id";
import { masterDriverPayDefaults } from "@/lib/operations/driver-pay";
import {
  normalizeImportDate,
  parseImportNumber,
  type ParsedImportRow,
} from "@/lib/operations/import-parser";
import type { ActionResult } from "@/lib/actions/types";

export type ValidatedImportRow = ParsedImportRow & {
  unitId: string | null;
  driverId: string | null;
  routeId: string | null;
  normalizedShift: HaulingShift | null;
  grossNum: number | null;
  tareNum: number | null;
  netNum: number | null;
  distanceKm: number;
  ratePerTon: number;
  isEgiEstimated: boolean;
  egiEstimateSource: string | null;
  status: "valid" | "flagged";
  issues: string[];
  skip: boolean;
};

export type ImportValidationSummary = {
  total: number;
  valid: number;
  flagged: number;
  rows: ValidatedImportRow[];
};

const MIN_NORMAL_TARE_TON = 10;
const MAX_NORMAL_TARE_TON = 45;

function parseShift(raw: string): HaulingShift | null {
  const s = raw.trim().toUpperCase();
  if (s === "DAY" || s === "SIANG" || s === "D" || s === "1") return HaulingShift.DAY;
  if (s === "NIGHT" || s === "MALAM" || s === "N" || s === "2") return HaulingShift.NIGHT;
  return null;
}

function parseRowTimestamp(dateStr: string, rawTime: string): Date | null {
  const t = rawTime.trim();
  if (!t) return null;
  try {
    if (/^\d{4}-\d{2}-\d{2}/.test(t)) {
      return parseWibDateTime(t.replace(" ", "T"));
    }
    const hm = t.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (hm && dateStr) {
      const hh = hm[1].padStart(2, "0");
      const mm = hm[2];
      const ss = hm[3] ?? "00";
      return parseWibDateTime(`${dateStr}T${hh}:${mm}:${ss}`);
    }
    return null;
  } catch {
    return null;
  }
}

function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export async function validateImportRows(
  rawRows: ParsedImportRow[]
): Promise<ActionResult<ImportValidationSummary>> {
  try {
    const session = await requireSession();
    if (!canManageTrips(session.user.role)) {
      return { success: false, error: "Forbidden: ADMIN/OWNER only" };
    }

    const doNumbers = Array.from(
      new Set(rawRows.map((r) => r.doNumber.trim()).filter(Boolean))
    );

    const [units, drivers, routes, existingDos, ptrHistory, breakdowns] =
      await Promise.all([
        prisma.masterUnit.findMany({
          select: {
            id: true,
            unitNumber: true,
            egiCode: true,
            defaultAverageTon: true,
            defaultDriverId: true,
          },
        }),
        prisma.masterDriver.findMany({
          select: { id: true, name: true, driverId: true },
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
        }),
        doNumbers.length
          ? prisma.deliveryOrder.findMany({
              where: { ticketNumber: { in: doNumbers } },
              select: { ticketNumber: true, internalTripId: true },
            })
          : Promise.resolve([]),
        // Last PTR weighbridge records to compute rolling 10-record average per EGI
        prisma.deliveryOrder.findMany({
          where: {
            isEgiEstimated: false,
            route: { code: "PTR" },
            OR: [{ netWeight: { not: null } }, { netto: { not: null } }],
          },
          orderBy: [{ date: "desc" }, { createdAt: "desc" }],
          take: 200,
          select: {
            netWeight: true,
            netto: true,
            unit: { select: { egiCode: true } },
          },
        }),
        prisma.breakdownHistory.findMany({
          select: {
            unitId: true,
            issueDescription: true,
            startTime: true,
            endTime: true,
          },
        }),
      ]);

    const unitMap = new Map(
      units.map((u) => [u.unitNumber.trim().toLowerCase(), u])
    );
    const driverByName = new Map(
      drivers.map((d) => [d.name.trim().toLowerCase(), d])
    );
    const driverByCode = new Map(
      drivers.map((d) => [d.driverId.trim().toLowerCase(), d])
    );
    const driverById = new Map(drivers.map((d) => [d.id, d]));
    const routeMap = new Map(
      routes.map((r) => [r.code.trim().toLowerCase(), r])
    );
    const dbDoMap = new Map(
      existingDos
        .filter((d) => d.ticketNumber)
        .map((d) => [d.ticketNumber!.trim().toLowerCase(), d.internalTripId])
    );

    // Rolling average of last 10 PTR weighbridge records per EGI
    const egiBuckets = new Map<string, number[]>();
    for (const rec of ptrHistory) {
      const egi = rec.unit.egiCode?.trim().toLowerCase();
      const ton = rec.netWeight ?? rec.netto;
      if (!egi || ton == null || ton <= 0) continue;
      const list = egiBuckets.get(egi) ?? [];
      if (list.length < 10) {
        list.push(ton);
        egiBuckets.set(egi, list);
      }
    }
    const egiRollingAvg = new Map<string, number>();
    egiBuckets.forEach((vals, egi) => {
      if (vals.length > 0) {
        const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
        egiRollingAvg.set(egi, Number(avg.toFixed(2)));
      }
    });

    // Breakdown lookup per unit
    const breakdownByUnit = new Map<string, typeof breakdowns>();
    for (const bd of breakdowns) {
      const list = breakdownByUnit.get(bd.unitId) ?? [];
      list.push(bd);
      breakdownByUnit.set(bd.unitId, list);
    }

    // Track DO numbers within this batch for duplicate detection
    const batchDoCount = new Map<string, number>();
    for (const r of rawRows) {
      const key = r.doNumber.trim().toLowerCase();
      if (key) batchDoCount.set(key, (batchDoCount.get(key) ?? 0) + 1);
    }

    const validated: ValidatedImportRow[] = rawRows.map((raw) => {
      const issues: string[] = [];
      const dateStr = normalizeImportDate(raw.date);
      const parsedDate = tryParseDateOnly(dateStr);
      if (!parsedDate) issues.push("Tanggal tidak valid");

      const shift = parseShift(raw.shift);
      if (!shift) issues.push("Shift harus DAY atau NIGHT");

      const unit = unitMap.get(raw.unitNumber.trim().toLowerCase()) ?? null;
      if (!unit) issues.push(`Unit "${raw.unitNumber || "—"}" tidak ditemukan`);

      const driverKey = raw.driverName.trim().toLowerCase();
      let driver =
        driverByName.get(driverKey) ?? driverByCode.get(driverKey) ?? null;
      if (!driver && !driverKey && unit?.defaultDriverId) {
        driver = driverById.get(unit.defaultDriverId) ?? null;
      }
      if (!driver) {
        issues.push(`Driver "${raw.driverName || "—"}" tidak ditemukan`);
      }

      const route = routeMap.get(raw.routeCode.trim().toLowerCase()) ?? null;
      if (!route) issues.push(`Rute "${raw.routeCode || "—"}" tidak ditemukan`);

      const doKey = raw.doNumber.trim().toLowerCase();
      if (!doKey) {
        issues.push("Nomor DO wajib diisi");
      } else {
        const dbMatch = dbDoMap.get(doKey);
        if (dbMatch) {
          issues.push(`Duplikat DO di database (${dbMatch})`);
        } else if ((batchDoCount.get(doKey) ?? 0) > 1) {
          issues.push("Duplikat DO di file/tabel ini");
        }
      }

      const grossNum = parseImportNumber(raw.grossWeight);
      const tareNum = parseImportNumber(raw.tareWeight);
      let netNum = parseImportNumber(raw.netWeight);
      let isEgiEstimated = false;
      let egiEstimateSource: string | null = null;

      if (route?.useEgiAverageWeight) {
        if (netNum == null || netNum <= 0) {
          const unitAvg = unit?.defaultAverageTon ?? null;
          const egiKey = unit?.egiCode?.trim().toLowerCase() ?? "";
          const ptrAvg = egiKey ? egiRollingAvg.get(egiKey) ?? null : null;

          if (unitAvg != null && unitAvg > 0) {
            netNum = unitAvg;
            isEgiEstimated = true;
            egiEstimateSource = `Default EGI unit (${unitAvg} t)`;
          } else if (ptrAvg != null && ptrAvg > 0) {
            netNum = ptrAvg;
            isEgiEstimated = true;
            egiEstimateSource = `Rata-rata 10 PTR EGI ${unit?.egiCode} (${ptrAvg} t)`;
          } else {
            issues.push(
              "Rute EGI: unit belum punya defaultAverageTon & belum ada histori PTR"
            );
          }
        }
        // If tare is explicitly provided on an EGI route, still check it's sane
        if (tareNum != null && (tareNum < MIN_NORMAL_TARE_TON || tareNum > MAX_NORMAL_TARE_TON)) {
          issues.push(`Tara abnormal (${tareNum} t)`);
        }
      } else {
        // Non-EGI route (e.g. PTR, RTP): require valid tare and netto
        if (tareNum == null || tareNum <= 0) {
          issues.push("Tara kosong / <= 0");
        } else if (tareNum < MIN_NORMAL_TARE_TON || tareNum > MAX_NORMAL_TARE_TON) {
          issues.push(
            `Tara abnormal (${tareNum} t, normal ${MIN_NORMAL_TARE_TON}–${MAX_NORMAL_TARE_TON} t)`
          );
        } else if (grossNum != null && tareNum >= grossNum) {
          issues.push("Tara >= Bruto");
        }

        if ((netNum == null || netNum <= 0) && grossNum != null && tareNum != null) {
          const calc = Number((grossNum - tareNum).toFixed(3));
          if (calc > 0) netNum = calc;
        }
        if (netNum == null || netNum <= 0) {
          issues.push("Netto harus > 0");
        }
      }

      // Breakdown overlap check
      if (unit && parsedDate) {
        const unitBds = breakdownByUnit.get(unit.id) ?? [];
        const tIn = parseRowTimestamp(dateStr, raw.timeIn);
        const tOut = parseRowTimestamp(dateStr, raw.timeOut);
        const windowStart =
          tIn ?? tOut ?? parseWibDateTime(`${dateStr}T00:00:00`);
        const windowEnd =
          tOut ?? tIn ?? parseWibDateTime(`${dateStr}T23:59:59`);

        const overlap = unitBds.find((bd) => {
          const bdEnd = bd.endTime ?? new Date("2099-12-31T23:59:59Z");
          return bd.startTime <= windowEnd && bdEnd >= windowStart;
        });
        if (overlap) {
          issues.push(`Overlap breakdown: ${overlap.issueDescription}`);
        }
      }

      return {
        ...raw,
        date: dateStr,
        netWeight: netNum != null ? String(netNum) : raw.netWeight,
        unitId: unit?.id ?? null,
        driverId: driver?.id ?? null,
        routeId: route?.id ?? null,
        normalizedShift: shift,
        grossNum,
        tareNum,
        netNum,
        distanceKm: route?.distanceKm ?? 0,
        ratePerTon: route?.ratePerTon ?? 0,
        isEgiEstimated,
        egiEstimateSource,
        status: issues.length > 0 ? "flagged" : "valid",
        issues,
        skip: false,
      };
    });

    const valid = validated.filter((r) => r.status === "valid").length;
    return {
      success: true,
      data: {
        total: validated.length,
        valid,
        flagged: validated.length - valid,
        rows: validated,
      },
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Gagal validasi data import",
    };
  }
}

export async function commitImportRows(
  rows: ValidatedImportRow[]
): Promise<ActionResult<{ importedCount: number; skippedCount: number }>> {
  try {
    const session = await requireSession();
    if (!canManageTrips(session.user.role)) {
      return { success: false, error: "Forbidden: ADMIN/OWNER only" };
    }

    const activeRows = rows.filter((r) => !r.skip);
    const skippedCount = rows.length - activeRows.length;

    if (activeRows.length === 0) {
      return { success: false, error: "Tidak ada baris untuk disimpan" };
    }

    // Period Lock guard: block import on dates that already have locked DOs or status logs
    const importDates = Array.from(
      new Set(
        activeRows
          .map((r) => tryParseDateOnly(r.date))
          .filter((d): d is Date => d !== null)
      )
    );
    if (importDates.length > 0) {
      const [lockedDo, lockedLog] = await Promise.all([
        prisma.deliveryOrder.findFirst({
          where: { date: { in: importDates }, isLocked: true },
          select: { date: true },
        }),
        prisma.dailyUnitStatusLog.findFirst({
          where: { date: { in: importDates }, isLocked: true },
          select: { date: true },
        }),
      ]);
      const lockedDate = lockedDo?.date ?? lockedLog?.date;
      if (lockedDate) {
        return {
          success: false,
          error: `Periode tanggal ${lockedDate.toISOString().slice(0, 10)} sudah dikunci (Period Lock). Buka kunci terlebih dahulu.`,
        };
      }
    }

    // Re-validate before committing
    const recheck = await validateImportRows(activeRows);
    if (!recheck.success) return recheck;
    const stillFlagged = recheck.data.rows.filter((r) => r.status === "flagged");
    if (stillFlagged.length > 0) {
      return {
        success: false,
        error: `${stillFlagged.length} baris masih bermasalah (baris ${stillFlagged[0].rowNumber}: ${stillFlagged[0].issues[0]}). Perbaiki atau lewati dulu.`,
      };
    }

    const driverIds = Array.from(
      new Set(recheck.data.rows.map((r) => r.driverId!).filter(Boolean))
    );
    const drivers = await prisma.masterDriver.findMany({
      where: { id: { in: driverIds } },
      select: {
        id: true,
        salarySystem: true,
        driverRatePerTon: true,
        monthlySalary: true,
        dailySalary: true,
      },
    });
    const driverMap = new Map(drivers.map((d) => [d.id, d]));

    const importedCount = await prisma.$transaction(async (tx) => {
      let count = 0;
      for (const row of recheck.data.rows) {
        const date = tryParseDateOnly(row.date);
        if (!date || !row.unitId || !row.driverId || !row.routeId || !row.normalizedShift || !row.netNum) {
          throw new Error(`Baris ${row.rowNumber} tidak lengkap`);
        }
        const driver = driverMap.get(row.driverId);
        const payDefaults = driver ? masterDriverPayDefaults(driver) : null;
        const internalTripId = await nextInternalTripId(tx, date);
        const timeIn = parseRowTimestamp(row.date, row.timeIn);
        const timeOut = parseRowTimestamp(row.date, row.timeOut);

        const created = await tx.deliveryOrder.create({
          data: {
            internalTripId,
            date,
            unitId: row.unitId,
            driverId: row.driverId,
            routeId: row.routeId,
            shift: row.normalizedShift,
            ticketNumber: row.doNumber.trim(),
            grossWeight: row.grossNum,
            tareWeight: row.tareNum,
            netWeight: row.netNum,
            netto: row.netNum,
            timeIn,
            timeOut,
            isEgiEstimated: row.isEgiEstimated,
            isLocked: false,
            kmHauling: row.distanceKm,
            ratePerTon: row.ratePerTon,
            uangJalan: 0,
            driverPayMode: payDefaults?.mode ?? "PER_TON",
            driverPayAmount: payDefaults?.amount ?? null,
            status: DeliveryOrderStatus.VERIFIED,
            createdById: session.user.id,
          },
        });

        await tx.auditLog.create({
          data: {
            userId: session.user.id,
            action: AuditAction.CREATE,
            tableName: "DeliveryOrder",
            recordId: created.id,
            oldData: Prisma.JsonNull,
            newData: toJson(created),
          },
        });
        count++;
      }
      return count;
    });

    revalidatePath("/operations/trips");
    revalidatePath("/operations/import");
    revalidatePath("/dashboard");
    revalidatePath("/reports");
    revalidatePath("/reports/gaji-driver");

    return { success: true, data: { importedCount, skippedCount } };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Gagal menyimpan import DO",
    };
  }
}
