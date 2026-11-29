"use client";

import { useMemo, useState, useTransition } from "react";
import { Plus, Pencil, Trash2 } from "lucide-react";
import {
  createRoute,
  deleteRoute,
  updateRoute,
  type RouteInput,
} from "@/actions/masters/routes";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { DecimalInput, IntegerInput, MoneyInput } from "@/components/ui/number-input";
import { FormDialog } from "@/components/masters/form-dialog";
import { formatNumber, formatRupiah } from "@/lib/utils";

export type HaulingRouteRow = {
  id: string;
  code: string;
  name: string;
  distanceKm: number;
  targetRitPerUnitDay: number;
  targetPayloadTon: number;
  useEgiAverageWeight: boolean;
  ratePerTon: number;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  isActive: boolean;
};

type RouteForm = {
  code: string;
  name: string;
  distanceKm: number;
  targetRitPerUnitDay: number;
  targetPayloadTon: number;
  useEgiAverageWeight: boolean;
  ratePerTon: number;
  effectiveFrom: string;
  effectiveTo: string;
  isActive: boolean;
};

const emptyForm = (): RouteForm => ({
  code: "",
  name: "",
  distanceKm: 0,
  targetRitPerUnitDay: 4,
  targetPayloadTon: 50,
  useEgiAverageWeight: false,
  ratePerTon: 0,
  effectiveFrom: "",
  effectiveTo: "",
  isActive: true,
});

