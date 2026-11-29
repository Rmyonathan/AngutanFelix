export type ParsedImportRow = {
  rowNumber: number;
  date: string;
  shift: string;
  unitNumber: string;
  driverName: string;
  routeCode: string;
  doNumber: string;
  grossWeight: string;
  tareWeight: string;
  netWeight: string;
  timeIn: string;
  timeOut: string;
};

const HEADER_ALIASES: Record<keyof Omit<ParsedImportRow, "rowNumber">, string[]> = {
  date: ["date", "tanggal", "tgl"],
  shift: ["shift"],
  unitNumber: ["unit", "nolambung", "no_lambung", "unitnumber", "unit_number", "lambung"],
  driverName: ["driver", "supir", "namadriver", "drivername", "nama_driver"],
  routeCode: ["route", "rute", "koderute", "routecode", "route_code", "kode_rute"],
  doNumber: ["donumber", "do_number", "nodo", "no_do", "nomordo", "ticket", "ticketnumber", "nomortiket", "no_tiket"],
  grossWeight: ["bruto", "gross", "grossweight", "gross_weight", "beratbruto"],
  tareWeight: ["tara", "tare", "tareweight", "tare_weight", "berattara"],
  netWeight: ["netto", "net", "netweight", "net_weight", "tonase", "beratnetto"],
  timeIn: ["timein", "time_in", "jammasuk", "jam_masuk", "masuk", "in"],
  timeOut: ["timeout", "time_out", "jamkeluar", "jam_keluar", "keluar", "out"],
};

const FIXED_COLUMN_ORDER: (keyof Omit<ParsedImportRow, "rowNumber">)[] = [
  "date",
  "shift",
  "unitNumber",
  "driverName",
  "routeCode",
  "doNumber",
  "grossWeight",
  "tareWeight",
  "netWeight",
  "timeIn",
  "timeOut",
];

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0) ?? "";
  const tabs = (firstLine.match(/\t/g) ?? []).length;
  const semis = (firstLine.match(/;/g) ?? []).length;
  const commas = (firstLine.match(/,/g) ?? []).length;
  if (tabs >= semis && tabs >= commas && tabs > 0) return "\t";
  if (semis > commas) return ";";
  return ",";
}

function splitDelimitedLines(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(cell.trim());
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
      cell = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
      row.push(cell.trim());
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }

  row.push(cell.trim());
  if (row.some((c) => c !== "")) rows.push(row);
  return rows;
}

/** Normalize DD/MM/YYYY, DD-MM-YYYY, or YYYY-MM-DD to YYYY-MM-DD when possible. */
export function normalizeImportDate(raw: string): string {
  const v = raw.trim();
  if (!v) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const slash = v.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (slash) {
    const a = Number(slash[1]);
    const b = Number(slash[2]);
    const y = slash[3];
    // Assume DD/MM/YYYY unless middle > 12 (MM/DD/YYYY)
    const day = b > 12 ? b : a;
    const month = b > 12 ? a : b;
    return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  return v;
}

/** Parse number string supporting both "50.25" and "50,25" / "1.250,50". */
export function parseImportNumber(raw: string | number | null | undefined): number | null {
  if (raw == null) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const s = raw.trim();
  if (!s) return null;
  const cleaned = s.replace(/\s+/g, "");
  let normalized = cleaned;
  if (cleaned.includes(",") && cleaned.includes(".")) {
    // 1.250,50 -> 1250.50 ; 1,250.50 -> 1250.50
    normalized =
      cleaned.lastIndexOf(",") > cleaned.lastIndexOf(".")
        ? cleaned.replace(/\./g, "").replace(",", ".")
        : cleaned.replace(/,/g, "");
  } else if (cleaned.includes(",")) {
    normalized = cleaned.replace(",", ".");
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

export function parseImportText(text: string): ParsedImportRow[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  const delimiter = detectDelimiter(trimmed);
  const matrix = splitDelimitedLines(trimmed, delimiter);
  if (matrix.length === 0) return [];

  const firstNormalized = matrix[0].map(normalizeHeader);
  const colMap = new Map<number, keyof Omit<ParsedImportRow, "rowNumber">>();

  firstNormalized.forEach((h, idx) => {
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.some((a) => normalizeHeader(a) === h)) {
        colMap.set(idx, field as keyof Omit<ParsedImportRow, "rowNumber">);
        break;
      }
    }
  });

  const hasHeader = colMap.size >= 3;
  const startIdx = hasHeader ? 1 : 0;

  const result: ParsedImportRow[] = [];
  for (let r = startIdx; r < matrix.length; r++) {
    const cells = matrix[r];
    const row: ParsedImportRow = {
      rowNumber: r + 1,
      date: "",
      shift: "",
      unitNumber: "",
      driverName: "",
      routeCode: "",
      doNumber: "",
      grossWeight: "",
      tareWeight: "",
      netWeight: "",
      timeIn: "",
      timeOut: "",
    };

    if (hasHeader) {
      colMap.forEach((field, idx) => {
        row[field] = (cells[idx] ?? "").trim();
      });
    } else {
      FIXED_COLUMN_ORDER.forEach((field, idx) => {
        row[field] = (cells[idx] ?? "").trim();
      });
    }

    row.date = normalizeImportDate(row.date);
    result.push(row);
  }

  return result;
}
