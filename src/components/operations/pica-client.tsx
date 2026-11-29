"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PicaStatus } from "@prisma/client";
import { Pencil, Plus, Trash2 } from "lucide-react";
import {
  createPicaItem,
  deletePicaItem,
  updatePicaItem,
  updatePicaStatus,
  type PicaInput,
} from "@/actions/pica";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { FormDialog } from "@/components/masters/form-dialog";
import { cn } from "@/lib/utils";

export type PicaRow = {
  id: string;
  picaNo: string;
  date: string;
  problem: string;
  identification: string;
  correctiveAction: string;
  issuedBy: string;
  pic: string;
  dueDate: string | null;
  status: PicaStatus;
};

const STATUS_STYLE: Record<PicaStatus, string> = {
  OPEN: "bg-red-100 text-red-800 border-red-200",
  MONITOR: "bg-amber-100 text-amber-800 border-amber-200",
  CLOSE: "bg-emerald-100 text-emerald-800 border-emerald-200",
};

const DEFAULT_ISSUERS = ["Produksi", "Plant", "HRGA / SHE"];

export function PicaClient({
  items,
  canWrite,
  today,
}: {
  items: PicaRow[];
  canWrite: boolean;
  today: string;
}) {
  const router = useRouter();
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [issuedByFilter, setIssuedByFilter] = useState<string>("ALL");
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const emptyForm = (): PicaInput => ({
    picaNo: `PICA-${today.replace(/-/g, "").slice(2)}-${String(items.length + 1).padStart(2, "0")}`,
    date: today,
    problem: "",
    identification: "",
    correctiveAction: "",
    issuedBy: "Produksi",
    pic: "",
    dueDate: "",
    status: PicaStatus.OPEN,
  });

  const [form, setForm] = useState<PicaInput>(emptyForm);

  const issuerOptions = useMemo(() => {
    const set = new Set(DEFAULT_ISSUERS);
    for (const it of items) {
      if (it.issuedBy) set.add(it.issuedBy);
    }
    return Array.from(set);
  }, [items]);

  const filtered = useMemo(() => {
    return items.filter((it) => {
      if (statusFilter !== "ALL" && it.status !== statusFilter) return false;
      if (issuedByFilter !== "ALL" && it.issuedBy !== issuedByFilter) return false;
      return true;
    });
  }, [items, statusFilter, issuedByFilter]);

  const counts = useMemo(() => {
    let openCount = 0;
    let monitorCount = 0;
    let closeCount = 0;
    for (const it of items) {
      if (it.status === PicaStatus.OPEN) openCount++;
      else if (it.status === PicaStatus.MONITOR) monitorCount++;
      else closeCount++;
    }
    return { total: items.length, openCount, monitorCount, closeCount };
  }, [items]);

  function openCreate() {
    setEditingId(null);
    setForm(emptyForm());
    setError(null);
    setOpen(true);
  }

  function openEdit(row: PicaRow) {
    setEditingId(row.id);
    setForm({
      picaNo: row.picaNo,
      date: row.date,
      problem: row.problem,
      identification: row.identification,
      correctiveAction: row.correctiveAction,
      issuedBy: row.issuedBy,
      pic: row.pic,
      dueDate: row.dueDate ?? "",
      status: row.status,
    });
    setError(null);
    setOpen(true);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = editingId
        ? await updatePicaItem(editingId, form)
        : await createPicaItem(form);
      if (!res.success) {
        setError(res.error);
        return;
      }
      setOpen(false);
      router.refresh();
    });
  }

  function handleQuickStatus(id: string, status: PicaStatus) {
    startTransition(async () => {
      const res = await updatePicaStatus(id, status);
      if (!res.success) alert(res.error);
      else router.refresh();
    });
  }

  function handleDelete(id: string, no: string) {
    if (!confirm(`Hapus PICA ${no}?`)) return;
    startTransition(async () => {
      const res = await deletePicaItem(id);
      if (!res.success) alert(res.error);
      else router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-neutral-900">PICA Tracker</h1>
          <p className="mt-1 text-sm text-neutral-500">
            Problem Identification &amp; Corrective Action (Produksi, Plant, HRGA / SHE)
          </p>
        </div>
        {canWrite && (
          <Button type="button" onClick={openCreate} disabled={pending}>
            <Plus className="mr-1.5 h-4 w-4" />
            Tambah PICA
          </Button>
        )}
      </header>

      <section className="grid gap-3 sm:grid-cols-4">
        <SummaryCard title="Total PICA" value={counts.total} />
        <SummaryCard title="Open" value={counts.openCount} />
        <SummaryCard title="Monitor" value={counts.monitorCount} />
        <SummaryCard title="Close" value={counts.closeCount} />
      </section>

      <div className="flex flex-wrap gap-3">
        <div className="min-w-[160px]">
          <Label>Status</Label>
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="ALL">Semua Status</option>
            <option value="OPEN">OPEN</option>
            <option value="MONITOR">MONITOR</option>
            <option value="CLOSE">CLOSE</option>
          </Select>
        </div>
        <div className="min-w-[180px]">
          <Label>Issued By</Label>
          <Select
            value={issuedByFilter}
            onChange={(e) => setIssuedByFilter(e.target.value)}
          >
            <option value="ALL">Semua Departemen</option>
            {issuerOptions.map((iss) => (
              <option key={iss} value={iss}>
                {iss}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <section className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
        <table className="w-full min-w-[1000px] text-left text-sm">
          <thead>
            <tr className="border-b border-neutral-200 text-xs uppercase tracking-wide text-neutral-500">
              <th className="px-3 py-2.5">No. PICA</th>
              <th className="px-3 py-2.5">Tanggal</th>
              <th className="px-3 py-2.5">Issued By</th>
              <th className="px-3 py-2.5">Problem &amp; Identifikasi</th>
              <th className="px-3 py-2.5">Corrective Action</th>
              <th className="px-3 py-2.5">PIC</th>
              <th className="px-3 py-2.5">Due Date</th>
              <th className="px-3 py-2.5">Status</th>
              {canWrite && <th className="px-3 py-2.5 text-right">Aksi</th>}
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td
                  colSpan={canWrite ? 9 : 8}
                  className="px-4 py-10 text-center text-neutral-400"
                >
                  Belum ada item PICA untuk filter ini.
                </td>
              </tr>
            ) : (
              filtered.map((row) => (
                <tr key={row.id} className="border-b border-neutral-100 hover:bg-neutral-50">
                  <td className="px-3 py-2.5 font-mono text-xs font-semibold">
                    {row.picaNo}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-xs">
                    {row.date}
                  </td>
                  <td className="px-3 py-2.5 text-xs">{row.issuedBy}</td>
                  <td className="max-w-[260px] px-3 py-2.5">
                    <p className="font-medium text-neutral-900">{row.problem}</p>
                    <p className="mt-0.5 text-xs text-neutral-500">
                      {row.identification}
                    </p>
                  </td>
                  <td className="max-w-[260px] px-3 py-2.5 text-xs text-neutral-700">
                    {row.correctiveAction}
                  </td>
                  <td className="px-3 py-2.5 text-xs font-medium">{row.pic}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-xs text-neutral-600">
                    {row.dueDate ?? "—"}
                  </td>
                  <td className="px-3 py-2.5">
                    {canWrite ? (
                      <Select
                        disabled={pending}
                        value={row.status}
                        onChange={(e) =>
                          handleQuickStatus(row.id, e.target.value as PicaStatus)
                        }
                        className={cn(
                          "h-7 w-28 border px-2 text-xs font-semibold",
                          STATUS_STYLE[row.status]
                        )}
                      >
                        <option value="OPEN">OPEN</option>
                        <option value="MONITOR">MONITOR</option>
                        <option value="CLOSE">CLOSE</option>
                      </Select>
                    ) : (
                      <span
                        className={cn(
                          "inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                          STATUS_STYLE[row.status]
                        )}
                      >
                        {row.status}
                      </span>
                    )}
                  </td>
                  {canWrite && (
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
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
                        onClick={() => handleDelete(row.id, row.picaNo)}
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
      </section>

      <FormDialog
        open={open}
        title={editingId ? `Edit PICA ${form.picaNo}` : "Tambah PICA"}
        onClose={() => setOpen(false)}
        wide
      >
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label>No. PICA</Label>
            <Input
              required
              value={form.picaNo}
              onChange={(e) => setForm({ ...form, picaNo: e.target.value })}
            />
          </div>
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
            <Label>Issued By</Label>
            <Input
              required
              list="pica-issuers"
              placeholder="Produksi / Plant / HRGA / SHE"
              value={form.issuedBy}
              onChange={(e) => setForm({ ...form, issuedBy: e.target.value })}
            />
            <datalist id="pica-issuers">
              {DEFAULT_ISSUERS.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
          </div>
          <div>
            <Label>PIC</Label>
            <Input
              required
              placeholder="Nama penanggung jawab"
              value={form.pic}
              onChange={(e) => setForm({ ...form, pic: e.target.value })}
            />
          </div>
          <div>
            <Label>Due Date</Label>
            <Input
              type="date"
              value={form.dueDate ?? ""}
              onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
            />
          </div>
          <div>
            <Label>Status</Label>
            <Select
              value={form.status}
              onChange={(e) =>
                setForm({ ...form, status: e.target.value as PicaStatus })
              }
            >
              <option value="OPEN">OPEN</option>
              <option value="MONITOR">MONITOR</option>
              <option value="CLOSE">CLOSE</option>
            </Select>
          </div>
          <div className="sm:col-span-2">
            <Label>Problem</Label>
            <Input
              required
              placeholder="Ringkasan masalah"
              value={form.problem}
              onChange={(e) => setForm({ ...form, problem: e.target.value })}
            />
          </div>
          <div className="sm:col-span-2">
            <Label>Identifikasi / Root Cause</Label>
            <Textarea
              required
              rows={2}
              value={form.identification}
              onChange={(e) =>
                setForm({ ...form, identification: e.target.value })
              }
            />
          </div>
          <div className="sm:col-span-2">
            <Label>Corrective Action</Label>
            <Textarea
              required
              rows={2}
              value={form.correctiveAction}
              onChange={(e) =>
                setForm({ ...form, correctiveAction: e.target.value })
              }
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

function SummaryCard({ title, value }: { title: string; value: number }) {
  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-4">
      <p className="text-[11px] font-medium uppercase tracking-wide text-neutral-500">
        {title}
      </p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-neutral-900">
        {value}
      </p>
    </div>
  );
}
