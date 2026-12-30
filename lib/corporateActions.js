// Splits and bonuses, from NSE's own corporate-action list.
//
// NSE's daily bhavcopy does NOT adjust PREV_CLOSE on an ex-date: the day a
// share splits 1:2, PREV_CLOSE is still the full pre-split close. So a split
// can't be spotted from the bhavcopy alone, and used raw it reads as a 50%
// crash (and as a volume spike, since twice as many shares trade).
//
// The ratios come from the "bc" file inside NSE's daily PR zip, which lists
// each corporate action a few days before its ex-date. One small zip is read
// per session, once; the ratios are then kept in Redis. History up to
// SEED_THROUGH ships with the app (lib/corporateActionsSeed.js), so nothing
// old has to be downloaded.
//
// Only splits and bonuses are handled. Dividends, rights and demergers are
// left alone.

import zlib from "node:zlib";
import { kv } from "@/lib/kv";
import { BROWSER_UA } from "@/lib/browserUA";
import { SEED_THROUGH, SEED_FACTORS } from "@/lib/corporateActionsSeed";

const KEY = "corp-actions:v1";
const PR_BASE = "https://nsearchives.nseindia.com/archives/equities/bhavcopy/pr/PR";
const TIMEOUT_MS = 8000;
const CONCURRENCY = 4;
const MAX_FILES = 12; // per run; a longer gap is caught up over the next runs
const MEMO_MS = 30 * 60 * 1000;
// A listed action is applied only if the price really moved by about its
// ratio. Guards against actions that were cancelled or moved to another date.
const RATIO_TOLERANCE = 0.3;

// ── reading NSE's file ──────────────────────────────────────────────────
/** Price multiplier for a PURPOSE text ("BONUS 1:1" → 0.5), by kind, or null. */
export function parsePurpose(purpose) {
  const p = String(purpose ?? "").toUpperCase();
  if (p.includes("NCRPS")) return null; // bonus preference shares: share price unaffected
  const out = {};
  const split = p.match(/SPL?I?T.*?R[SE]\.?\s*(\d+(?:\.\d+)?).*?TO\s*(?:R[SE]\.?)?\s*(\d+(?:\.\d+)?)/);
  if (split && +split[1] > 0 && +split[2] > 0 && +split[1] !== +split[2]) out.split = +split[2] / +split[1];
  const bonus = p.match(/BON(?:US)?\s*-?\s*(\d+)\s*:\s*(\d+)/);
  if (bonus && +bonus[1] > 0 && +bonus[2] > 0) out.bonus = +bonus[2] / (+bonus[1] + +bonus[2]);
  return out.split || out.bonus ? out : null;
}

