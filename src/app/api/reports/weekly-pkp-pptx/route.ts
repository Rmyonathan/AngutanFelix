import { NextRequest, NextResponse } from "next/server";
import PptxGenJS from "pptxgenjs";
import { DeliveryOrderStatus, PicaStatus } from "@prisma/client";
import { requireSession } from "@/lib/auth/session";
import { canViewDashboard } from "@/lib/auth/rbac";
import { prisma } from "@/lib/prisma";
import { calculateMiningKpi } from "@/lib/calculations/mining-kpi";
import { getExecutiveMiningData } from "@/lib/dashboard/get-executive-mining-data";
import {
  addDays,
  dateOnlyRange,
  monthStart,
  todayDateOnly,
  tryParseDateOnly,
} from "@/lib/dates";

export const dynamic = "force-dynamic";

const fmtNum = (n: number, d = 1) =>
  new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  }).format(n);

export async function GET(req: NextRequest) {
  try {
    const session = await requireSession();
    if (!canViewDashboard(session.user.role)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const today = todayDateOnly();
    const sp = req.nextUrl.searchParams;
    const rawEnd = sp.get("weekEnd");
    const rawStart = sp.get("weekStart");

    const weekEnd =
      rawEnd && tryParseDateOnly(rawEnd) ? rawEnd.slice(0, 10) : today;
    const weekStart =
      rawStart && tryParseDateOnly(rawStart)
        ? rawStart.slice(0, 10)
        : addDays(weekEnd, -6);

    const [
      execData,
      routes,
      weekDos,
      fuelLogs,
      latestFuel,
      units,
      weekBreakdowns,
      picaItems,
    ] = await Promise.all([
      getExecutiveMiningData({ from: weekStart, to: weekEnd, today }),
      prisma.haulingRoute.findMany({
        where: { isActive: true },
        orderBy: { code: "asc" },
      }),
      prisma.deliveryOrder.findMany({
        where: {
          date: dateOnlyRange(weekStart, weekEnd),
          status: {
            in: [
              DeliveryOrderStatus.VERIFIED,
              DeliveryOrderStatus.INVOICED,
              DeliveryOrderStatus.COMPLETED,
            ],
          },
        },
        select: {
          date: true,
          routeId: true,
          netWeight: true,
          netto: true,
          kmHauling: true,
        },
      }),
      prisma.fuelStockLog.findMany({
        where: { date: dateOnlyRange(weekStart, weekEnd) },
        orderBy: { date: "asc" },
      }),
      prisma.fuelStockLog.findFirst({
        orderBy: { date: "desc" },
        select: { closingStock: true },
      }),
      prisma.masterUnit.findMany({
        select: { id: true, unitNumber: true, egiCode: true, status: true },
        orderBy: { unitNumber: "asc" },
      }),
      prisma.breakdownHistory.findMany({
        where: { date: dateOnlyRange(weekStart, weekEnd) },
        select: { unitId: true, downtimeHours: true },
      }),
      prisma.picaItem.findMany({
        where: { status: { in: [PicaStatus.OPEN, PicaStatus.MONITOR] } },
        orderBy: { date: "desc" },
        take: 10,
      }),
    ]);

    const routeKpis = await Promise.all(
      routes.map(async (r) => ({
        route: r,
        kpi: await calculateMiningKpi({
          startDate: weekStart,
          endDate: weekEnd,
          routeId: r.id,
        }),
      }))
    );

    const { kpi, mtdKpi, outlook, componentPareto } = execData;
    const wf = kpi.waterfall;
    const pctPlan = kpi.planTon > 0 ? (kpi.actualTon / kpi.planTon) * 100 : 0;

    // Daily breakdown for Slide 3
    const dailyMap = new Map<string, { rit: number; ton: number }>();
    let cur = weekStart;
    while (cur <= weekEnd) {
      dailyMap.set(cur, { rit: 0, ton: 0 });
      cur = addDays(cur, 1);
      if (dailyMap.size > 14) break;
    }
    for (const d of weekDos) {
      const ds = d.date.toISOString().slice(0, 10);
      const b = dailyMap.get(ds) ?? { rit: 0, ton: 0 };
      b.rit += 1;
      b.ton += d.netWeight ?? d.netto ?? 0;
      dailyMap.set(ds, b);
    }

    // Fuel metrics for Slide 6
    let totalFuelOut = 0;
    let dtFuelOut = 0;
    let totalDeliveryIn = 0;
    for (const f of fuelLogs) {
      totalFuelOut +=
        f.fuelOutDtHauling +
        f.fuelOutLv +
        f.fuelOutGenset +
        f.fuelOutRunningUnit;
      dtFuelOut += f.fuelOutDtHauling;
      totalDeliveryIn += f.deliveryIn;
    }
    const closingStock =
      fuelLogs[fuelLogs.length - 1]?.closingStock ??
      latestFuel?.closingStock ??
      0;
    const totalKm = weekDos.reduce((s, d) => s + (d.kmHauling ?? 0), 0);
    const totalRit = weekDos.length;
    const burnLKm = totalKm > 0 ? dtFuelOut / totalKm : 0;
    const burnLRit = totalRit > 0 ? dtFuelOut / totalRit : 0;

    // Unit BD hours map for Slide 7
    const bdHoursByUnit = new Map<string, number>();
    for (const b of weekBreakdowns) {
      bdHoursByUnit.set(
        b.unitId,
        (bdHoursByUnit.get(b.unitId) ?? 0) + (b.downtimeHours ?? 0)
      );
    }

    // ─── Build Presentation ───────────────────────────────────────────────────
    const pptx = new PptxGenJS();
    pptx.layout = "LAYOUT_WIDE";
    pptx.author = "Angkutan Felix — Site PKP";
    pptx.title = `Weekly Report Hauling KTA PKP (${weekStart} to ${weekEnd})`;

    const DARK = "171717";
    const ACCENT = "0F172A";
    const MUTED = "525252";
    const BORDER = "D4D4D4";
    const LIGHT_BG = "F5F5F5";

    const addHeader = (slide: PptxGenJS.Slide, title: string, subtitle: string) => {
      slide.addText(title, {
        x: 0.5,
        y: 0.35,
        w: 12.3,
        h: 0.45,
        fontSize: 20,
        bold: true,
        color: DARK,
      });
      slide.addText(subtitle, {
        x: 0.5,
        y: 0.78,
        w: 12.3,
        h: 0.3,
        fontSize: 11,
        color: MUTED,
      });
      slide.addShape(pptx.ShapeType.line, {
        x: 0.5,
        y: 1.12,
        w: 12.3,
        h: 0,
        line: { color: BORDER, width: 1 },
      });
    };

    // Slide 1: Cover
    const s1 = pptx.addSlide();
    s1.background = { color: ACCENT };
    s1.addText("COAL HAULING PROJECT KTA SITE PKP", {
      x: 0.8,
      y: 1.6,
      w: 11.7,
      h: 0.8,
      fontSize: 28,
      bold: true,
      color: "FFFFFF",
    });
    s1.addText(`Weekly Operations & Plant Report\nPeriode: ${weekStart} s/d ${weekEnd}`, {
      x: 0.8,
      y: 2.5,
      w: 11.7,
      h: 0.9,
      fontSize: 16,
      color: "CBD5E1",
    });
    const coverCards = [
      { label: "Actual Weekly Ton", val: `${fmtNum(kpi.actualTon, 1)} t` },
      { label: "% Achievement vs Plan", val: `${fmtNum(pctPlan, 1)}%` },
      { label: "MTD Actual Ton", val: `${fmtNum(mtdKpi.actualTon, 1)} t` },
    ];
    coverCards.forEach((c, idx) => {
      const x = 0.8 + idx * 4.0;
      s1.addShape(pptx.ShapeType.rect, {
        x,
        y: 4.1,
        w: 3.6,
        h: 1.5,
        fill: { color: "1E293B" },
        line: { color: "334155", width: 1 },
      });
      s1.addText(c.label, {
        x: x + 0.25,
        y: 4.3,
        w: 3.1,
        h: 0.35,
        fontSize: 11,
        color: "94A3B8",
      });
      s1.addText(c.val, {
        x: x + 0.25,
        y: 4.75,
        w: 3.1,
        h: 0.6,
        fontSize: 24,
        bold: true,
        color: "FFFFFF",
      });
    });

    // Slide 2: Ringkasan Capaian & Target per Rute
    const s2 = pptx.addSlide();
    addHeader(
      s2,
      "Ringkasan Capaian & Target per Rute",
      `Periode Mingguan: ${weekStart} – ${weekEnd} | MTD: ${monthStart(weekEnd)} – ${weekEnd}`
    );
    s2.addText(
      `Weekly: ${fmtNum(kpi.actualTon, 1)} t / ${fmtNum(kpi.planTon, 1)} t (${fmtNum(pctPlan, 1)}%)   |   MTD: ${fmtNum(mtdKpi.actualTon, 1)} t / ${fmtNum(mtdKpi.planTon, 1)} t`,
      { x: 0.5, y: 1.25, w: 12.3, h: 0.4, fontSize: 12, bold: true, color: DARK }
    );
    const s2Rows: PptxGenJS.TableRow[] = [
      [
        { text: "Rute", options: { bold: true, fill: { color: LIGHT_BG } } },
        { text: "Jarak (km)", options: { bold: true, fill: { color: LIGHT_BG }, align: "right" } },
        { text: "Plan Ton", options: { bold: true, fill: { color: LIGHT_BG }, align: "right" } },
        { text: "Actual Ton", options: { bold: true, fill: { color: LIGHT_BG }, align: "right" } },
        { text: "Actual Rit", options: { bold: true, fill: { color: LIGHT_BG }, align: "right" } },
        { text: "% Achv", options: { bold: true, fill: { color: LIGHT_BG }, align: "right" } },
      ],
      ...routeKpis.map(({ route, kpi: rk }) => [
        { text: `${route.code} — ${route.name}` },
        { text: fmtNum(route.distanceKm, 1), options: { align: "right" as const } },
        { text: fmtNum(rk.planTon, 1), options: { align: "right" as const } },
        { text: fmtNum(rk.actualTon, 1), options: { align: "right" as const } },
        { text: String(rk.actualRit), options: { align: "right" as const } },
        {
          text: rk.planTon > 0 ? `${fmtNum((rk.actualTon / rk.planTon) * 100, 1)}%` : "—",
          options: { align: "right" as const },
        },
      ]),
    ];
    s2.addTable(s2Rows, {
      x: 0.5,
      y: 1.85,
      w: 12.3,
      fontSize: 11,
      border: { pt: 0.5, color: BORDER },
    });

    // Slide 3: Weekly & MTD Achievement Tables
    const s3 = pptx.addSlide();
    addHeader(s3, "Weekly & MTD Achievement", "Rincian produksi harian minggu ini & akumulasi MTD");
    const s3Rows: PptxGenJS.TableRow[] = [
      [
        { text: "Tanggal", options: { bold: true, fill: { color: LIGHT_BG } } },
        { text: "Ritase", options: { bold: true, fill: { color: LIGHT_BG }, align: "right" } },
        { text: "Tonase (t)", options: { bold: true, fill: { color: LIGHT_BG }, align: "right" } },
      ],
      ...Array.from(dailyMap.entries()).map(([dt, val]) => [
        { text: dt },
        { text: String(val.rit), options: { align: "right" as const } },
        { text: fmtNum(val.ton, 1), options: { align: "right" as const } },
      ]),
      [
        { text: "TOTAL WEEKLY", options: { bold: true, fill: { color: LIGHT_BG } } },
        { text: String(kpi.actualRit), options: { bold: true, fill: { color: LIGHT_BG }, align: "right" } },
        { text: fmtNum(kpi.actualTon, 1), options: { bold: true, fill: { color: LIGHT_BG }, align: "right" } },
      ],
      [
        { text: "TOTAL MTD", options: { bold: true, fill: { color: LIGHT_BG } } },
        { text: String(mtdKpi.actualRit), options: { bold: true, fill: { color: LIGHT_BG }, align: "right" } },
        { text: fmtNum(mtdKpi.actualTon, 1), options: { bold: true, fill: { color: LIGHT_BG }, align: "right" } },
      ],
    ];
    s3.addTable(s3Rows, {
      x: 0.5,
      y: 1.35,
      w: 12.3,
      fontSize: 10,
      border: { pt: 0.5, color: BORDER },
    });

    // Slide 4: Waterfall Lost & Gain
    const s4 = pptx.addSlide();
    addHeader(s4, "Waterfall Lost & Gain & KPI", "Plan Ton → PA → UA (Owner vs Internal) → PTY → Actual Ton");
    const s4WfRows: PptxGenJS.TableRow[] = [
      [
        { text: "Komponen Waterfall", options: { bold: true, fill: { color: LIGHT_BG } } },
        { text: "Tonase (t)", options: { bold: true, fill: { color: LIGHT_BG }, align: "right" } },
      ],
      [{ text: "Plan Ton" }, { text: fmtNum(wf.planTon, 1), options: { align: "right" } }],
      [{ text: "Variance PA" }, { text: fmtNum(wf.varPa, 1), options: { align: "right" } }],
      [{ text: "Variance UA — Owner (PKP)" }, { text: fmtNum(wf.varUaOwner, 1), options: { align: "right" } }],
      [{ text: "Variance UA — Internal" }, { text: fmtNum(wf.varUaInternal, 1), options: { align: "right" } }],
      [{ text: "Variance Productivity (PTY)" }, { text: fmtNum(wf.varPty, 1), options: { align: "right" } }],
      [
        { text: "Actual Ton", options: { bold: true, fill: { color: LIGHT_BG } } },
        { text: fmtNum(wf.actualTon, 1), options: { bold: true, fill: { color: LIGHT_BG }, align: "right" } },
      ],
    ];
    s4.addTable(s4WfRows, { x: 0.5, y: 1.35, w: 6.2, fontSize: 11, border: { pt: 0.5, color: BORDER } });

    const s4KpiRows: PptxGenJS.TableRow[] = [
      [
        { text: "KPI", options: { bold: true, fill: { color: LIGHT_BG } } },
        { text: "Target", options: { bold: true, fill: { color: LIGHT_BG }, align: "right" } },
        { text: "Actual", options: { bold: true, fill: { color: LIGHT_BG }, align: "right" } },
      ],
      [
        { text: "PA (%)" },
        { text: `${fmtNum(kpi.targetPa * 100, 1)}%`, options: { align: "right" } },
        { text: `${fmtNum(kpi.actualPa * 100, 1)}%`, options: { align: "right" } },
      ],
      [
        { text: "UA (%)" },
        { text: `${fmtNum(kpi.targetUa * 100, 1)}%`, options: { align: "right" } },
        { text: `${fmtNum(kpi.actualUa * 100, 1)}%`, options: { align: "right" } },
      ],
      [
        { text: "PTY (t/EWH)" },
        { text: fmtNum(kpi.targetPty, 1), options: { align: "right" } },
        { text: fmtNum(kpi.actualPty, 1), options: { align: "right" } },
      ],
    ];
    s4.addTable(s4KpiRows, { x: 7.0, y: 1.35, w: 5.8, fontSize: 11, border: { pt: 0.5, color: BORDER } });

    // Slide 5: Monthly Outlook
    const s5 = pptx.addSlide();
    addHeader(s5, "Monthly Outlook Projection", `Sisa hari bulan ini: ${outlook.remainingDays} hari | Target Bulan: ${fmtNum(outlook.monthPlanTotal, 1)} t`);
    const s5Rows: PptxGenJS.TableRow[] = [
      [
        { text: "Skenario", options: { bold: true, fill: { color: LIGHT_BG } } },
        { text: "Asumsi", options: { bold: true, fill: { color: LIGHT_BG } } },
        { text: "Proyeksi Akhir Bulan (t)", options: { bold: true, fill: { color: LIGHT_BG }, align: "right" } },
        { text: "% vs Plan", options: { bold: true, fill: { color: LIGHT_BG }, align: "right" } },
      ],
      [
        { text: "Outlook A" },
        { text: "Stop berlanjut (0 t/hari)" },
        { text: fmtNum(outlook.outlookA, 1), options: { align: "right" } },
        { text: outlook.monthPlanTotal > 0 ? `${fmtNum((outlook.outlookA / outlook.monthPlanTotal) * 100, 1)}%` : "—", options: { align: "right" } },
      ],
      [
        { text: "Outlook B" },
        { text: `Restart @ rata-rata MTD (${fmtNum(outlook.mtdAvgDailyTon, 1)} t/hari)` },
        { text: fmtNum(outlook.outlookB, 1), options: { align: "right" } },
        { text: outlook.monthPlanTotal > 0 ? `${fmtNum((outlook.outlookB / outlook.monthPlanTotal) * 100, 1)}%` : "—", options: { align: "right" } },
      ],
      [
        { text: "Outlook C" },
        { text: `Restart @ Full Plan (${fmtNum(outlook.fullDailyPlanTon, 1)} t/hari)` },
        { text: fmtNum(outlook.outlookC, 1), options: { align: "right" } },
        { text: outlook.monthPlanTotal > 0 ? `${fmtNum((outlook.outlookC / outlook.monthPlanTotal) * 100, 1)}%` : "—", options: { align: "right" } },
      ],
    ];
    s5.addTable(s5Rows, { x: 0.5, y: 1.45, w: 12.3, fontSize: 11, border: { pt: 0.5, color: BORDER } });

    // Slide 6: Fuel Consumption & Burn Ratio
    const s6 = pptx.addSlide();
    addHeader(s6, "Fuel Consumption & Burn Ratio (FT)", `Periode ${weekStart} – ${weekEnd}`);
    const s6Rows: PptxGenJS.TableRow[] = [
      [
        { text: "Metrik Fuel Truck", options: { bold: true, fill: { color: LIGHT_BG } } },
        { text: "Nilai", options: { bold: true, fill: { color: LIGHT_BG }, align: "right" } },
      ],
      [{ text: "Total Fuel Keluar (DT + LV + Genset + Running)" }, { text: `${fmtNum(totalFuelOut, 0)} L`, options: { align: "right" } }],
      [{ text: "Fuel DT Hauling" }, { text: `${fmtNum(dtFuelOut, 0)} L`, options: { align: "right" } }],
      [{ text: "Delivery Masuk" }, { text: `${fmtNum(totalDeliveryIn, 0)} L`, options: { align: "right" } }],
      [{ text: "Closing Stok FT Terakhir" }, { text: `${fmtNum(closingStock, 0)} L`, options: { align: "right" } }],
      [{ text: "Burn Ratio DT (L / km)" }, { text: `${fmtNum(burnLKm, 2)} L/km`, options: { align: "right" } }],
      [{ text: "Burn Ratio DT (L / rit)" }, { text: `${fmtNum(burnLRit, 1)} L/rit`, options: { align: "right" } }],
    ];
    s6.addTable(s6Rows, { x: 0.5, y: 1.45, w: 12.3, fontSize: 11, border: { pt: 0.5, color: BORDER } });

    // Slide 7: Plant Pareto & Unit Status
    const s7 = pptx.addSlide();
    addHeader(s7, "Plant Pareto & Unit Status", `RFU: ${execData.readiness.rfuCount} | Active BD: ${execData.readiness.activeBreakdown}`);
    const s7Pareto: PptxGenJS.TableRow[] = [
      [
        { text: "Komponen", options: { bold: true, fill: { color: LIGHT_BG } } },
        { text: "Event", options: { bold: true, fill: { color: LIGHT_BG }, align: "right" } },
        { text: "Jam BD", options: { bold: true, fill: { color: LIGHT_BG }, align: "right" } },
      ],
      ...(componentPareto.length > 0
        ? componentPareto.slice(0, 8).map((c) => [
            { text: c.component },
            { text: String(c.count), options: { align: "right" as const } },
            { text: fmtNum(c.hours, 1), options: { align: "right" as const } },
          ])
        : [[{ text: "Tidak ada breakdown" }, { text: "0", options: { align: "right" as const } }, { text: "0.0", options: { align: "right" as const } }]]),
    ];
    s7.addTable(s7Pareto, { x: 0.5, y: 1.35, w: 5.8, fontSize: 10, border: { pt: 0.5, color: BORDER } });

    const s7Units: PptxGenJS.TableRow[] = [
      [
        { text: "Unit", options: { bold: true, fill: { color: LIGHT_BG } } },
        { text: "EGI", options: { bold: true, fill: { color: LIGHT_BG } } },
        { text: "Status", options: { bold: true, fill: { color: LIGHT_BG } } },
        { text: "BD (jam)", options: { bold: true, fill: { color: LIGHT_BG }, align: "right" } },
      ],
      ...units.slice(0, 14).map((u) => [
        { text: u.unitNumber },
        { text: u.egiCode ?? "—" },
        { text: u.status },
        { text: fmtNum(bdHoursByUnit.get(u.id) ?? 0, 1), options: { align: "right" as const } },
      ]),
    ];
    s7.addTable(s7Units, { x: 6.6, y: 1.35, w: 6.2, fontSize: 9, border: { pt: 0.5, color: BORDER } });

    // Slide 8: PICA & Kesimpulan
    const s8 = pptx.addSlide();
    addHeader(s8, "PICA & Kesimpulan", "Active Problem Identification & Corrective Action");
    const s8Pica: PptxGenJS.TableRow[] = [
      [
        { text: "No", options: { bold: true, fill: { color: LIGHT_BG } } },
        { text: "Problem", options: { bold: true, fill: { color: LIGHT_BG } } },
        { text: "Identifikasi", options: { bold: true, fill: { color: LIGHT_BG } } },
        { text: "Corrective Action", options: { bold: true, fill: { color: LIGHT_BG } } },
        { text: "PIC", options: { bold: true, fill: { color: LIGHT_BG } } },
        { text: "Due", options: { bold: true, fill: { color: LIGHT_BG } } },
        { text: "Status", options: { bold: true, fill: { color: LIGHT_BG } } },
      ],
      ...(picaItems.length > 0
        ? picaItems.slice(0, 8).map((p) => [
            { text: p.picaNo },
            { text: p.problem },
            { text: p.identification },
            { text: p.correctiveAction },
            { text: p.pic },
            { text: p.dueDate ? p.dueDate.toISOString().slice(0, 10) : "—" },
            { text: p.status },
          ])
        : [[{ text: "—" }, { text: "Tidak ada PICA aktif" }, { text: "—" }, { text: "—" }, { text: "—" }, { text: "—" }, { text: "—" }]]),
    ];
    s8.addTable(s8Pica, { x: 0.5, y: 1.35, w: 12.3, fontSize: 9, border: { pt: 0.5, color: BORDER } });
    s8.addText(
      `Kesimpulan: Capaian mingguan ${fmtNum(kpi.actualTon, 1)} t (${fmtNum(pctPlan, 1)}% dari plan), PA ${fmtNum(kpi.actualPa * 100, 1)}%, UA ${fmtNum(kpi.actualUa * 100, 1)}%, PTY ${fmtNum(kpi.actualPty, 1)} t/EWH.`,
      { x: 0.5, y: 6.45, w: 12.3, h: 0.5, fontSize: 11, bold: true, color: DARK }
    );

    const out = (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
    const filename = `Weekly_Report_Hauling_KTA_PKP_${weekStart}_to_${weekEnd}.pptx`;

    return new NextResponse(new Uint8Array(out), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate PPTX" },
      { status: 500 }
    );
  }
}