export function RoutesClient({
  routes,
  canWrite,
}: {
  routes: HaulingRouteRow[];
  canWrite: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<RouteForm>(emptyForm());
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const title = editingId ? "Edit Rute Hauling" : "Tambah Rute Hauling";

  function openCreate() {
    setEditingId(null);
    setForm(emptyForm());
    setError(null);
    setOpen(true);
  }

  function openEdit(row: HaulingRouteRow) {
    setEditingId(row.id);
    setForm({
      code: row.code,
      name: row.name,
      distanceKm: row.distanceKm,
      targetRitPerUnitDay: row.targetRitPerUnitDay,
      targetPayloadTon: row.targetPayloadTon,
      useEgiAverageWeight: row.useEgiAverageWeight,
      ratePerTon: row.ratePerTon,
      effectiveFrom: row.effectiveFrom ?? "",
      effectiveTo: row.effectiveTo ?? "",
      isActive: row.isActive,
    });
    setError(null);
    setOpen(true);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const payload: RouteInput = {
        ...form,
        effectiveFrom: form.effectiveFrom || null,
        effectiveTo: form.effectiveTo || null,
      };
      const res = editingId
        ? await updateRoute(editingId, payload)
        : await createRoute(payload);
      if (!res.success) {
        setError(res.error);
        return;
      }
      setOpen(false);
    });
  }

  function onDelete(id: string, label: string) {
    if (!confirm(`Hapus rute ${label}?`)) return;
    startTransition(async () => {
      const res = await deleteRoute(id);
      if (!res.success) alert(res.error);
    });
  }

  const sorted = useMemo(
    () => [...routes].sort((a, b) => a.code.localeCompare(b.code)),
    [routes]
  );

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-neutral-900">
            Master Rute Hauling
          </h1>
          <p className="text-sm text-neutral-500">
            Rute Site PKP (PTR, RTP, PTP), target rit/hari, payload, tarif/ton &amp; estimasi EGI
          </p>
        </div>
        {canWrite && (
          <Button type="button" onClick={openCreate} disabled={pending}>
            <Plus className="mr-1.5 h-4 w-4" />
            Tambah
          </Button>
        )}
      </div>

      <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
        <table className="w-full min-w-[920px] text-left text-sm">
          <thead>
            <tr className="border-b border-neutral-200 text-xs uppercase tracking-wide text-neutral-500">
              <th className="px-3 py-2.5">Kode</th>
              <th className="px-3 py-2.5">Nama Rute</th>
              <th className="px-3 py-2.5">Jarak</th>
              <th className="px-3 py-2.5">Target Rit/Hari</th>
              <th className="px-3 py-2.5">Target Muatan</th>
              <th className="px-3 py-2.5">Avg EGI</th>
              <th className="px-3 py-2.5">Tarif/Ton</th>
              <th className="px-3 py-2.5">Berlaku</th>
              <th className="px-3 py-2.5">Status</th>
              {canWrite && <th className="px-3 py-2.5 text-right">Aksi</th>}
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-3 py-10 text-center text-neutral-400">
                  Belum ada rute hauling. Tambahkan rute pertama.
                </td>
              </tr>
            ) : (
              sorted.map((row) => (
                <tr key={row.id} className="border-b border-neutral-100 hover:bg-neutral-50">
                  <td className="px-3 py-2.5 font-semibold">{row.code}</td>
                  <td className="px-3 py-2.5">{row.name}</td>
                  <td className="px-3 py-2.5 tabular-nums">
                    {formatNumber(row.distanceKm, 1)} km
                  </td>
                  <td className="px-3 py-2.5 tabular-nums">
                    {formatNumber(row.targetRitPerUnitDay, 0)} rit
                  </td>
                  <td className="px-3 py-2.5 tabular-nums">
                    {formatNumber(row.targetPayloadTon, 1)} t
                  </td>
                  <td className="px-3 py-2.5 text-xs">
                    {row.useEgiAverageWeight ? (
                      <span className="inline-flex rounded-full border border-neutral-300 bg-neutral-100 px-2 py-0.5 font-medium text-neutral-900">
                        Ya (EGI)
                      </span>
                    ) : (
                      <span className="text-neutral-400">Tidak</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 tabular-nums">
                    {row.ratePerTon > 0 ? formatRupiah(row.ratePerTon) : "—"}
                  </td>
                  <td className="px-3 py-2.5 text-xs text-neutral-600 tabular-nums">
                    {row.effectiveFrom || row.effectiveTo
                      ? `${row.effectiveFrom ?? "…"} s/d ${row.effectiveTo ?? "…"}`
                      : "—"}
                  </td>
                  <td className="px-3 py-2.5">
                    {row.isActive ? "Aktif" : "Nonaktif"}
                  </td>
                  {canWrite && (
                    <td className="px-3 py-2.5 text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => openEdit(row)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => onDelete(row.id, row.code)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <FormDialog open={open} title={title} onClose={() => setOpen(false)} wide>
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label>Kode Rute</Label>
            <Input
              required
              placeholder="mis. PTR, RTP, PTP"
              value={form.code}
              onChange={(e) =>
                setForm({ ...form, code: e.target.value.toUpperCase() })
              }
            />
          </div>
          <div>
            <Label>Nama Rute</Label>
            <Input
              required
              placeholder="mis. Pit to ROM (PTR)"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </div>
          <div>
            <Label>Jarak (km)</Label>
            <DecimalInput
              required
              decimals={1}
              value={form.distanceKm}
              onChange={(distanceKm) => setForm({ ...form, distanceKm })}
            />
          </div>
          <div>
            <Label>Target Rit / Unit / Hari</Label>
            <IntegerInput
              required
              value={form.targetRitPerUnitDay}
              onChange={(targetRitPerUnitDay) =>
                setForm({ ...form, targetRitPerUnitDay })
              }
            />
          </div>
          <div>
            <Label>Target Muatan (ton)</Label>
            <DecimalInput
              required
              decimals={1}
              value={form.targetPayloadTon}
              onChange={(targetPayloadTon) =>
                setForm({ ...form, targetPayloadTon })
              }
            />
          </div>
          <div>
            <Label>Tarif / Ton (Rp)</Label>
            <MoneyInput
              allowZero
              value={form.ratePerTon}
              onChange={(ratePerTon) => setForm({ ...form, ratePerTon })}
            />
          </div>
          <div>
            <Label>Berlaku Dari</Label>
            <Input
              type="date"
              value={form.effectiveFrom}
              onChange={(e) =>
                setForm({ ...form, effectiveFrom: e.target.value })
              }
            />
          </div>
          <div>
            <Label>Berlaku Sampai</Label>
            <Input
              type="date"
              value={form.effectiveTo}
              onChange={(e) =>
                setForm({ ...form, effectiveTo: e.target.value })
              }
            />
          </div>
          <div>
            <Label>Status</Label>
            <Select
              value={form.isActive ? "1" : "0"}
              onChange={(e) =>
                setForm({ ...form, isActive: e.target.value === "1" })
              }
            >
              <option value="1">Aktif</option>
              <option value="0">Nonaktif</option>
            </Select>
          </div>
          <div className="flex items-center gap-2 pt-5">
            <input
              id="useEgiAverageWeight"
              type="checkbox"
              className="h-4 w-4 accent-neutral-900"
              checked={form.useEgiAverageWeight}
              onChange={(e) =>
                setForm({ ...form, useEgiAverageWeight: e.target.checked })
              }
            />
            <Label htmlFor="useEgiAverageWeight" className="mb-0 cursor-pointer">
              Gunakan Rata-rata Tonase EGI (rute PTP)
            </Label>
          </div>

          {error && (
            <p className="sm:col-span-2 text-sm text-neutral-900">{error}</p>
          )}

          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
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