/** The first entry of a zip whose name matches, as text, or null. */
export function readZipEntry(buf, nameRe) {
  // End-of-central-directory record: in the last 64 KB + 22 bytes.
  let e = buf.length - 22;
  const stop = Math.max(0, e - 65535);
  while (e >= stop && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < stop) return null;
  const count = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  for (let i = 0; i < count && buf.readUInt32LE(p) === 0x02014b50; i++) {
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("latin1", p + 46, p + 46 + nameLen);
    if (nameRe.test(name)) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const raw = buf.subarray(start, start + size);
      return (method === 0 ? raw : zlib.inflateRawSync(raw)).toString("latin1");
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

/** "2026-12-30", or the "30/12/2026" NSE used until late 2025, as ISO; else null. */
function isoDate(s) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(s ?? "")) return s;
  const m = String(s ?? "").match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/** bc file text → { "SYMBOL|YYYY-MM-DD": price multiplier }. */
export function parseActions(text) {
  const lines = String(text ?? "").split(/\r?\n/);
  const head = lines[0].split(",").map((x) => x.trim());
  const at = (n) => head.indexOf(n);
  const [iSer, iSym, iEx, iPur] = [at("SERIES"), at("SYMBOL"), at("EX_DT"), at("PURPOSE")];
  if (iSym < 0 || iEx < 0 || iPur < 0) return {};
  // Each action is listed more than once. Keep one split and one bonus per
  // stock and date; a stock doing both on one day gets the two multiplied.
  const kinds = {};
  for (const line of lines.slice(1)) {
    const x = line.split(",").map((s) => s.trim());
    if (x[iSer] !== "EQ" && x[iSer] !== "BE") continue;
    const ex = isoDate(x[iEx]);
    if (!ex) continue;
    const f = parsePurpose(x.slice(iPur).join(","));
    const key = `${x[iSym]}|${ex}`;
    if (f) kinds[key] = { ...kinds[key], ...f };
  }
  const out = {};
  for (const [k, f] of Object.entries(kinds)) out[k] = Math.round((f.split ?? 1) * (f.bonus ?? 1) * 1e6) / 1e6;
  return out;
}

async function fetchActions(iso) {
  try {
    const [y, m, d] = iso.split("-");
    const res = await fetch(`${PR_BASE}${d}${m}${y.slice(2)}.zip`, {
      headers: { "User-Agent": BROWSER_UA },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const text = readZipEntry(Buffer.from(await res.arrayBuffer()), /(^|\/)bc\d+\.csv$/i);
    return text ? parseActions(text) : null;
  } catch {
    return null; // holiday, not published yet, or NSE unreachable
  }
}

// ── store ───────────────────────────────────────────────────────────────
function weekdaysBetween(after, through) {
  const out = [];
  const x = new Date(`${after}T00:00:00Z`);
  for (;;) {
    x.setUTCDate(x.getUTCDate() + 1);
    const iso = x.toISOString().slice(0, 10);
    if (iso > through) return out;
    if (x.getUTCDay() !== 0 && x.getUTCDay() !== 6) out.push(iso);
  }
}

let memo = null; // { through, at, factors }

/**
 * Every split/bonus known up to the session `through` (YYYY-MM-DD):
 * { "SYMBOL|ex-date": price multiplier }. Never throws; if NSE or Redis is
 * unreachable it returns what it has.
 */
export async function loadSplitFactors(through) {
  if (memo && Date.now() - memo.at < MEMO_MS && memo.asked >= through) return memo.factors;
  let have = null;
  try {
    have = await kv.get(KEY);
  } catch {
    // No Redis: work from the shipped list plus whatever is fetched below.
  }
  let done = have?.through > SEED_THROUGH ? have.through : SEED_THROUGH;
  const added = { ...(have?.factors ?? {}) };
  const missing = weekdaysBetween(done, through).slice(0, MAX_FILES);
  if (missing.length) {
    const got = new Map();
    let next = 0;
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        while (next < missing.length) {
          const d = missing[next++];
          const f = await fetchActions(d);
          if (f) got.set(d, f);
        }
      })
    );
    for (const d of missing) {
      if (!got.has(d)) continue;
      Object.assign(added, got.get(d));
      done = d;
    }
    if (got.size) await kv.set(KEY, { through: done, factors: added }).catch(() => {});
  }
  const factors = { ...SEED_FACTORS, ...added };
  memo = { asked: through, at: Date.now(), factors };
  return factors;
}

/**
 * Does the price move from `before` to `after` fit the listed multiplier? It
 * must be near it, and nearer to it than to "nothing happened".
 */
export function fitsRatio(before, after, factor) {
  if (!(before > 0 && after > 0)) return false;
  const move = after / before;
  return Math.abs(move / factor - 1) <= RATIO_TOLERANCE && Math.abs(Math.log(move / factor)) < Math.abs(Math.log(move));
}

/**
 * Adjusts a run of parsed bhavcopies (oldest first, lib/nseBhavcopy.js) in
 * place, so prices and volumes before each split or bonus are on the same
 * footing as those after it. PREV_CLOSE on the ex-date is corrected too.
 */
export function adjustDays(days, factors) {
  if (days.length < 1) return days;
  const first = days[0].date;
  const last = days[days.length - 1].date;
  const actions = Object.entries(factors)
    .map(([k, f]) => [...k.split("|"), f])
    .filter(([, ex]) => ex >= first && ex <= last)
    .sort((a, b) => (a[1] < b[1] ? -1 : 1));
  for (const [symbol, ex, f] of actions) {
    // First session the share traded on or after its ex-date.
    const t = days.findIndex((d) => d.date >= ex && d.bySymbol.get(symbol)?.close);
    const row = t < 0 ? null : days[t].bySymbol.get(symbol);
    if (!row || !fitsRatio(row.prevClose, row.open ?? row.close, f)) continue;
    row.prevClose *= f;
    for (let i = 0; i < t; i++) {
      const r = days[i].bySymbol.get(symbol);
      if (!r) continue;
      for (const k of ["open", "high", "low", "close", "prevClose"]) if (r[k] != null) r[k] *= f;
      for (const k of ["volume", "deliveryQty"]) if (r[k]) r[k] = Math.round(r[k] / f);
    }
  }
  return days;
}
