// solve.js — drop-in yang lebih cepat untuk makefun-diff 1.0.0.
// Myers greedy (jejak ringkas), format makefun-diff/1, konteks 3 baris,
// gabung run yang berjarak <= 6 baris. Deterministik, tanpa network.
// Tie-break spesifikasi: bila penghapusan dan penyisipan mencapai titik
// yang sama, jalurnya penghapusan; tiap run perubahan dirender dengan
// penghapusan sebelum penyisipan.

import { readFileSync } from "node:fs";

export const DIAG = { overX: 0, overY: 0, overTrigger: 0, exactTrigger: 0, maxD: 0 };

// Potong teks menjadi baris. Pemisah hanya "\n"; "\r" bagian dari baris.
// Sisa kosong setelah "\n" terakhir bukan baris.
function splitLines(text) {
  if (text.length === 0) return [];
  const parts = text.split("\n");
  const lines = new Array(parts.length);
  for (let i = 0; i < parts.length - 1; i++) lines[i] = parts[i] + "\n";
  lines[parts.length - 1] = parts[parts.length - 1];
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

// Awalan dan akhiran bersama (dalam jumlah baris).
function trimCommon(a, b, n, m) {
  let prefix = 0;
  const lim = n < m ? n : m;
  while (prefix < lim && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  const rem = lim - prefix;
  while (suffix < rem && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  return { prefix, suffix };
}

// Myers greedy pada segmen tengah (a, b id baris). Mengembalikan jejak
// tiap d (baris d berisi 2d+1 nilai, indeks k+d) dan D pertama yang
// mencapai ujung. Tanpa penjepitan: V boleh melampaui ujung saat mencari;
// skrip hasil backtrack tidak pernah melampaui ujung.
function myersTrace(a, b, n, m) {
  const maxD = n + m;
  const off = maxD;
  const V = new Int32Array(2 * maxD + 1);
  const trace = [];
  let x = 0, y = 0;
  while (x < n && y < m && a[x] === b[y]) { x++; y++; }
  V[off] = x;
  trace.push(V.slice(off, off + 1));
  if (x >= n && y >= m) {
    DIAG.exactTrigger++;
    return { trace, D: 0 };
  }
  for (let d = 1; d <= maxD; d++) {
    for (let k = -d; k <= d; k += 2) {
      let xx;
      if (k === -d) xx = V[off + k + 1];
      else if (k === d) xx = V[off + k - 1] + 1;
      else if (V[off + k - 1] + 1 < V[off + k + 1]) xx = V[off + k + 1];
      else xx = V[off + k - 1] + 1;
      let yy = xx - k;
      if (xx > n) DIAG.overX++;
      if (yy > m) DIAG.overY++;
      while (xx < n && yy < m && a[xx] === b[yy]) { xx++; yy++; }
      V[off + k] = xx;
      if (xx >= n && yy >= m) {
        if (xx === n && yy === m) DIAG.exactTrigger++; else DIAG.overTrigger++;
        if (d > DIAG.maxD) DIAG.maxD = d;
        trace.push(V.slice(off - d, off + d + 1));
        return { trace, D: d };
      }
    }
    trace.push(V.slice(off - d, off + d + 1));
  }
  return { trace, D: maxD };
}

// Telusuri jejak mundur dari (n, m); k dihitung dari (x, y) tiap langkah.
// Perbandingan yang sama dengan maju (tie-break penghapusan).
function backtrack(trace, n, m, D) {
  const ops = [];
  let x = n, y = m;
  for (let d = D; d > 0; d--) {
    const V = trace[d - 1];
    const o = d - 1;
    const k = x - y;
    let prevK;
    if (k === -d) prevK = k + 1;
    else if (k === d) prevK = k - 1;
    else if (V[k - 1 + o] + 1 < V[k + 1 + o]) prevK = k + 1;
    else prevK = k - 1;
    const prevX = V[prevK + o];
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) { ops.push(0); x--; y--; }
    if (x > prevX) { ops.push(1); x--; }
    else { ops.push(2); y--; }
  }
  while (x > 0 && y > 0) { ops.push(0); x--; y--; }
  ops.reverse();
  return ops;
}

// Dalam tiap run perubahan, penghapusan ditulis sebelum penyisipan.
function reorderRuns(ops) {
  let i = 0;
  const len = ops.length;
  while (i < len) {
    if (ops[i] !== 0) {
      let j = i, dels = 0;
      while (j < len && ops[j] !== 0) { if (ops[j] === 1) dels++; j++; }
      for (let t = i; t < i + dels; t++) ops[t] = 1;
      for (let t = i + dels; t < j; t++) ops[t] = 2;
      i = j;
    } else i++;
  }
}

// Kelompokkan run perubahan menjadi hunk: konteks 3 baris, gabung bila
// jarak antar run <= 6 baris dipertahankan.
function buildHunks(ops) {
  const runs = [];
  let i = 0;
  const len = ops.length;
  while (i < len) {
    if (ops[i] !== 0) {
      const s = i;
      while (i < len && ops[i] !== 0) i++;
      runs.push([s, i]);
    } else i++;
  }
  if (runs.length === 0) return [];
  const groups = [[runs[0][0], runs[0][1]]];
  for (let r = 1; r < runs.length; r++) {
    if (runs[r][0] - groups[groups.length - 1][1] <= 6) groups[groups.length - 1][1] = runs[r][1];
    else groups.push([runs[r][0], runs[r][1]]);
  }
  // Posisi (baris lama, baris baru) sebelum tiap op.
  const aPos = new Int32Array(len + 1), bPos = new Int32Array(len + 1);
  for (let t = 0; t < len; t++) {
    aPos[t + 1] = aPos[t] + (ops[t] === 2 ? 0 : 1);
    bPos[t + 1] = bPos[t] + (ops[t] === 1 ? 0 : 1);
  }
  const hunks = [];
  for (const [gs, ge] of groups) {
    const hs = gs - 3 < 0 ? 0 : gs - 3;
    const he = ge + 3 > len ? len : ge + 3;
    hunks.push({
      aStart: aPos[hs], aLen: aPos[he] - aPos[hs],
      bStart: bPos[hs], bLen: bPos[he] - bPos[hs],
      ops: ops.slice(hs, he),
    });
  }
  return hunks;
}

// Render patch makefun-diff/1 dari baris dan hunk.
function renderPatch(aLines, bLines, hunks, n, m, deleted, inserted) {
  let out = `makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`;
  for (const h of hunks) {
    out += `@ ${h.aStart + 1} ${h.aLen} ${h.bStart + 1} ${h.bLen}\n`;
    let ai = h.aStart, bi = h.bStart;
    for (const op of h.ops) {
      if (op === 0) {
        const ln = aLines[ai++]; bi++;
        out += "=" + ln;
        if (!ln.endsWith("\n")) out += "\n%\n";
      } else if (op === 1) {
        const ln = aLines[ai++];
        out += "-" + ln;
        if (!ln.endsWith("\n")) out += "\n%\n";
      } else {
        const ln = bLines[bi++];
        out += "+" + ln;
        if (!ln.endsWith("\n")) out += "\n%\n";
      }
    }
  }
  return out;
}

// Hitung ops penuh (0 simpan, 1 hapus, 2 sisip) untuk dua teks.
function opsFor(oldText, newText) {
  const aLines = splitLines(oldText), bLines = splitLines(newText);
  const n = aLines.length, m = bLines.length;
  const ids = new Map();
  let nextId = 1;
  const a = new Int32Array(n), b = new Int32Array(m);
  for (let i = 0; i < n; i++) {
    let id = ids.get(aLines[i]);
    if (id === undefined) { id = nextId++; ids.set(aLines[i], id); }
    a[i] = id;
  }
  for (let i = 0; i < m; i++) {
    let id = ids.get(bLines[i]);
    if (id === undefined) { id = nextId++; ids.set(bLines[i], id); }
    b[i] = id;
  }
  const { prefix, suffix } = trimCommon(a, b, n, m);
  const na = n - prefix - suffix, nb = m - prefix - suffix;
  let midOps;
  if (na === 0 && nb === 0) midOps = [];
  else if (na === 0) { midOps = new Array(nb); for (let i = 0; i < nb; i++) midOps[i] = 2; }
  else if (nb === 0) { midOps = new Array(na); for (let i = 0; i < na; i++) midOps[i] = 1; }
  else {
    const subA = a.subarray(prefix, n - suffix);
    const subB = b.subarray(prefix, m - suffix);
    const { trace, D } = myersTrace(subA, subB, na, nb);
    midOps = backtrack(trace, na, nb, D);
  }
  const ops = [];
  for (let i = 0; i < prefix; i++) ops.push(0);
  for (const o of midOps) ops.push(o);
  for (let i = 0; i < suffix; i++) ops.push(0);
  reorderRuns(ops);
  return { ops, aLines, bLines, n, m };
}

export function diff(oldText, newText) {
  if (oldText === newText) {
    const n = splitLines(oldText).length;
    return `makefun-diff/1 old=${n} new=${n} hunks=0 deleted=0 inserted=0\n`;
  }
  const { ops, aLines, bLines, n, m } = opsFor(oldText, newText);
  let deleted = 0, inserted = 0;
  for (const o of ops) { if (o === 1) deleted++; else if (o === 2) inserted++; }
  const hunks = buildHunks(ops);
  return renderPatch(aLines, bLines, hunks, n, m, deleted, inserted);
}

export function diffOps(oldText, newText) {
  return opsFor(oldText, newText).ops;
}

export function run(input) {
  const src = input && typeof input === "object" && input.input && typeof input.input === "object" ? input.input : input;
  const oldText = src && typeof src.old === "string" ? src.old : "";
  const newText = src && typeof src.new === "string" ? src.new : "";
  return JSON.stringify(diff(oldText, newText));
}

export const makeDiff = diff;
export const diffTexts = diff;
export const createPatch = diff;
export const solve = diff;
export default diff;

// CLI: tanpa argumen = smoke check (exit 0); dua argumen = diff dua file.
if (process.argv[1] && process.argv[1].endsWith("solve.js")) {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    const p = diff("a\nb\n", "a\nc\n");
    if (typeof p !== "string" || !p.startsWith("makefun-diff/1")) process.exit(1);
  } else if (args.length === 2) {
    process.stdout.write(diff(readFileSync(args[0], "utf8"), readFileSync(args[1], "utf8")));
  } else {
    process.exit(1);
  }
}
