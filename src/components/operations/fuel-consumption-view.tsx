"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, Pencil, Plus, Trash2 } from "lucide-react";
import {
  deleteFuelStockLog,
  upsertFuelStockLog,
  type FuelStockInput,
} from "@/actions/fuel-stock";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { DecimalInput, MoneyInput } from "@/components/ui/number-input";
import { FormDialog } from "@/components/masters/form-dialog";
import type {
  FuelConsumptionData,
  FuelStatus,
  FuelUnitRow,
} from "@/lib/operations/fuel-consumption";
import { downloadCsv, toCsv } from "@/lib/reports/csv";
import { addMonths, monthEnd, monthStart } from "@/lib/dates";
import { cn, formatNumber, formatRupiah } from "@/lib/utils";

export type FuelStockLogRow = {
  id: string;
  date: string;
  openingStock: number;
  deliveryIn: number;
  totalizerStart: number | null;
  totalizerEnd: number | null;
  fuelOutDtHauling: number;
  fuelOutLv: number;
  fuelOutGenset: number;
  fuelOutRunningUnit: number;
  borrowedMtp: number;
  closingStock: number;
  fuelPricePerLiter: number;
  notes: string | null;
};

export type FtSummary = {
  totalFuelOut: number;
  totalDtHauling: number;
  totalDeliveryIn: number;
  latestClosingStock: number;
  dtKm: number;
  dtRitase: number;
  burnLPerKm: number;
  burnLPerRit: number;
};

const STATUS: Record<FuelStatus, { label: string; cls: string; hint: string }> = {
  BOROS: {
    label: "Boros",
    cls: "bg-neutral-900 text-white",
    hint: "L/km di atas rata-rata armada — cek kebocoran, kondisi mesin, rute, atau pengisian yang tidak wajar",
  },
  NORMAL: { label: "Normal", cls: "bg-neutral-100 text-neutral-700", hint: "Dalam batas wajar" },
  HEMAT: {
    label: "Hemat",
    cls: "border border-neutral-300 text-neutral-700",
    hint: "Jauh di bawah rata-rata — bagus, atau ada nota solar yang belum diupload / KM terlalu besar",
  },
  DATA_KURANG: {
    label: "Data kurang",
    cls: "border border-dashed border-neutral-300 text-neutral-400",
    hint: "Belum ada liter solar atau KM hauling di periode ini",
  },
};

