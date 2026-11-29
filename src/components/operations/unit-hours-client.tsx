"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { HaulingShift, UnitStatusCode } from "@prisma/client";
import { Copy, Plus, Save, Trash2 } from "lucide-react";
import {
  copyYesterdayUnitHours,
  deleteProductionPlan,
  saveDailyUnitHours,
  upsertProductionPlans,
} from "@/actions/unit-hours";
import { UNIT_STATUS_COLUMNS } from "@/lib/operations/unit-status-meta";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { DecimalInput, IntegerInput } from "@/components/ui/number-input";
import { cn, formatNumber } from "@/lib/utils";

export type MatrixRow = {
  unitId: string;
  unitNumber: string;
  egiCode: string | null;
  autoBdHours: number;
  hasSaved: boolean;
  isLocked: boolean;
  hours: Record<UnitStatusCode, number>;
  notes: string;
};

export type RouteOption = {
  id: string;
  code: string;
  name: string;
  targetRitPerUnitDay: number;
  targetPayloadTon: number;
};

export type PlanRow = {
  id: string;
  date: string;
  routeId: string;
  routeCode: string;
  routeName: string;
  shift: HaulingShift;
  plannedUnits: number;
  plannedRit: number;
  plannedTon: number;
  mohhPerUnit: number;
  targetPa: number;
  targetUa: number;
  targetPty: number;
  isLocked: boolean;
};

