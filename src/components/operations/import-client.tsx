"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import {
  commitImportRows,
  validateImportRows,
  type ValidatedImportRow,
} from "@/actions/operations/import-do";
import {
  parseImportText,
  type ParsedImportRow,
} from "@/lib/operations/import-parser";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { cn, formatNumber, formatRupiah } from "@/lib/utils";

type UnitOption = {
  id: string;
  unitNumber: string;
  egiCode: string | null;
  defaultAverageTon: number | null;
};

type DriverOption = {
  id: string;
  name: string;
  driverId: string;
};

type RouteOption = {
  id: string;
  code: string;
  name: string;
  distanceKm: number;
  ratePerTon: number;
  useEgiAverageWeight: boolean;
};

export function ImportClient({
  units,
  drivers,
  routes,
}: {
  units: UnitOption[];
  drivers: DriverOption[];
  routes: RouteOption[];
}) {
  const [pasteText, setPasteText] = useState("");
  const [rows, setRows] = useState<ValidatedImportRow[]>([]);
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const stats = useMemo(() => {
    const active = rows.filter((r) => !r.skip);
    const valid = active.filter((r) => r.status === "valid").length;
    const flagged = active.filter((r) => r.status === "flagged").length;
    const skipped = rows.length - active.length;
    const egiEstimated = active.filter((r) => r.isEgiEstimated).length;
    return { total: rows.length, valid, flagged, skipped, egiEstimated };
  }, [rows]);

  function runValidation(parsed: ParsedImportRow[]) {
    if (parsed.length === 0) {
      setError("Tidak ada baris data yang terbaca. Periksa format CSV/Excel.");
      return;
    }
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const res = await validateImportRows(parsed);
      if (!res.success) {
        setError(res.error);
        return;
      }
      setRows(res.data.rows);
    });
  }

  function handleParsePaste() {
    const parsed = parseImportText(pasteText);
    runValidation(parsed);
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const ext = file.name.split(".").pop()?.toLowerCase();
    if (ext === "xlsx" || ext === "xls") {
      setError(
        "File .xlsx/.xls biner belum didukung langsung — silakan copy-paste baris dari Excel ke kotak di bawah, atau Save As .csv lalu upload."
      );
      return;
    }

    const text = await file.text();
    setPasteText(text);
    const parsed = parseImportText(text);
    runValidation(parsed);
  }

  function updateCell(
    idx: number,
    patch: Partial<ValidatedImportRow>
  ) {
    setRows((prev) =>
      prev.map((r, i) => (i === idx ? { ...r, ...patch } : r))
    );
  }

  function revalidateGrid() {
    const asParsed: ParsedImportRow[] = rows.map((r) => ({
      rowNumber: r.rowNumber,
      date: r.date,
      shift: r.shift,
      unitNumber: r.unitNumber,
      driverName: r.driverName,
      routeCode: r.routeCode,
      doNumber: r.doNumber,
      grossWeight: r.grossWeight,
      tareWeight: r.tareWeight,
      netWeight: r.netWeight,
      timeIn: r.timeIn,
      timeOut: r.timeOut,
    }));
    const skipSet = new Set(rows.filter((r) => r.skip).map((r) => r.rowNumber));
    setError(null);
    startTransition(async () => {
      const res = await validateImportRows(asParsed);
      if (!res.success) {
        setError(res.error);
        return;
      }
      setRows(
        res.data.rows.map((r) => ({
          ...r,
          skip: skipSet.has(r.rowNumber),
        }))
      );
    });
  }

  function skipAllFlagged() {
    setRows((prev) =>
      prev.map((r) => (r.status === "flagged" ? { ...r, skip: true } : r))
    );
  }

  function handleCommit() {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const res = await commitImportRows(rows);
      if (!res.success) {
        setError(res.error);
        return;
      }
      setNotice(
        `Berhasil menyimpan ${res.data.importedCount} DO (${res.data.skippedCount} baris dilewati).`
      );
      setRows([]);
      setPasteText("");
    });
  }

  function downloadSampleCsv() {
    const unit = units[0]?.unitNumber ?? "DT-01";
    const driver = drivers[0]?.name ?? "Budi Santoso";
    const today = new Date().toISOString().slice(0, 10);
    const header =
      "Date,Shift,Unit,Driver,Route,DO Number,Bruto,Tara,Netto,Time In,Time Out";
    const sampleRows = Array.from({ length: 20 }, (_, i) => {
      const idx = String(i + 1).padStart(3, "0");
      const isPtp = i >= 10;
      const route = isPtp ? "PTP" : "PTR";
      const shift = i % 2 === 0 ? "DAY" : "NIGHT";
      const bruto = isPtp ? "" : "72.5";
      const tara = isPtp ? "" : "22.1";
      const netto = isPtp ? "" : "50.4";
      return `${today},${shift},${unit},${driver},${route},DO-PKP-${today.replace(/-/g, "")}-${idx},${bruto},${tara},${netto},08:00,09:30`;
    });
    const csv = [header, ...sampleRows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `template-import-ritase-${today}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const visibleRows = flaggedOnly
    ? rows.filter((r) => r.status === "flagged")
    : rows;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-neutral-900">
            Import Ritase (MoCo Bulk Input)
          </h1>
          <p className="mt-1 text-sm text-neutral-500">
            Upload CSV timbangan atau copy-paste langsung dari Excel. Rute PTP otomatis
            menghitung tonase dari rata-rata EGI.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={downloadSampleCsv}
          >
            <Download className="mr-1.5 h-4 w-4" />
            Template CSV (20 baris)
          </Button>
          <Link
            href="/operations/trips"
            className="inline-flex h-9 items-center rounded-md border border-neutral-300 bg-white px-3 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
          >
            Lihat Data DO
          </Link>
        </div>
      </header>

      <section className="grid gap-4 rounded-xl border border-neutral-200 bg-white p-4 lg:grid-cols-3">
        <div className="space-y-2">
          <p className="text-sm font-semibold text-neutral-900">
            1. Upload File CSV / TSV
          </p>
          <p className="text-xs text-neutral-500">
            Kolom: Date, Shift, Unit, Driver, Route (PTR/RTP/PTP), DO Number, Bruto,
            Tara, Netto, Time In, Time Out.
          </p>
          <label className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-neutral-300 bg-neutral-50 px-4 py-6 text-center hover:border-neutral-400">
            <FileSpreadsheet className="mb-2 h-6 w-6 text-neutral-500" />
            <span className="text-xs font-medium text-neutral-700">
              Pilih file .csv / .tsv
            </span>
            <input
              type="file"
              accept=".csv,.tsv,.txt,.xlsx,.xls"
              className="hidden"
              onChange={handleFileChange}
            />
          </label>
        </div>

        <div className="space-y-2 lg:col-span-2">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-neutral-900">
              2. Atau Paste Langsung dari Excel
            </p>
            {pasteText && (
              <button
                type="button"
                className="text-xs text-neutral-500 hover:text-neutral-900"
                onClick={() => {
                  setPasteText("");
                  setRows([]);
                }}
              >
                Bersihkan
              </button>
            )}
          </div>
          <Textarea
            rows={5}
            className="font-mono text-xs"
            placeholder="Copy baris dari Excel (termasuk header atau tanpa header) lalu Ctrl+V di sini…"
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
          />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleParsePaste}
              disabled={pending || !pasteText.trim()}
            >
              <Upload className="mr-1.5 h-4 w-4" />
              {pending ? "Memvalidasi…" : "Proses & Validasi"}
            </Button>
          </div>
        </div>
      </section>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {notice && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4" />
            {notice}
          </span>
          <Link href="/operations/trips" className="font-semibold underline">
            Buka Data DO →
          </Link>
        </div>
      )}

      {rows.length > 0 && (
        <section className="space-y-3">
          {/* Pre-save validation banner */}
          <div
            className={cn(
              "flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3",
              stats.flagged > 0
                ? "border-amber-300 bg-amber-50"
                : "border-emerald-200 bg-emerald-50"
            )}
          >
            <div className="flex flex-wrap items-center gap-3 text-sm">
              {stats.flagged > 0 ? (
                <AlertTriangle className="h-5 w-5 text-amber-700" />
              ) : (
                <CheckCircle2 className="h-5 w-5 text-emerald-700" />
              )}
              <span>
                <strong>{stats.total}</strong> baris ·{" "}
                <strong className="text-emerald-700">{stats.valid}</strong> valid ·{" "}
                <strong className={stats.flagged > 0 ? "text-amber-800" : ""}>
                  {stats.flagged}
                </strong>{" "}
                bermasalah · <strong>{stats.skipped}</strong> dilewati ·{" "}
                <strong>{stats.egiEstimated}</strong> estimasi EGI
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {stats.flagged > 0 && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setFlaggedOnly((v) => !v)}
                  >
                    {flaggedOnly ? "Tampilkan Semua" : "Filter Bermasalah"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={skipAllFlagged}
                  >
                    Lewati Semua Bermasalah
                  </Button>
                </>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={revalidateGrid}
                disabled={pending}
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                Validasi Ulang
              </Button>
              <Button
                type="button"
                onClick={handleCommit}
                disabled={pending || stats.valid === 0 || stats.flagged > 0}
              >
                {pending
                  ? "Menyimpan…"
                  : `Simpan ${stats.valid} DO Valid`}
              </Button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
            <table className="w-full min-w-[1280px] text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 uppercase tracking-wide text-neutral-500">
                  <th className="px-2 py-2">#</th>
                  <th className="px-2 py-2">Skip</th>
                  <th className="px-2 py-2">Tanggal</th>
                  <th className="px-2 py-2">Shift</th>
                  <th className="px-2 py-2">Unit</th>
                  <th className="px-2 py-2">Driver</th>
                  <th className="px-2 py-2">Rute</th>
                  <th className="px-2 py-2">No. DO</th>
                  <th className="px-2 py-2">Bruto</th>
                  <th className="px-2 py-2">Tara</th>
                  <th className="px-2 py-2">Netto</th>
                  <th className="px-2 py-2">In / Out</th>
                  <th className="px-2 py-2">Auto</th>
                  <th className="px-2 py-2">Status / Validasi</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => {
                  const idx = rows.indexOf(row);
                  return (
                    <tr
                      key={`${row.rowNumber}-${idx}`}
                      className={cn(
                        "border-b border-neutral-100",
                        row.skip && "bg-neutral-50 opacity-50",
                        !row.skip && row.status === "flagged" && "bg-amber-50/60"
                      )}
                    >
                      <td className="px-2 py-2 font-mono text-neutral-500">
                        {row.rowNumber}
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-neutral-900"
                          checked={row.skip}
                          onChange={(e) =>
                            updateCell(idx, { skip: e.target.checked })
                          }
                        />
                      </td>
                      <td className="px-2 py-2">
                        <Input
                          type="date"
                          className="h-7 w-32 px-1.5 text-xs"
                          value={row.date}
                          onChange={(e) =>
                            updateCell(idx, { date: e.target.value })
                          }
                        />
                      </td>
                      <td className="px-2 py-2">
                        <Select
                          className="h-7 w-24 px-1.5 text-xs"
                          value={row.shift.toUpperCase()}
                          onChange={(e) =>
                            updateCell(idx, { shift: e.target.value })
                          }
                        >
                          <option value="">—</option>
                          <option value="DAY">DAY</option>
                          <option value="NIGHT">NIGHT</option>
                        </Select>
                      </td>
                      <td className="px-2 py-2">
                        <Select
                          className="h-7 w-28 px-1.5 text-xs"
                          value={row.unitNumber}
                          onChange={(e) =>
                            updateCell(idx, { unitNumber: e.target.value })
                          }
                        >
                          {!units.some(
                            (u) =>
                              u.unitNumber.toLowerCase() ===
                              row.unitNumber.toLowerCase()
                          ) && (
                            <option value={row.unitNumber}>
                              {row.unitNumber || "—"}
                            </option>
                          )}
                          {units.map((u) => (
                            <option key={u.id} value={u.unitNumber}>
                              {u.unitNumber}
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="px-2 py-2">
                        <Select
                          className="h-7 w-36 px-1.5 text-xs"
                          value={row.driverName}
                          onChange={(e) =>
                            updateCell(idx, { driverName: e.target.value })
                          }
                        >
                          {!drivers.some(
                            (d) =>
                              d.name.toLowerCase() ===
                                row.driverName.toLowerCase() ||
                              d.driverId.toLowerCase() ===
                                row.driverName.toLowerCase()
                          ) && (
                            <option value={row.driverName}>
                              {row.driverName || "—"}
                            </option>
                          )}
                          {drivers.map((d) => (
                            <option key={d.id} value={d.name}>
                              {d.name}
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="px-2 py-2">
                        <Select
                          className="h-7 w-24 px-1.5 text-xs"
                          value={row.routeCode.toUpperCase()}
                          onChange={(e) =>
                            updateCell(idx, { routeCode: e.target.value })
                          }
                        >
                          {!routes.some(
                            (rt) =>
                              rt.code.toLowerCase() ===
                              row.routeCode.toLowerCase()
                          ) && (
                            <option value={row.routeCode}>
                              {row.routeCode || "—"}
                            </option>
                          )}
                          {routes.map((rt) => (
                            <option key={rt.id} value={rt.code}>
                              {rt.code}
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="px-2 py-2">
                        <Input
                          className="h-7 w-36 px-1.5 text-xs font-mono"
                          value={row.doNumber}
                          onChange={(e) =>
                            updateCell(idx, { doNumber: e.target.value })
                          }
                        />
                      </td>
                      <td className="px-2 py-2">
                        <Input
                          className="h-7 w-16 px-1.5 text-xs tabular-nums"
                          value={row.grossWeight}
                          onChange={(e) =>
                            updateCell(idx, { grossWeight: e.target.value })
                          }
                        />
                      </td>
                      <td className="px-2 py-2">
                        <Input
                          className="h-7 w-16 px-1.5 text-xs tabular-nums"
                          value={row.tareWeight}
                          onChange={(e) =>
                            updateCell(idx, { tareWeight: e.target.value })
                          }
                        />
                      </td>
                      <td className="px-2 py-2">
                        <Input
                          className="h-7 w-16 px-1.5 text-xs tabular-nums font-semibold"
                          value={row.netWeight}
                          onChange={(e) =>
                            updateCell(idx, { netWeight: e.target.value })
                          }
                        />
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex gap-1">
                          <Input
                            className="h-7 w-16 px-1 text-xs"
                            placeholder="In"
                            value={row.timeIn}
                            onChange={(e) =>
                              updateCell(idx, { timeIn: e.target.value })
                            }
                          />
                          <Input
                            className="h-7 w-16 px-1 text-xs"
                            placeholder="Out"
                            value={row.timeOut}
                            onChange={(e) =>
                              updateCell(idx, { timeOut: e.target.value })
                            }
                          />
                        </div>
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap text-[11px] text-neutral-600">
                        <div>{formatNumber(row.distanceKm, 0)} km</div>
                        <div>
                          {row.ratePerTon > 0 ? formatRupiah(row.ratePerTon) : "—"}
                        </div>
                        {row.isEgiEstimated && (
                          <span
                            title={row.egiEstimateSource ?? "Estimasi EGI"}
                            className="inline-block rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700"
                          >
                            EGI Est.
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-2">
                        {row.status === "valid" ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                            Valid
                          </span>
                        ) : (
                          <div className="space-y-0.5">
                            {row.issues.map((msg, mIdx) => (
                              <span
                                key={mIdx}
                                className="block rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-900"
                              >
                                {msg}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-2">
                        <button
                          type="button"
                          title="Hapus baris"
                          className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-900"
                          onClick={() =>
                            setRows((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
