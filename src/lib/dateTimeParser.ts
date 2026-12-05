/**
 * Parser & validator tanggal/jam berbahasa Indonesia dan Jawa untuk NotaRasa.
 *
 * Mendukung format ISO ("2026-12-06"), relatif ("hari ini", "besok", "lusa", "kemarin"),
 * nama hari ("Sabtu", "Minggu depan"), tanggal singkat ("tgl 6", "6 Des"),
 * serta jam Jawa/Indonesia ("jam 9 isuk", "jam 8 esuk", "jam 2 siang", "09.00 WIB").
 *
 * Seluruh perbandingan tanggal berjalan dalam kalender WIB (UTC+7).
 */

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

const MONTHS_ID: Readonly<Record<string, number>> = {
  jan: 1,
  januari: 1,
  feb: 2,
  februari: 2,
  mar: 3,
  maret: 3,
  apr: 4,
  april: 4,
  mei: 5,
  jun: 6,
  juni: 6,
  jul: 7,
  juli: 7,
  agu: 8,
  agustus: 8,
  ags: 8,
  sep: 9,
  september: 9,
  okt: 10,
  oktober: 10,
  nov: 11,
  november: 11,
  des: 12,
  desember: 12,
};

const WEEKDAYS_ID: Readonly<Record<string, number>> = {
  minggu: 0,
  ahad: 0,
  senin: 1,
  selasa: 2,
  rabu: 3,
  kamis: 4,
  jumat: 5,
  "jum'at": 5,
  sabtu: 6,
};

const HARI_LABELS = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const BULAN_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

function getWibCalendarParts(now: Date = new Date()): {
  year: number;
  month: number;
  day: number;
  weekday: number;
} {
  const wib = new Date(now.getTime() + WIB_OFFSET_MS);
  return {
    year: wib.getUTCFullYear(),
    month: wib.getUTCMonth() + 1,
    day: wib.getUTCDate(),
    weekday: wib.getUTCDay(),
  };
}

function toIsoDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function addDaysIso(baseIso: string, deltaDays: number): string {
  const [y, m, d] = baseIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(
    dt.getUTCDate(),
  ).padStart(2, "0")}`;
}

export function getTodayIsoWib(now: Date = new Date()): string {
  const { year, month, day } = getWibCalendarParts(now);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function formatIsoDateId(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return iso;
  const [, y, mo, d] = m;
  const dt = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  return `${HARI_LABELS[dt.getUTCDay()]}, ${Number(d)} ${BULAN_LABELS[Number(mo) - 1]} ${y}`;
}

export type DateValidationResult =
  | { ok: true; iso: string; formatted: string }
  | {
      ok: false;
      reason: "EMPTY" | "INVALID" | "PAST_DATE";
      iso: string | null;
      message: string;
    };

/** Parse ekspresi tanggal ("2026-12-06", "besok", "Sabtu", "tgl 6", "6 Des") ke ISO YYYY-MM-DD. */
export function parseDeliveryDateInput(
  raw: string,
  now: Date = new Date(),
): string | null {
  const text = raw.trim().toLowerCase();
  if (!text) {
    return null;
  }

  const todayParts = getWibCalendarParts(now);
  const todayIso = getTodayIsoWib(now);

  // 1. ISO YYYY-MM-DD
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (isoMatch) {
    return toIsoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  // 2. DD/MM/YYYY atau DD-MM-YYYY
  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  if (dmyMatch) {
    return toIsoDate(Number(dmyMatch[3]), Number(dmyMatch[2]), Number(dmyMatch[1]));
  }

  // 3. Kata kunci relatif
  if (/\b(hari\s+ini|saiki|dina\s+iki)\b/.test(text)) {
    return todayIso;
  }
  if (/\b(besok|sesuk|mbenjang|bsk)\b/.test(text)) {
    return addDaysIso(todayIso, 1);
  }
  if (/\b(lusa)\b/.test(text)) {
    return addDaysIso(todayIso, 2);
  }
  if (/\b(kemarin|wingi)\b/.test(text)) {
    return addDaysIso(todayIso, -1);
  }

  // 4. Nama hari ("Sabtu", "Minggu depan", "Jumat besok")
  const weekdayMatch =
    /\b(minggu|ahad|senin|selasa|rabu|kamis|jumat|jum'at|sabtu)\b(?:\s+(depan|ngarep))?/.exec(
      text,
    );
  if (weekdayMatch) {
    const targetDay = WEEKDAYS_ID[weekdayMatch[1]];
    const hasDepan = Boolean(weekdayMatch[2]);
    let delta = (targetDay - todayParts.weekday + 7) % 7;
    if (delta === 0) {
      delta = 7;
    } else if (hasDepan && delta <= 2) {
      delta += 7;
    }
    return addDaysIso(todayIso, delta);
  }

  // 5. Tanggal + bulan teks ("6 Des", "6 Desember 2026", "tgl 6 Des")
  const dayMonthMatch =
    /(?:tgl|tanggal)?\s*(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?/i.exec(text);
  if (dayMonthMatch) {
    const monthNum = MONTHS_ID[dayMonthMatch[2].toLowerCase()];
    if (monthNum) {
      const yearNum = dayMonthMatch[3] ? Number(dayMonthMatch[3]) : todayParts.year;
      return toIsoDate(yearNum, monthNum, Number(dayMonthMatch[1]));
    }
  }

  // 6. Hanya "tgl 6" atau "tanggal 6" (tanpa bulan)
  const tglOnlyMatch = /^(?:tgl|tanggal)\s*(\d{1,2})$/.exec(text);
  if (tglOnlyMatch) {
    const dayNum = Number(tglOnlyMatch[1]);
    if (dayNum < 1 || dayNum > 31) {
      return null;
    }
    // Jika tanggal tersebut masih di bulan ini & belum lewat, pakai bulan ini;
    // jika sudah lewat di bulan ini, coba bulan berikutnya agar "tgl 6" di akhir bulan tetap valid.
    if (dayNum >= todayParts.day) {
      const candidate = toIsoDate(todayParts.year, todayParts.month, dayNum);
      if (candidate) return candidate;
    }
    const nextMonth = todayParts.month === 12 ? 1 : todayParts.month + 1;
    const nextYear = todayParts.month === 12 ? todayParts.year + 1 : todayParts.year;
    return toIsoDate(nextYear, nextMonth, dayNum);
  }

  return null;
}

/** Validasi tanggal kirim: harus valid dan TIDAK boleh sebelum hari ini (WIB). */
export function validateDeliveryDate(
  raw: string,
  now: Date = new Date(),
): DateValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      reason: "EMPTY",
      iso: null,
      message: "Tanggal kirim wajib diisi (misal 2026-12-06, besok, Sabtu, atau tgl 6).",
    };
  }

  const parsedIso = parseDeliveryDateInput(trimmed, now);
  if (!parsedIso) {
    return {
      ok: false,
      reason: "INVALID",
      iso: null,
      message:
        'Format tanggal tidak dikenali. Gunakan YYYY-MM-DD, "besok", "Sabtu", atau "tgl 6".',
    };
  }

  const todayIso = getTodayIsoWib(now);
  if (parsedIso < todayIso) {
    return {
      ok: false,
      reason: "PAST_DATE",
      iso: parsedIso,
      message: `Tanggal kirim (${formatIsoDateId(parsedIso)}) sudah lewat dari hari ini (${formatIsoDateId(todayIso)}). Pilih tanggal hari ini atau mendatang.`,
    };
  }

  return {
    ok: true,
    iso: parsedIso,
    formatted: formatIsoDateId(parsedIso),
  };
}

export type TimeValidationResult =
  | { ok: true; formatted: string }
  | { ok: false; message: string };

/** Parse jam Indonesia/Jawa ("jam 9 isuk", "jam 2 siang", "09.00 WIB", "14:30") -> "HH.MM WIB". */
export function parseDeliveryTimeInput(raw: string): string | null {
  const text = raw.trim().toLowerCase();
  if (!text) {
    return null;
  }

  // Format eksplisit HH:MM atau HH.MM (opsional WIB/WITA/WIT)
  const explicitMatch = /^(\d{1,2})[:.](\d{2})(?:\s*(wib|wita|wit))?$/.exec(text);
  if (explicitMatch) {
    const hour = Number(explicitMatch[1]);
    const minute = Number(explicitMatch[2]);
    if (hour > 23 || minute > 59) return null;
    const zone = (explicitMatch[3] ?? "wib").toUpperCase();
    return `${String(hour).padStart(2, "0")}.${String(minute).padStart(2, "0")} ${zone}`;
  }

  // Format bahasa sehari-hari: wajib diawali jam/pukul/pkl atau punya periode waktu/WIB
  const spokenMatch =
    /^(?:(jam|pukul|pkl)\s*)?(\d{1,2})(?:[:.](\d{2}))?(?:\s*(isuk|esuk|pagi|siang|awan|sore|malam|bengi|wengi))?(?:\s*(wib))?$/.exec(
      text,
    );
  if (!spokenMatch || !spokenMatch[2]) {
    return null;
  }

  const hasPrefix = Boolean(spokenMatch[1]);
  const hasMinutes = Boolean(spokenMatch[3]);
  const period = spokenMatch[4];
  const hasZone = Boolean(spokenMatch[5]);
  if (!hasPrefix && !hasMinutes && !period && !hasZone) {
    return null;
  }

  let hour = Number(spokenMatch[2]);
  const minute = spokenMatch[3] ? Number(spokenMatch[3]) : 0;

  if (hour > 23 || minute > 59) {
    return null;
  }

  if (period === "siang" || period === "awan") {
    if (hour >= 1 && hour <= 6) hour += 12;
  } else if (period === "sore") {
    if (hour >= 1 && hour <= 7) hour += 12;
  } else if (period === "malam" || period === "bengi" || period === "wengi") {
    if (hour === 12) hour = 0;
    else if (hour >= 1 && hour <= 11) hour += 12;
  }

  return `${String(hour).padStart(2, "0")}.${String(minute).padStart(2, "0")} WIB`;
}

export function validateDeliveryTime(raw: string): TimeValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      message: 'Jam kirim wajib diisi (misal "09.00 WIB" atau "jam 9 isuk").',
    };
  }
  const formatted = parseDeliveryTimeInput(trimmed);
  if (!formatted) {
    return {
      ok: false,
      message: 'Format jam tidak dikenali. Contoh valid: "09.00 WIB" atau "jam 9 isuk".',
    };
  }
  return { ok: true, formatted };
}

/** Ekstrak petunjuk tanggal & jam awal dari teks chat bebas (untuk mode manual fallback). */
export function extractDateTimeHintsFromChat(
  rawChat: string,
  now: Date = new Date(),
): { deliveryDate: string; deliveryTime: string } {
  const normalized = rawChat.toLowerCase();

  let deliveryDate = "";
  const datePatterns = [
    /\b\d{4}-\d{1,2}-\d{1,2}\b/,
    /\b\d{1,2}[/-]\d{1,2}[/-]\d{4}\b/,
    /\b(?:hari\s+ini|besok|sesuk|lusa|kemarin)\b/,
    /\b(?:minggu|ahad|senin|selasa|rabu|kamis|jumat|jum'at|sabtu)(?:\s+(?:depan|ngarep))?\b/,
    /\b(?:tgl|tanggal)\s*\d{1,2}(?:\s+(?:januari|jan|februari|feb|maret|mar|april|apr|mei|juni|jun|juli|jul|agustus|agu|ags|september|sep|oktober|okt|november|nov|desember|des)(?:\s+\d{4})?)?\b/,
  ];
  for (const regex of datePatterns) {
    const match = regex.exec(normalized);
    if (match) {
      const parsed = parseDeliveryDateInput(match[0], now);
      if (parsed) {
        deliveryDate = parsed;
        break;
      }
    }
  }

  let deliveryTime = "";
  const timeMatch =
    /(?:jam|pukul|pkl)\s*\d{1,2}(?:[:.]\d{2})?(?:\s*(?:isuk|esuk|pagi|siang|awan|sore|malam|bengi|wengi))?(?:\s*wib)?|\b\d{1,2}[:.]\d{2}\s*(?:wib|wita|wit)?\b/.exec(
      normalized,
    );
  if (timeMatch) {
    const parsedTime = parseDeliveryTimeInput(timeMatch[0]);
    if (parsedTime) {
      deliveryTime = parsedTime;
    }
  }

  return { deliveryDate, deliveryTime };
}