export function UnitHoursClient({
  selectedDate,
  selectedShift,
  matrixRows,
  routes,
  plans,
}: {
  selectedDate: string;
  selectedShift: HaulingShift;
  matrixRows: MatrixRow[];
  routes: RouteOption[];
  plans: PlanRow[];
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"hours" | "plan">("hours");
  const [rows, setRows] = useState<MatrixRow[]>(matrixRows);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    setRows(matrixRows);
    setError(null);
    setNotice(null);
  }, [matrixRows]);

  // Plan generator form state
  const defaultRoute = routes[0];
  const [planForm, setPlanForm] = useState({
    startDate: selectedDate,
    endDate: selectedDate,
    routeId: defaultRoute?.id ?? "",
    shift: selectedShift,
    plannedUnits: 14,
    plannedRit: defaultRoute?.targetRitPerUnitDay ?? 4,
    plannedTon: 14 * (defaultRoute?.targetRitPerUnitDay ?? 4) * (defaultRoute?.targetPayloadTon ?? 50),
    mohhPerUnit: 12,
    targetPa: 0.85,
    targetUa: 0.70,
    targetPty: 28.0,
  });

  function navigateFilter(date: string, shift: HaulingShift) {
    router.push(`/operations/unit-hours?date=${date}&shift=${shift}`);
  }

  function updateHour(idx: number, code: UnitStatusCode, val: string) {
    const num = val === "" ? 0 : Math.max(0, Math.min(12, Number(val) || 0));
    setRows((prev) =>
      prev.map((r, i) =>
        i === idx ? { ...r, hours: { ...r.hours, [code]: num } } : r
      )
    );
  }

  function updateNotes(idx: number, notes: string) {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, notes } : r)));
  }

  function rowTotal(r: MatrixRow): number {
    return UNIT_STATUS_COLUMNS.reduce(
      (acc, col) => acc + (r.hours[col.code] ?? 0),
      0
    );
  }

  function handleCopyYesterday() {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const res = await copyYesterdayUnitHours(selectedDate, selectedShift);
      if (!res.success) {
        setError(res.error);
        return;
      }
      const map = res.data;
      setRows((prev) =>
        prev.map((r) => {
          if (r.isLocked || !map[r.unitId]) return r;
          const copied = map[r.unitId];
          const nextHours: Record<UnitStatusCode, number> = {
            EWH: copied.hours.EWH ?? 0,
            S9_STOP_OPS: copied.hours.S9_STOP_OPS ?? 0,
            S_RAIN: copied.hours.S_RAIN ?? 0,
            S_NO_OP: copied.hours.S_NO_OP ?? 0,
            D_QUEUE: copied.hours.D_QUEUE ?? 0,
            D_INTERNAL: copied.hours.D_INTERNAL ?? 0,
            BD: copied.hours.BD ?? 0,
          };
          return {
            ...r,
            hours: nextHours,
            notes: copied.notes || r.notes,
          };
        })
      );
      setNotice("Status kemarin disalin ke tabel — periksa total 12 jam lalu klik Simpan.");
    });
  }

  function handleSaveMatrix() {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const res = await saveDailyUnitHours({
        date: selectedDate,
        shift: selectedShift,
        entries: rows
          .filter((r) => !r.isLocked)
          .map((r) => ({
            unitId: r.unitId,
            unitNumber: r.unitNumber,
            hours: r.hours,
            notes: r.notes,
          })),
      });
      if (!res.success) {
        setError(res.error);
        return;
      }
      setNotice(`Berhasil menyimpan jam operasi untuk ${res.data.savedUnits} unit.`);
      router.refresh();
    });
  }

  function handleGeneratePlan(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const res = await upsertProductionPlans(planForm);
      if (!res.success) {
        setError(res.error);
        return;
      }
      setNotice(`Berhasil menyimpan ${res.data.count} baris Target / Plan Produksi.`);
      router.refresh();
    });
  }

  function handleDeletePlan(id: string) {
    if (!confirm("Hapus plan produksi ini?")) return;
    setError(null);
    startTransition(async () => {
      const res = await deleteProductionPlan(id);
      if (!res.success) {
        setError(res.error);
        return;
      }
      router.refresh();
    });
  }

  const allValid = rows.every((r) => Math.abs(rowTotal(r) - 12) <= 0.01);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-neutral-900">
            Jam Operasi Unit &amp; Plan Produksi
          </h1>
          <p className="mt-1 text-sm text-neutral-500">
            Input MOHH 12 jam/shift per unit (EWH, Standby, Delay, BD) serta target
            produksi harian untuk KPI PA / UA / PTY.
          </p>
        </div>
        <div className="inline-flex rounded-lg border border-neutral-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setTab("hours")}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              tab === "hours"
                ? "bg-neutral-900 text-white"
                : "text-neutral-600 hover:text-neutral-900"
            )}
          >
            Jam Operasi Unit
          </button>
          <button
            type="button"
            onClick={() => setTab("plan")}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              tab === "plan"
                ? "bg-neutral-900 text-white"
                : "text-neutral-600 hover:text-neutral-900"
            )}
          >
            Target / Plan Produksi
          </button>
        </div>
      </header>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {tab === "hours" ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-neutral-200 bg-white p-4">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <Label>Tanggal</Label>
                <Input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => navigateFilter(e.target.value, selectedShift)}
                />
              </div>
              <div>
                <Label>Shift (12 jam)</Label>
                <Select
                  value={selectedShift}
                  onChange={(e) =>
                    navigateFilter(selectedDate, e.target.value as HaulingShift)
                  }
                >
                  <option value="DAY">DAY (06:00–18:00)</option>
                  <option value="NIGHT">NIGHT (18:00–06:00)</option>
                </Select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleCopyYesterday}
                disabled={pending || rows.length === 0}
              >
                <Copy className="mr-1.5 h-4 w-4" />
                Salin Status Kemarin
              </Button>
              <Button
                type="button"
                onClick={handleSaveMatrix}
                disabled={pending || rows.length === 0 || !allValid}
              >
                <Save className="mr-1.5 h-4 w-4" />
                {pending ? "Menyimpan…" : "Simpan Jam Operasi"}
              </Button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
            <table className="w-full min-w-[1040px] text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 uppercase tracking-wide text-neutral-500">
                  <th className="px-3 py-2.5">Unit (Ready)</th>
                  {UNIT_STATUS_COLUMNS.map((col) => (
                    <th key={col.code} className="px-2 py-2.5" title={col.label}>
                      {col.shortLabel}
                    </th>
                  ))}
                  <th className="px-2 py-2.5">Total</th>
                  <th className="px-3 py-2.5">Catatan</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={10}
                      className="px-4 py-10 text-center text-neutral-400"
                    >
                      Belum ada unit berstatus READY_IN_CHARGE.
                    </td>
                  </tr>
                ) : (
                  rows.map((r, idx) => {
                    const total = rowTotal(r);
                    const valid = Math.abs(total - 12) <= 0.01;
                    return (
                      <tr
                        key={r.unitId}
                        className={cn(
                          "border-b border-neutral-100",
                          !valid && "bg-amber-50/60"
                        )}
                      >
                        <td className="px-3 py-2 font-medium">
                          <div>{r.unitNumber}</div>
                          <div className="text-[11px] text-neutral-400">
                            {r.egiCode ?? "—"}
                            {r.autoBdHours > 0 && ` · BD auto ${r.autoBdHours}j`}
                          </div>
                        </td>
                        {UNIT_STATUS_COLUMNS.map((col) => (
                          <td key={col.code} className="px-1.5 py-2">
                            <Input
                              type="number"
                              step="0.25"
                              min="0"
                              max="12"
                              disabled={r.isLocked}
                              className="h-8 w-16 px-1.5 text-xs tabular-nums"
                              value={r.hours[col.code] || 0}
                              onChange={(e) =>
                                updateHour(idx, col.code, e.target.value)
                              }
                            />
                          </td>
                        ))}
                        <td className="px-2 py-2 tabular-nums">
                          <span
                            className={cn(
                              "inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold",
                              valid
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-amber-100 text-amber-800"
                            )}
                          >
                            {total.toFixed(2)}j
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <Input
                            disabled={r.isLocked}
                            placeholder="Opsional"
                            className="h-8 min-w-[140px] text-xs"
                            value={r.notes}
                            onChange={(e) => updateNotes(idx, e.target.value)}
                          />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="space-y-4">
          <form
            onSubmit={handleGeneratePlan}
            className="grid gap-3 rounded-xl border border-neutral-200 bg-white p-4 sm:grid-cols-4"
          >
            <div className="sm:col-span-4">
              <h2 className="text-sm font-semibold text-neutral-900">
                Generate Target / Plan Produksi
              </h2>
              <p className="text-xs text-neutral-500">
                Buat atau update target harian untuk rentang tanggal (mis. 1 bulan
                PTR: 14 unit × 4 rit × 50 t = 2.800 t/hari).
              </p>
            </div>
            <div>
              <Label>Dari Tanggal</Label>
              <Input
                type="date"
                required
                value={planForm.startDate}
                onChange={(e) =>
                  setPlanForm({ ...planForm, startDate: e.target.value })
                }
              />
            </div>
            <div>
              <Label>Sampai Tanggal</Label>
              <Input
                type="date"
                required
                value={planForm.endDate}
                onChange={(e) =>
                  setPlanForm({ ...planForm, endDate: e.target.value })
                }
              />
            </div>
            <div>
              <Label>Rute</Label>
              <Select
                required
                value={planForm.routeId}
                onChange={(e) => {
                  const rt = routes.find((x) => x.id === e.target.value);
                  const rit = rt?.targetRitPerUnitDay ?? planForm.plannedRit;
                  const payload = rt?.targetPayloadTon ?? 50;
                  setPlanForm({
                    ...planForm,
                    routeId: e.target.value,
                    plannedRit: rit,
                    plannedTon: planForm.plannedUnits * rit * payload,
                  });
                }}
              >
                {routes.map((rt) => (
                  <option key={rt.id} value={rt.id}>
                    {rt.code} — {rt.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Shift</Label>
              <Select
                value={planForm.shift}
                onChange={(e) =>
                  setPlanForm({
                    ...planForm,
                    shift: e.target.value as HaulingShift,
                  })
                }
              >
                <option value="DAY">DAY</option>
                <option value="NIGHT">NIGHT</option>
              </Select>
            </div>
            <div>
              <Label>Planned Units</Label>
              <IntegerInput
                required
                value={planForm.plannedUnits}
                onChange={(plannedUnits) => {
                  const rt = routes.find((x) => x.id === planForm.routeId);
                  const payload = rt?.targetPayloadTon ?? 50;
                  setPlanForm({
                    ...planForm,
                    plannedUnits,
                    plannedTon: plannedUnits * planForm.plannedRit * payload,
                  });
                }}
              />
            </div>
            <div>
              <Label>Rit / Unit / Hari</Label>
              <IntegerInput
                required
                value={planForm.plannedRit}
                onChange={(plannedRit) => {
                  const rt = routes.find((x) => x.id === planForm.routeId);
                  const payload = rt?.targetPayloadTon ?? 50;
                  setPlanForm({
                    ...planForm,
                    plannedRit,
                    plannedTon: planForm.plannedUnits * plannedRit * payload,
                  });
                }}
              />
            </div>
            <div>
              <Label>Target Ton / Hari</Label>
              <DecimalInput
                required
                decimals={1}
                value={planForm.plannedTon}
                onChange={(plannedTon) =>
                  setPlanForm({ ...planForm, plannedTon })
                }
              />
            </div>
            <div>
              <Label>MOHH / Unit (jam)</Label>
              <DecimalInput
                required
                decimals={1}
                value={planForm.mohhPerUnit}
                onChange={(mohhPerUnit) =>
                  setPlanForm({ ...planForm, mohhPerUnit })
                }
              />
            </div>
            <div>
              <Label>Target PA (0–1)</Label>
              <DecimalInput
                required
                decimals={2}
                value={planForm.targetPa}
                onChange={(targetPa) => setPlanForm({ ...planForm, targetPa })}
              />
            </div>
            <div>
              <Label>Target UA (0–1)</Label>
              <DecimalInput
                required
                decimals={2}
                value={planForm.targetUa}
                onChange={(targetUa) => setPlanForm({ ...planForm, targetUa })}
              />
            </div>
            <div>
              <Label>Target PTY (t/jam)</Label>
              <DecimalInput
                required
                decimals={1}
                value={planForm.targetPty}
                onChange={(targetPty) =>
                  setPlanForm({ ...planForm, targetPty })
                }
              />
            </div>
            <div className="flex items-end justify-end">
              <Button type="submit" disabled={pending || !planForm.routeId}>
                <Plus className="mr-1.5 h-4 w-4" />
                {pending ? "Menyimpan…" : "Generate Plan"}
              </Button>
            </div>
          </form>

          <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr className="border-b border-neutral-200 text-xs uppercase tracking-wide text-neutral-500">
                  <th className="px-3 py-2.5">Tanggal</th>
                  <th className="px-3 py-2.5">Rute</th>
                  <th className="px-3 py-2.5">Shift</th>
                  <th className="px-3 py-2.5 text-right">Unit</th>
                  <th className="px-3 py-2.5 text-right">Rit/Unit</th>
                  <th className="px-3 py-2.5 text-right">Target Ton</th>
                  <th className="px-3 py-2.5 text-right">PA / UA</th>
                  <th className="px-3 py-2.5 text-right">Target PTY</th>
                  <th className="px-3 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {plans.length === 0 ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-4 py-10 text-center text-neutral-400"
                    >
                      Belum ada Target / Plan Produksi.
                    </td>
                  </tr>
                ) : (
                  plans.map((p) => (
                    <tr
                      key={p.id}
                      className="border-b border-neutral-100 hover:bg-neutral-50"
                    >
                      <td className="px-3 py-2 font-medium tabular-nums">
                        {p.date}
                      </td>
                      <td className="px-3 py-2">{p.routeCode}</td>
                      <td className="px-3 py-2">{p.shift}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {p.plannedUnits}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {p.plannedRit}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">
                        {formatNumber(p.plannedTon, 1)} t
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-xs text-neutral-600">
                        {Math.round(p.targetPa * 100)}% /{" "}
                        {Math.round(p.targetUa * 100)}%
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatNumber(p.targetPty, 1)} t/j
                      </td>
                      <td className="px-3 py-2 text-right">
                        {!p.isLocked && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleDeletePlan(p.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
