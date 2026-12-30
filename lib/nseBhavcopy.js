// NSE publishes one CSV per trading day with OHLC, volume and delivery
// data for every listed security: sec_bhavdata_full_DDMMYYYY.csv
//
// This module fetches and parses that file, and walks backward day by
// day (skipping weekends and holidays automatically, since a holiday
// just 404s) to build up a short history for the whole exchange.

import { getHolidaySet } from "@/lib/marketCalendar";
import { loadSplitFactors, adjustDays } from "@/lib/corporateActions";

const BHAV_BASE = "https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_";
const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };

const isoOf = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

// "10-Nov-2026" → "2026-11-10"
function fileDate(s) {
  const m = String(s ?? "").trim().match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
  const mm = m && MONTHS[m[2].toUpperCase()];
  return mm ? `${m[3]}-${String(mm).padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
}

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

// NSE dates are IST calendar dates. The server this runs on (Vercel) uses
// UTC, which drifts from IST by 5.5 hours — right around midnight IST that
// mismatch flips which calendar day "now" resolves to. Compute "now" in
// IST explicitly rather than trusting the server's local timezone.
function nowIST() {
  return new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
}

function ddmmyyyy(date) {
  const d = String(date.getDate()).padStart(2, "0");
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const y = date.getFullYear();
  return `${d}${m}${y}`;
}

function isWeekend(date) {
  const day = date.getUTCDay();
  return day === 0 || day === 6;
}

function daysBetween(a, b) {
  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.round((a.getTime() - b.getTime()) / msPerDay);
}

// Very small CSV parser — good enough for NSE's simple comma-separated,
// no-embedded-commas bhavcopy format.
function parseCsv(text) {
  const lines = text.trim().split("\n");
  const headers = lines[0].split(",").map((h) => h.trim());
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    if (cells.length !== headers.length) continue;
    const row = {};
    headers.forEach((h, idx) => (row[h] = cells[idx]));
    rows.push(row);
  }
  return rows;
}

/**
 * Fetch and parse one day's bhavcopy. Returns null if unavailable
 * (holiday, weekend, or not yet published).
 */
async function fetchOneDay(date) {
  const dateStr = ddmmyyyy(date);
  const url = `${BHAV_BASE}${dateStr}.csv`;

  // Historical days never change, so cache them for a week. Anything from
  // the last 2 calendar days might still be freshly published or briefly
  // revised, so cache those for only 30 minutes. (Bug fix: this used to
  // compare against "today" specifically, but the caller never actually
  // requests today's date — it starts from yesterday — so that check was
  // always false and every day, including the newest one, got the 7-day
  // cache. That's why the app kept showing multi-day-old data.)
  const ageInDays = daysBetween(nowIST(), date);
  const isRecent = ageInDays <= 2;

  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "text/csv" },
      next: { revalidate: isRecent ? 1800 : 604800 },
    });
    if (!res.ok) return null;
    const text = await res.text();
    if (!text || text.startsWith("<")) return null; // NSE returns an HTML error page on miss

    const rows = parseCsv(text);
    // The file states its own trading date (DATE1). On a holiday NSE's
    // archive has been seen serving a file whose rows carry the previous
    // session's date — the "holiday shows yesterday's data" bug. Trust the
    // file's own date over the URL: if they disagree, there was no session
    // on the date asked for.
    const stated = fileDate(rows[0]?.DATE1);
    if (stated && stated !== isoOf(date)) return null;
    const bySymbol = new Map();
    for (const r of rows) {
      const series = r.SERIES;
      if (series !== "EQ" && series !== "BE") continue; // equity series only
      const symbol = r.SYMBOL;
      bySymbol.set(symbol, {
        symbol,
        series,
        // OHLC: previously only close/prevClose were kept, since the
        // delivery screens never needed the rest. The Chartink-style
        // screeners do (gap-ups compare open vs. previous close, pocket
        // pivots need intraday down-days and the daily low), and the
        // columns are already in the CSV, so parsing them costs nothing.
        open: parseFloat(r.OPEN_PRICE) || null,
        high: parseFloat(r.HIGH_PRICE) || null,
        low: parseFloat(r.LOW_PRICE) || null,
        close: parseFloat(r.CLOSE_PRICE) || null,
        prevClose: parseFloat(r.PREV_CLOSE) || null,
        volume: parseInt(r.TTL_TRD_QNTY, 10) || 0,
        deliveryQty: parseInt(r.DELIV_QTY, 10) || 0,
        deliveryPct: parseFloat(r.DELIV_PER) || null, // "-" for BE-series parses to NaN -> null via ||
        // Traded value for the day, in ₹ Lakhs, straight from NSE's own
        // TURNOVER_LACS column — not re-derived from volume × price, since
        // NSE's own figure already accounts for every individual trade's
        // price rather than just the day's close.
        turnoverLacs: parseFloat(r.TURNOVER_LACS) || null,
      });
    }
    return { date: isoOf(date), bySymbol };
  } catch {
    return null;
  }
}

/**
 * One session's bhavcopy by ISO date ("2026-11-13"), or null if NSE has no
 * file for it (holiday, not yet published). Used by lib/marketPanel.js to
 * build the long daily history the breadth, rotation and scorecard views
 * need.
 */
export async function getBhavcopyForDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return fetchOneDay(new Date(y, m - 1, d));
}

/**
 * Walk backward from yesterday (IST), collecting up to `count` trading days
 * of bhavcopy data. Skips weekends automatically; silently skips holidays
 * (a 404/HTML response). Gives up after `maxLookback` calendar days so a
 * sustained NSE outage can't hang the request forever.
 *
 * Prices and volumes come back split/bonus-adjusted (lib/corporateActions.js),
 * including PREV_CLOSE on an ex-date, which NSE leaves unadjusted.
 */
export async function getRecentBhavcopies(count = 31, maxLookback = 60) {
  const results = [];
  const cursor = nowIST();
  cursor.setHours(0, 0, 0, 0);
  // Start from *today*, not yesterday. NSE usually publishes the day's
  // file in the evening — if we never even try today's date, the app
  // structurally can't show today's data until the calendar rolls over
  // to tomorrow, no matter how late in the evening you check. During
  // market hours (before publication) today's fetch just 404s and we
  // fall through to yesterday, same as before — so this is safe either
  // way, it just stops missing the case where today's file IS ready.

  let scanned = 0;
  const CONCURRENCY = 5;
  const candidates = [];
  // NSE holidays are skipped outright (lib/marketCalendar.js), so a holiday
  // can never appear as a session even if a file exists for it.
  const holidays = await getHolidaySet().catch(() => new Set());

  while (candidates.length < count + 10 && scanned < maxLookback) {
    const d = new Date(cursor);
    d.setDate(d.getDate() - scanned);
    scanned++;
    if (isWeekend(d) || holidays.has(isoOf(d))) continue;
    candidates.push(d);
  }

  // Fetch in small batches so we don't fire 40+ requests at once.
  for (let i = 0; i < candidates.length && results.length < count; i += CONCURRENCY) {
    const batch = candidates.slice(i, i + CONCURRENCY);
    const fetched = await Promise.all(batch.map(fetchOneDay));
    for (const day of fetched) {
      if (day) results.push(day);
      if (results.length >= count) break;
    }
  }

  // Oldest first, so index 0 = furthest back, last = most recent.
  const sorted = results.sort((a, b) => (a.date < b.date ? -1 : 1));
  // Last line of defence: a "session" whose prices and volumes are a copy
  // of the session before it isn't a real session — drop it.
  const clean = sorted.filter((day, i) => i === 0 || !isCopyOf(day, sorted[i - 1]));
  const days = clean.slice(-count);
  return days.length ? adjustDays(days, await loadSplitFactors(days[days.length - 1].date)) : days;
}

function isCopyOf(day, prev) {
  let same = 0;
  let checked = 0;
  for (const [sym, r] of day.bySymbol) {
    const p = prev.bySymbol.get(sym);
    if (!p || !r.volume) continue;
    checked++;
    if (r.close === p.close && r.volume === p.volume) same++;
    if (checked >= 300) break;
  }
  return checked >= 50 && same / checked > 0.9;
}

/**
 * Fetch the first available bhavcopy at or before `targetDate`, walking
 * backward past weekends/holidays. Used by the IPO Base scan, which needs
 * a single snapshot of "which symbols existed 15 months ago" rather than a
 * continuous history — one file instead of ~300.
 */
export async function getBhavcopyNear(targetDate, maxSearchDays = 12) {
  const cursor = new Date(targetDate);
  cursor.setHours(0, 0, 0, 0);
  for (let i = 0; i < maxSearchDays; i++) {
    const d = new Date(cursor);
    d.setDate(d.getDate() - i);
    if (isWeekend(d)) continue;
    if ((await getHolidaySet().catch(() => new Set())).has(isoOf(d))) continue;
    const day = await fetchOneDay(d);
    if (day) return day;
  }
  return null;
}