export function FuelConsumptionView({
  data,
  today,
  canWriteStock,
  ftSummary,
  stockLogs,
}: {
  data: FuelConsumptionData;
  today: string;
  canWriteStock: boolean;
  ftSummary: FtSummary;
  stockLogs: FuelStockLogRow[];
}) {
  const [tab, setTab] = useState<"units" | "ft">("units");
  const { fleet } = data;
  const lastMonth = addMonths(monthStart(today), -1);
  const href = (patch: Record<string, string | null>) => {
    const sp = new URLSearchParams({
      from: data.from,
      to: data.to,
      threshold: String(data.thresholdPercent),
      ...(data.unitId ? { unitId: data.unitId } : {}),
    });
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) sp.delete(k);
      else sp.set(k, v);
    }
    return `/operations/solar?${sp.toString()}`;
  };
  const maxLpk = Math.max(fleet.litersPerKm, ...data.units.map((u) => u.litersPerKm), 0.0001);

  function exportCsv() {
    const csv = toCsv(data.units, [
      { header: "Unit", value: (r) => r.unitNumber },
      { header: "Merk", value: (r) => r.brandType },
      { header: "Solar (L)", value: (r) => round(r.liters, 1) },
      { header: "Biaya Solar", value: (r) => Math.round(r.solarCost) },
      { header: "Rp/L", value: (r) => Math.round(r.pricePerLiter) },
      { header: "KM", value: (r) => round(r.km, 1) },
      { header: "Ritase", value: (r) => r.ritase },
      { header: "Tonase", value: (r) => round(r.tonase, 2) },
      { header: "L/km", value: (r) => round(r.litersPerKm, 3) },
      { header: "km/L", value: (r) => round(r.kmPerLiter, 2) },
      { header: "L/rit", value: (r) => round(r.litersPerRit, 1) },
      { header: "Solar Rp/ton", value: (r) => Math.round(r.fuelCostPerTon) },
      { header: "Selisih vs armada (%)", value: (r) => (r.deviationPercent == null ? "" : round(r.deviationPercent, 1)) },
      { header: "Status", value: (r) => STATUS[r.status].label },
    ]);
    downloadCsv(`konsumsi-solar_${data.from}_${data.to}`, csv);
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-neutral-900">Konsumsi Solar per Unit</h1>
          <p className="mt-1 max-w-3xl text-sm text-neutral-500">
            Liter & rupiah dari nota solar yang diverifikasi, KM dari KM hauling saat verifikasi timbangan,
            ritase & tonase dari DO. Unit dengan L/km jauh di atas rata-rata armada ditandai{" "}
            <b>Boros</b>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-neutral-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setTab("units")}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                tab === "units"
                  ? "bg-neutral-900 text-white"
                  : "text-neutral-600 hover:text-neutral-900"
              )}
            >
              Konsumsi per Unit
            </button>
            <button
              type="button"
              onClick={() => setTab("ft")}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                tab === "ft"
                  ? "bg-neutral-900 text-white"
                  : "text-neutral-600 hover:text-neutral-900"
              )}
            >
              Stok Fuel Truck (FT) &amp; Rasio
            </button>
          </div>
          <Button type="button" variant="outline" onClick={exportCsv} disabled={data.units.length === 0}>
            <Download className="mr-1.5 h-4 w-4" />
            Export Excel (CSV)
          </Button>
        </div>
      </header>

      <form
        method="get"
        className="grid gap-3 rounded-xl border border-neutral-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-5"
      >
        <div>
          <Label>Dari</Label>
          <Input type="date" name="from" defaultValue={data.from} />
        </div>
        <div>
          <Label>Sampai</Label>
          <Input type="date" name="to" defaultValue={data.to} />
        </div>
        <div>
          <Label>Unit</Label>
          <Select name="unitId" defaultValue={data.unitId ?? ""}>
            <option value="">Semua unit</option>
            {data.unitOptions.map((u) => (
              <option key={u.id} value={u.id}>
                {u.label}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label>Batas boros (% di atas rata-rata)</Label>
          <Input type="number" name="threshold" min={5} max={100} defaultValue={data.thresholdPercent} />
        </div>
        <div className="flex items-end">
          <Button type="submit" className="w-full">
            Tampilkan
          </Button>
        </div>
        <div className="flex flex-wrap gap-3 text-xs sm:col-span-full">
          <span className="text-neutral-400">Cepat:</span>
          <Link className="font-medium hover:underline" href={href({ from: monthStart(today), to: today })}>
            Bulan ini
          </Link>
          <Link className="font-medium hover:underline" href={href({ from: lastMonth, to: monthEnd(lastMonth) })}>
            Bulan lalu
          </Link>
          {data.unitId && (
            <Link className="font-medium hover:underline" href={href({ unitId: null })}>
              ← Semua unit
            </Link>
          )}
        </div>
      </form>

      {tab === "ft" ? (
        <FuelTruckStockPanel
          today={today}
          canWrite={canWriteStock}
          ftSummary={ftSummary}
          stockLogs={stockLogs}
        />
      ) : (
        <>
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat title="Total Solar" value={`${formatNumber(fleet.liters, 0)} L`} sub={formatRupiah(fleet.solarCost)} />
        <Stat title="Harga rata-rata" value={`${formatRupiah(fleet.pricePerLiter)}/L`} sub="dari nota berliter" />
        <Stat
          title="Rata-rata armada"
          value={`${formatNumber(fleet.litersPerKm, 3)} L/km`}
          sub={`${formatNumber(fleet.kmPerLiter, 2)} km/L · ${formatNumber(fleet.km, 0)} km`}
        />
        <Stat
          title="Solar per ton"
          value={formatRupiah(fleet.fuelCostPerTon)}
          sub={`${formatNumber(fleet.tonase, 1)} ton · ${fleet.ritase} rit`}
        />
        <Stat
          title="Unit boros"
          value={String(data.units.filter((u) => u.status === "BOROS").length)}
          sub={`> ${data.thresholdPercent}% di atas rata-rata`}
        />
      </section>

      <section className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
        <div className="border-b border-neutral-200 px-4 py-3">
          <h2 className="text-sm font-semibold">Ringkasan per Unit</h2>
          <p className="text-xs text-neutral-400">Klik nomor unit untuk melihat rincian harian.</p>
        </div>
        <table className="w-full min-w-[1150px] text-sm">
          <thead className="border-b border-neutral-100 text-left text-[10px] uppercase tracking-wide text-neutral-500">
            <tr>
              <th className="px-3 py-2">Unit</th>
              <th className="px-3 py-2 text-right">Solar</th>
              <th className="px-3 py-2 text-right">Rp/L</th>
              <th className="px-3 py-2 text-right">Total</th>
              <th className="px-3 py-2 text-right">KM</th>
              <th className="px-3 py-2 text-right">Rit</th>
              <th className="px-3 py-2 text-right">Tonase</th>
              <th className="px-3 py-2">L/km vs armada</th>
              <th className="px-3 py-2 text-right">km/L</th>
              <th className="px-3 py-2 text-right">L/rit</th>
              <th className="px-3 py-2 text-right">Solar/ton</th>
              <th className="px-3 py-2">Status</th>
            </tr>
          </thead>
          <tbody>
            {data.units.length === 0 ? (
              <tr>
                <td colSpan={12} className="px-4 py-10 text-center text-neutral-400">
                  Belum ada nota solar terverifikasi atau DO di periode ini.
                </td>
              </tr>
            ) : (
              data.units.map((u) => (
                <UnitRow key={u.unitId} u={u} maxLpk={maxLpk} fleetLpk={fleet.litersPerKm} href={href({ unitId: u.unitId })} />
              ))
            )}
          </tbody>
        </table>
      </section>

      <section className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
        <div className="border-b border-neutral-200 px-4 py-3">
          <h2 className="text-sm font-semibold">
            Rincian Harian{data.unitId ? ` — ${data.units[0]?.unitNumber ?? ""}` : ""}
          </h2>
          <p className="text-xs text-neutral-400">
            Unit → tanggal → liter → harga/liter → total → KM → ritase → tonase. Isi solar tidak selalu
            dipakai di hari yang sama, jadi L/km harian bisa naik-turun; lihat total periode untuk penilaian.
          </p>
        </div>
        <table className="w-full min-w-[900px] text-sm">
          <thead className="border-b border-neutral-100 text-left text-[10px] uppercase tracking-wide text-neutral-500">
            <tr>
              <th className="px-3 py-2">Tanggal</th>
              <th className="px-3 py-2">Unit</th>
              <th className="px-3 py-2 text-right">Liter</th>
              <th className="px-3 py-2 text-right">Rp/L</th>
              <th className="px-3 py-2 text-right">Total</th>
              <th className="px-3 py-2 text-right">KM</th>
              <th className="px-3 py-2 text-right">Rit</th>
              <th className="px-3 py-2 text-right">Tonase</th>
              <th className="px-3 py-2 text-right">L/km</th>
            </tr>
          </thead>
          <tbody>
            {data.daily.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-neutral-400">
                  Tidak ada data.
                </td>
              </tr>
            ) : (
              data.daily.map((d) => (
                <tr key={`${d.unitNumber}-${d.date}`} className="border-b border-neutral-50">
                  <td className="whitespace-nowrap px-3 py-2">{d.date}</td>
                  <td className="px-3 py-2 font-medium">{d.unitNumber}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{d.liters > 0 ? formatNumber(d.liters, 1) : "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{d.pricePerLiter > 0 ? formatRupiah(d.pricePerLiter) : "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{d.solarCost > 0 ? formatRupiah(d.solarCost) : "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{d.km > 0 ? formatNumber(d.km, 0) : "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{d.ritase || "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{d.tonase > 0 ? formatNumber(d.tonase, 1) : "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{d.litersPerKm > 0 ? formatNumber(d.litersPerKm, 3) : "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <p className="text-xs text-neutral-500">
        Agar akurat: isi <b>liter</b> saat verifikasi nota solar dan <b>KM hauling</b> saat verifikasi
        timbangan. Kolom Status menandai unit yang datanya belum lengkap.
      </p>
        </>
      )}
    </div>
  );
}

function UnitRow({
  u,
  maxLpk,
  fleetLpk,
  href,
}: {
  u: FuelUnitRow;
  maxLpk: number;
  fleetLpk: number;
  href: string;
}) {
  const st = STATUS[u.status];
  const warnings = [
    u.notesWithoutLiters > 0 ? `${u.notesWithoutLiters} nota tanpa liter` : null,
    u.tripsWithoutKm > 0 ? `${u.tripsWithoutKm} trip tanpa KM` : null,
  ].filter(Boolean);
  return (
    <tr className="border-b border-neutral-50 hover:bg-neutral-50">
      <td className="px-3 py-2">
        <Link href={href} className="font-medium underline underline-offset-2">
          {u.unitNumber}
        </Link>
        <span className="block text-[11px] text-neutral-400">{u.brandType}</span>
      </td>
      <td className="px-3 py-2 text-right tabular-nums">{formatNumber(u.liters, 0)} L</td>
      <td className="px-3 py-2 text-right tabular-nums">{u.pricePerLiter > 0 ? formatRupiah(u.pricePerLiter) : "—"}</td>
      <td className="px-3 py-2 text-right tabular-nums">{formatRupiah(u.solarCost)}</td>
      <td className="px-3 py-2 text-right tabular-nums">{formatNumber(u.km, 0)}</td>
      <td className="px-3 py-2 text-right tabular-nums">{u.ritase}</td>
      <td className="px-3 py-2 text-right tabular-nums">{formatNumber(u.tonase, 1)}</td>
      <td className="w-56 px-3 py-2">
        {u.litersPerKm > 0 ? (
          <div>
            <div className="flex items-baseline justify-between text-xs tabular-nums">
              <span className="font-semibold">{formatNumber(u.litersPerKm, 3)}</span>
              {u.deviationPercent != null && (
                <span className={u.deviationPercent > 0 ? "font-semibold" : "text-neutral-500"}>
                  {u.deviationPercent > 0 ? "+" : ""}
                  {formatNumber(u.deviationPercent, 0)}%
                </span>
              )}
            </div>
            <div className="relative mt-1 h-1.5 rounded-full bg-neutral-100">
              <div
                className="h-full rounded-full bg-neutral-900"
                style={{ width: `${Math.min(100, (u.litersPerKm / maxLpk) * 100)}%` }}
              />
              {fleetLpk > 0 && (
                <div
                  className="absolute -top-1 h-3.5 w-px bg-red-500"
                  style={{ left: `${Math.min(100, (fleetLpk / maxLpk) * 100)}%` }}
                  title="Rata-rata armada"
                />
              )}
            </div>
          </div>
        ) : (
          <span className="text-xs text-neutral-400">—</span>
        )}
      </td>
      <td className="px-3 py-2 text-right tabular-nums">{u.kmPerLiter > 0 ? formatNumber(u.kmPerLiter, 2) : "—"}</td>
      <td className="px-3 py-2 text-right tabular-nums">{u.litersPerRit > 0 ? formatNumber(u.litersPerRit, 1) : "—"}</td>
      <td className="px-3 py-2 text-right tabular-nums">{u.fuelCostPerTon > 0 ? formatRupiah(u.fuelCostPerTon) : "—"}</td>
      <td className="px-3 py-2">
        <span title={st.hint} className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${st.cls}`}>
          {st.label}
        </span>
        {warnings.length > 0 && (
          <span className="mt-0.5 block text-[10px] text-neutral-400">{warnings.join(" · ")}</span>
        )}
      </td>
    </tr>
  );
}

function Stat({ title, value, sub }: { title: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-4">
      <p className="text-[11px] font-medium uppercase tracking-wide text-neutral-500">{title}</p>
      <p className="mt-1 text-xl font-bold tabular-nums text-neutral-900">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-neutral-500">{sub}</p>}
    </div>
  );
}

function round(n: number, digits: number) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

type FtFormState = {
  id: string | null;
  date: string;
  openingStock: number;
  deliveryIn: number;
  totalizerStart: string;
  totalizerEnd: string;
  fuelOutDtHauling: number;
  fuelOutLv: number;
  fuelOutGenset: number;
  fuelOutRunningUnit: number;
  borrowedMtp: number;
  fuelPricePerLiter: number;
  notes: string;
};

function FuelTruckStockPanel({
  today,
  canWrite,
  ftSummary,
  stockLogs,
}: {
  today: string;
  canWrite: boolean;
  ftSummary: FtSummary;
  stockLogs: FuelStockLogRow[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const emptyFtForm = (): FtFormState => ({
    id: null,
    date: today,
    openingStock: stockLogs[0]?.closingStock ?? 0,
    deliveryIn: 0,
    totalizerStart: "",
    totalizerEnd: "",
    fuelOutDtHauling: 0,
    fuelOutLv: 0,
    fuelOutGenset: 0,
    fuelOutRunningUnit: 0,
    borrowedMtp: 0,
    fuelPricePerLiter: stockLogs[0]?.fuelPricePerLiter ?? 0,
    notes: "",
  });

  const [form, setForm] = useState<FtFormState>(emptyFtForm);

  function openCreate() {
    setForm(emptyFtForm());
    setError(null);
    setOpen(true);
  }

  function openEdit(row: FuelStockLogRow) {
    setForm({
      id: row.id,
      date: row.date,
      openingStock: row.openingStock,
      deliveryIn: row.deliveryIn,
      totalizerStart: row.totalizerStart != null ? String(row.totalizerStart) : "",
      totalizerEnd: row.totalizerEnd != null ? String(row.totalizerEnd) : "",
      fuelOutDtHauling: row.fuelOutDtHauling,
      fuelOutLv: row.fuelOutLv,
      fuelOutGenset: row.fuelOutGenset,
      fuelOutRunningUnit: row.fuelOutRunningUnit,
      borrowedMtp: row.borrowedMtp,
      fuelPricePerLiter: row.fuelPricePerLiter,
      notes: row.notes ?? "",
    });
    setError(null);
    setOpen(true);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const payload: FuelStockInput = {
        id: form.id,
        date: form.date,
        openingStock: form.openingStock,
        deliveryIn: form.deliveryIn,
        totalizerStart: form.totalizerStart || null,
        totalizerEnd: form.totalizerEnd || null,
        fuelOutDtHauling: form.fuelOutDtHauling,
        fuelOutLv: form.fuelOutLv,
        fuelOutGenset: form.fuelOutGenset,
        fuelOutRunningUnit: form.fuelOutRunningUnit,
        borrowedMtp: form.borrowedMtp,
        fuelPricePerLiter: form.fuelPricePerLiter,
        notes: form.notes || null,
      };
      const res = await upsertFuelStockLog(payload);
      if (!res.success) {
        setError(res.error);
        return;
      }
      setOpen(false);
      router.refresh();
    });
  }

  function onDelete(id: string, date: string) {
    if (!confirm(`Hapus log stok FT tanggal ${date}?`)) return;
    startTransition(async () => {
      const res = await deleteFuelStockLog(id);
      if (!res.success) alert(res.error);
      else router.refresh();
    });
  }

  const previewClosing =
    form.openingStock +
    form.deliveryIn -
    (form.fuelOutDtHauling +
      form.fuelOutLv +
      form.fuelOutGenset +
      form.fuelOutRunningUnit) +
    form.borrowedMtp;

  return (
    <div className="space-y-6">
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat
          title="Total Fuel Keluar"
          value={`${formatNumber(ftSummary.totalFuelOut, 0)} L`}
          sub="DT + LV + Genset + Running"
        />
        <Stat
          title="Fuel DT Hauling"
          value={`${formatNumber(ftSummary.totalDtHauling, 0)} L`}
          sub={`${ftSummary.dtRitase} rit · ${formatNumber(ftSummary.dtKm, 0)} km`}
        />
        <Stat
          title="Delivery Masuk"
          value={`${formatNumber(ftSummary.totalDeliveryIn, 0)} L`}
        />
        <Stat
          title="Sisa Stok FT Terakhir"
          value={`${formatNumber(ftSummary.latestClosingStock, 0)} L`}
        />
        <Stat
          title="Fuel Burn Ratio DT"
          value={`${formatNumber(ftSummary.burnLPerKm, 2)} L/km`}
          sub={`${formatNumber(ftSummary.burnLPerRit, 1)} L/rit`}
        />
      </section>

      <section className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold">Log Harian Stok Fuel Truck (FT)</h2>
            <p className="text-xs text-neutral-400">
              Closing = Opening + Delivery - (DT + LV + Genset + Running) + Pinjam MTP
            </p>
          </div>
          {canWrite && (
            <Button type="button" size="sm" onClick={openCreate}>
              <Plus className="mr-1.5 h-4 w-4" />
              Catat Stok FT
            </Button>
          )}
        </div>
        <table className="w-full min-w-[1000px] text-left text-sm">
          <thead className="border-b border-neutral-100 text-[10px] uppercase tracking-wide text-neutral-500">
            <tr>
              <th className="px-3 py-2">Tanggal</th>
              <th className="px-3 py-2 text-right">Opening</th>
              <th className="px-3 py-2 text-right">Delivery</th>
              <th className="px-3 py-2 text-right">DT Hauling</th>
              <th className="px-3 py-2 text-right">LV</th>
              <th className="px-3 py-2 text-right">Genset</th>
              <th className="px-3 py-2 text-right">Running</th>
              <th className="px-3 py-2 text-right">MTP</th>
              <th className="px-3 py-2 text-right">Closing</th>
              <th className="px-3 py-2 text-right">Rp/L</th>
              {canWrite && <th className="px-3 py-2 text-right">Aksi</th>}
            </tr>
          </thead>
          <tbody>
            {stockLogs.length === 0 ? (
              <tr>
                <td
                  colSpan={canWrite ? 11 : 10}
                  className="px-4 py-10 text-center text-neutral-400"
                >
                  Belum ada log stok Fuel Truck di periode ini.
                </td>
              </tr>
            ) : (
              stockLogs.map((row) => (
                <tr key={row.id} className="border-b border-neutral-50 hover:bg-neutral-50">
                  <td className="whitespace-nowrap px-3 py-2 font-medium">{row.date}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.openingStock, 0)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.deliveryIn, 0)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.fuelOutDtHauling, 0)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.fuelOutLv, 0)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.fuelOutGenset, 0)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.fuelOutRunningUnit, 0)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.borrowedMtp, 0)}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatNumber(row.closingStock, 0)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {row.fuelPricePerLiter > 0 ? formatRupiah(row.fuelPricePerLiter) : "—"}
                  </td>
                  {canWrite && (
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <Button type="button" variant="ghost" size="sm" onClick={() => openEdit(row)}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button type="button" variant="ghost" size="sm" onClick={() => onDelete(row.id, row.date)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <FormDialog
        open={open}
        title={form.id ? `Edit Stok FT — ${form.date}` : "Catat Stok Fuel Truck (FT)"}
        onClose={() => setOpen(false)}
        wide
      >
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label>Tanggal</Label>
            <Input
              type="date"
              required
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
            />
          </div>
          <div>
            <Label>Harga Solar / Liter (Rp)</Label>
            <MoneyInput
              allowZero
              value={form.fuelPricePerLiter}
              onChange={(fuelPricePerLiter) =>
                setForm({ ...form, fuelPricePerLiter })
              }
            />
          </div>
          <div>
            <Label>Opening Stock (L)</Label>
            <DecimalInput
              required
              decimals={1}
              value={form.openingStock}
              onChange={(openingStock) => setForm({ ...form, openingStock })}
            />
          </div>
          <div>
            <Label>Delivery Masuk (L)</Label>
            <DecimalInput
              decimals={1}
              value={form.deliveryIn}
              onChange={(deliveryIn) => setForm({ ...form, deliveryIn })}
            />
          </div>
          <div>
            <Label>Totalizer Awal</Label>
            <Input
              type="number"
              step="0.1"
              placeholder="Opsional"
              value={form.totalizerStart}
              onChange={(e) =>
                setForm({ ...form, totalizerStart: e.target.value })
              }
            />
          </div>
          <div>
            <Label>Totalizer Akhir</Label>
            <Input
              type="number"
              step="0.1"
              placeholder="Opsional"
              value={form.totalizerEnd}
              onChange={(e) =>
                setForm({ ...form, totalizerEnd: e.target.value })
              }
            />
          </div>
          <div>
            <Label>Keluar DT Hauling (L)</Label>
            <DecimalInput
              decimals={1}
              value={form.fuelOutDtHauling}
              onChange={(fuelOutDtHauling) =>
                setForm({ ...form, fuelOutDtHauling })
              }
            />
          </div>
          <div>
            <Label>Keluar LV (L)</Label>
            <DecimalInput
              decimals={1}
              value={form.fuelOutLv}
              onChange={(fuelOutLv) => setForm({ ...form, fuelOutLv })}
            />
          </div>
          <div>
            <Label>Keluar Genset (L)</Label>
            <DecimalInput
              decimals={1}
              value={form.fuelOutGenset}
              onChange={(fuelOutGenset) => setForm({ ...form, fuelOutGenset })}
            />
          </div>
          <div>
            <Label>Keluar Running Unit (L)</Label>
            <DecimalInput
              decimals={1}
              value={form.fuelOutRunningUnit}
              onChange={(fuelOutRunningUnit) =>
                setForm({ ...form, fuelOutRunningUnit })
              }
            />
          </div>
          <div>
            <Label>Pinjam MTP (L)</Label>
            <DecimalInput
              decimals={1}
              value={form.borrowedMtp}
              onChange={(borrowedMtp) => setForm({ ...form, borrowedMtp })}
            />
          </div>
          <div>
            <Label>Estimasi Closing Stock</Label>
            <p className="flex h-9 items-center rounded-md border border-neutral-200 bg-neutral-50 px-3 text-sm font-semibold tabular-nums">
              {formatNumber(previewClosing, 1)} L
            </p>
          </div>
          <div className="sm:col-span-2">
            <Label>Catatan</Label>
            <Input
              placeholder="Opsional"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>

          {error && (
            <p className="text-sm text-red-600 sm:col-span-2">{error}</p>
          )}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Menyimpan…" : "Simpan"}
            </Button>
          </div>
        </form>
      </FormDialog>
    </div>
  );
}
