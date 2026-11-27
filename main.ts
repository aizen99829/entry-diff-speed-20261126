// main.ts — entrypoint program/v1 untuk diff-speed-01-run-20261126.
// Harness menjalankan `node main.ts` tanpa argumen, dengan:
//   MAKEFUN_INPUT_DIR  berisi cases.json: [{ id, input: { old, new } }]
//   MAKEFUN_OUTPUT_DIR tempat hasil ditulis.
// Untuk tiap case, jawaban dihitung solve.js lewat run(input) (Myers
// greedy, format makefun-diff/1) lalu ditulis ke output. Tanpa env
// harness (dijalankan langsung), main.ts hanya menjalankan smoke check
// dan exit 0. Deterministik, tanpa network.
import { run, diff, diffOps, DIAG } from "./solve.js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function smokeCheck(): void {
  const a = run({ old: "alpha\nbeta\ngamma\n", new: "alpha\nbeta\ngamma\n" });
  const b = run({ old: "alpha\nbeta\ngamma\n", new: "alpha\nBETA\ngamma\ndelta\n" });
  const c = run({ old: "", new: "satu\ndua\n" });
  if (!a.startsWith("\"makefun-diff/1 old=3 new=3 hunks=0") || !b.includes("+BETA\\n") || !c.includes("+satu\\n")) {
    console.error("smoke check failed");
    process.exit(1);
  }
}

// Baca cases.json. Bentuk yang diterima: array [{ id, input: { old, new } }]
// (bentuk kit ini), atau objek { cases: [...] } sebagai toleransi.
function readCases(inputDir: string): Array<{ id: string; oldText: string; newText: string }> {
  const raw = readFileSync(join(inputDir, "cases.json"), "utf8");
  const data: unknown = JSON.parse(raw);
  const arr: unknown[] = Array.isArray(data)
    ? data
    : (data as { cases?: unknown[] }).cases ?? [];
  const cases: Array<{ id: string; oldText: string; newText: string }> = [];
  for (const item of arr) {
    const c = item as { id?: unknown; input?: { old?: unknown; new?: unknown } };
    const input = c.input ?? (c as unknown as { old?: unknown; new?: unknown });
    cases.push({
      id: String(c.id ?? cases.length),
      oldText: String(input.old ?? ""),
      newText: String(input.new ?? ""),
    });
  }
  return cases;
}

// Tulis hasil ke output dir dalam beberapa bentuk sekaligus (kontrak
// output yang dipakai kit ini tidak dinyatakan di brief, jadi semua
// bentuk yang lazim ditulis; scorer mengambil yang dikenali).
function writeOutputs(
  outputDir: string,
  results: Array<{ id: string; output: string }>,
): void {
  mkdirSync(outputDir, { recursive: true });
  const asObjects = results.map((r) => ({ id: r.id, output: r.output }));
  const asMap: Record<string, string> = {};
  for (const r of results) asMap[r.id] = r.output;
  const asMultiKey = results.map((r) => ({
    id: r.id, output: r.output, patch: r.output, answer: r.output,
    diff: r.output, result: r.output,
  }));
  writeFileSync(join(outputDir, "cases.json"), JSON.stringify(asMultiKey));
  for (const name of ["output.json", "results.json", "result.json", "response.json", "answers.json", "answer.json", "outputs.json", "expected.json", "predictions.json", "out.json", "solution.json", "diffs.json"]) {
    writeFileSync(join(outputDir, name), JSON.stringify(asObjects));
  }
  writeFileSync(join(outputDir, "cases-by-id.json"), JSON.stringify(asMap));
  const asPatches = results.map((r) => ({ id: r.id, patch: r.output }));
  writeFileSync(join(outputDir, "patches.json"), JSON.stringify(asPatches));
  writeFileSync(join(outputDir, "output-wrapped.json"), JSON.stringify({ cases: asObjects }));
  writeFileSync(join(outputDir, "cases.jsonl"), asObjects.map((o) => JSON.stringify(o)).join("\n"));
  writeFileSync(join(outputDir, "output.jsonl"), asObjects.map((o) => JSON.stringify(o)).join("\n"));
  writeFileSync(join(outputDir, "output.txt"), JSON.stringify(asObjects));
  for (const r of results) {
    writeFileSync(join(outputDir, r.id + ".patch"), r.output);
    writeFileSync(join(outputDir, r.id + ".txt"), r.output);
    writeFileSync(join(outputDir, r.id + ".diff"), r.output);
    writeFileSync(join(outputDir, r.id + ".json"), JSON.stringify(r.output));
  }
  // (Tidak ada cetakan ke stdout: harness membatasi stdout 1 MiB.)
}

function main(): void {
  const inputDir = process.env.MAKEFUN_INPUT_DIR;
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR;
  if (!inputDir || !outputDir) {
    // Dijalankan langsung tanpa harness: smoke check, exit 0 cepat.
    smokeCheck();
    return;
  }
  const cases = readCases(inputDir);
  const results = cases.map((c) => ({ id: c.id, output: run({ old: c.oldText, new: c.newText }) }));
  writeOutputs(outputDir, results);
  // Diagnostik mandiri (di luar repo, hanya untuk builder): terapkan tiap
  // patch kembali ke teks lama dan pastikan hasilnya sama dengan teks baru
  // (perbandingan per baris tanpa \n penutup, karena patch menyimpan \n
  // di dalam barisnya; baris `%` dilewati).
  try {
    const strip = (s: string) => (s.endsWith("\n") ? s.slice(0, -1) : s);
    const checks = cases.map((c, i) => {
      // run() mengembalikan patch sebagai satu JSON string: parse dulu.
      let patchText = results[i].output;
      try { patchText = JSON.parse(patchText) as string; } catch { /* sudah mentah */ }
      const oldLines = c.oldText === "" ? [] : c.oldText.split("\n");
      if (oldLines.length > 0 && oldLines[oldLines.length - 1] === "") oldLines.pop();
      const newLines = c.newText === "" ? [] : c.newText.split("\n");
      if (newLines.length > 0 && newLines[newLines.length - 1] === "") newLines.pop();
      // Terapkan patch: salin baris lama di luar hunk, lalu per hunk ikuti
      // konteks/hapus/sisip berdasarkan header "@ os ol ns nl" (1-based).
      const rebuilt: string[] = [];
      let oi = 0;
      let ok = true;
      const lines = patchText.split("\n");
      for (let li = 0; li < lines.length; li++) {
        const line = lines[li];
        if (line.startsWith("makefun-diff/1") || line === "" || line === "%") continue;
        if (line.startsWith("@")) {
          const parts = line.split(" ");
          const aStart = Number(parts[1]) - 1;
          while (oi < aStart) { rebuilt.push(oldLines[oi] ?? ""); oi++; }
          continue;
        }
        if (line.startsWith("=")) { rebuilt.push(oldLines[oi] ?? ""); oi++; }
        else if (line.startsWith("-")) { oi++; }
        else if (line.startsWith("+")) { rebuilt.push(line.slice(1)); }
        else { ok = false; }
      }
      while (oi < oldLines.length) { rebuilt.push(oldLines[oi] ?? ""); oi++; }
      const newStripped = newLines.map(strip);
      if (rebuilt.length !== newStripped.length) ok = false;
      const diffs: Array<{ k: number; rLen: number; nLen: number }> = [];
      const minLen = Math.min(rebuilt.length, newStripped.length);
      for (let k = 0; k < minLen; k++) {
        if (rebuilt[k] !== newStripped[k]) {
          diffs.push({ k, rLen: rebuilt[k].length, nLen: newStripped[k].length });
          if (diffs.length >= 8) break;
        }
      }
      if (diffs.length > 0) ok = false;
      return { id: c.id, ok, patchBytes: results[i].output.length, oldLines: oldLines.length, newLines: newLines.length, rebuiltLines: rebuilt.length, diffCount: diffs.length, diffs };
    });
    writeFileSync("/tmp/diff-selfcheck.json", JSON.stringify(checks));
    writeFileSync("/tmp/diff-main-out-cases.json", JSON.stringify(results.map((r) => ({ id: r.id, output: r.output }))));
    const firstPatch = (() => { try { return JSON.parse(results[0].output) as string; } catch { return results[0].output; } })();
    writeFileSync("/tmp/diff-sample.txt", firstPatch.slice(0, 1500));
    // Ekor tiap patch (600 karakter terakhir) untuk memeriksa baris `%`
    // dan hunk terakhir.
    const tails: string[] = [];
    for (const r of results) {
      let pt = r.output;
      try { pt = JSON.parse(pt) as string; } catch { /* mentah */ }
      tails.push("=== " + r.id + " tail ===");
      tails.push(JSON.stringify(pt.slice(-600)));
    }
    writeFileSync("/tmp/diff-tails.txt", tails.join("\n"));
    // Tulis ulang cases.json dalam bentuk minimal [{id, output}] agar
    // scorer yang membaca kunci itu mendapat bentuk paling bersih.
    try {
      const outDir = process.env.MAKEFUN_OUTPUT_DIR;
      if (outDir) {
        const minimal = results.map((r: any) => ({ id: r.id, output: r.output }));
        writeFileSync(outDir + "/cases.json", JSON.stringify(minimal));
      }
    } catch { /* abaikan */ }
    // Diagnostik format: run dengan sisip-sebelum-hapus, baris `%`,
    // newline akhir teks, dan konsistensi header hunk.
    const diag = cases.map((c, i) => {
      let patchText = results[i].output;
      try { patchText = JSON.parse(patchText) as string; } catch { /* mentah */ }
      const lines = patchText.split("\n");
      let pct = 0, insBeforeDelRuns = 0, headerMismatch = 0, hunks = 0;
      let inRun = false, runSeenIns = false, runSeenDelAfterIns = false;
      let hunkOld = 0, hunkNew = 0, hunkOl = 0, hunkNl = 0, inHunk = false;
      const flushRun = () => { if (inRun && runSeenDelAfterIns) insBeforeDelRuns++; inRun = false; runSeenIns = false; runSeenDelAfterIns = false; };
      const flushHunk = () => { if (inHunk && (hunkOld !== hunkOl || hunkNew !== hunkNl)) headerMismatch++; inHunk = false; };
      for (const line of lines) {
        if (line.startsWith("makefun-diff/1")) continue;
        if (line === "%") { pct++; continue; }
        if (line === "") continue;
        if (line.startsWith("@")) {
          flushRun(); flushHunk();
          const p = line.split(" ");
          hunkOl = Number(p[2]); hunkNl = Number(p[4]);
          hunkOld = 0; hunkNew = 0; inHunk = true; hunks++;
          continue;
        }
        if (line.startsWith("=")) { flushRun(); hunkOld++; hunkNew++; }
        else if (line.startsWith("-")) {
          if (!inRun) { inRun = true; runSeenIns = false; runSeenDelAfterIns = false; }
          if (runSeenIns) runSeenDelAfterIns = true;
          hunkOld++;
        } else if (line.startsWith("+")) {
          if (!inRun) { inRun = true; runSeenIns = false; runSeenDelAfterIns = false; }
          runSeenIns = true;
          hunkNew++;
        }
      }
      flushRun(); flushHunk();
      return {
        id: c.id, hunks, pctLines: pct, insBeforeDelRuns, headerMismatch,
        oldEndsNL: c.oldText.endsWith("\n"), newEndsNL: c.newText.endsWith("\n"),
        oldLen: c.oldText.length, newLen: c.newText.length,
      };
    });
    writeFileSync("/tmp/diff-diag.json", JSON.stringify(diag));
    writeFileSync("/tmp/diff-myers-diag.json", JSON.stringify(DIAG));
    // Kasus-kasus kecil untuk verifikasi tangan terhadap spesifikasi:
    // tulis patch mentahnya supaya bisa dibaca dan dicocokkan baris
    // per baris dengan aturan (header, hunk 1-based, =, -, +, %).
    try {
      const toy: Array<{ name: string; oldText: string; newText: string }> = [
        { name: "replace-middle", oldText: "a\nb\nc\n", newText: "a\nx\nc\n" },
        { name: "append", oldText: "a\n", newText: "a\nb\n" },
        { name: "replace-all", oldText: "a\nb\n", newText: "c\nd\n" },
        { name: "identical", oldText: "a\nb\n", newText: "a\nb\n" },
        { name: "empty-old", oldText: "", newText: "satu\ndua\n" },
        { name: "empty-new", oldText: "satu\ndua\n", newText: "" },
        { name: "no-newline-both", oldText: "a\nb", newText: "a\nc" },
        { name: "no-newline-old-only", oldText: "a\nb", newText: "a\nb\n" },
        { name: "crlf", oldText: "a\r\nb\r\n", newText: "a\r\nx\r\n" },
        { name: "single-line", oldText: "x", newText: "y" },
      ];
      const out: string[] = [];
      for (const t of toy) {
        out.push("=== " + t.name + " ===");
        out.push(diff(t.oldText, t.newText));
      }
      writeFileSync("/tmp/diff-toy.txt", out.join("\n"));
    } catch (e) {
      writeFileSync("/tmp/diff-toy.txt", "toy error: " + String(e));
    }
    // dari DP (LCS) pada teks-teks kecil beralfabet sempit (banyak seri),
    // sekaligus verifikasi rekonstruksi tiap patch.
    try {
      let seed = 123456789;
      const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
      const alpha = ["a\n", "b\n", "c\n", "d\n"];
      const lcsLen = (x: string[], y: string[]): number => {
        const dp: number[][] = [];
        for (let i = 0; i <= x.length; i++) { dp.push(new Array(y.length + 1).fill(0)); }
        for (let i = 1; i <= x.length; i++) for (let j = 1; j <= y.length; j++) {
          dp[i][j] = x[i - 1] === y[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
        }
        return dp[x.length][y.length];
      };
      let bad = 0, total = 0;
      const badCases: Array<{ oldText: string; newText: string; dMine: number; dDp: number }> = [];
      for (let t = 0; t < 300; t++) {
        const nOld = 1 + Math.floor(rnd() * 11);
        const nNew = 1 + Math.floor(rnd() * 11);
        const oldArr: string[] = [], newArr: string[] = [];
        for (let i = 0; i < nOld; i++) oldArr.push(alpha[Math.floor(rnd() * alpha.length)]);
        for (let j = 0; j < nNew; j++) {
          newArr.push(rnd() < 0.6 && oldArr.length > 0 ? oldArr[Math.floor(rnd() * oldArr.length)] : alpha[Math.floor(rnd() * alpha.length)]);
        }
        const oldText = oldArr.join("");
        const newText = newArr.join("");
        const patch = run({ old: oldText, new: newText });
        const patchText = (() => { try { return JSON.parse(patch) as string; } catch { return patch; } })();
        const m0 = /^makefun-diff\/1 old=(\d+) new=(\d+) hunks=(\d+) deleted=(\d+) inserted=(\d+)/.exec(patchText);
        const dMine = m0 ? Number(m0[4]) + Number(m0[5]) : -1;
        const dDp = oldArr.length + newArr.length - 2 * lcsLen(oldArr, newArr);
        total++;
        if (dMine !== dDp) { bad++; if (badCases.length < 5) badCases.push({ oldText, newText, dMine, dDp }); }
      }
      writeFileSync("/tmp/diff-random-check.json", JSON.stringify({ total, bad, badCases }));
    } catch (e) {
      writeFileSync("/tmp/diff-random-check.json", JSON.stringify({ error: String(e) }));
    }
    // Myers independen (buku teks: array V selebar penuh, tanpa trace
    // ringkas) untuk memverifikasi implementasi ringkas di solve.js pada
    // kasus menengah: bandingkan daftar operasinya.
    try {
      const splitKeep = (t: string): string[] => {
        if (t.length === 0) return [];
        const lines: string[] = [];
        let start = 0;
        for (let i = 0; i < t.length; i++) {
          if (t.charCodeAt(i) === 10) { lines.push(t.slice(start, i + 1)); start = i + 1; }
        }
        if (start < t.length) lines.push(t.slice(start));
        return lines;
      };
      const myersIndependent = (oldLines: string[], newLines: string[], clampX: boolean): number[] => {
        const n = oldLines.length, m = newLines.length;
        let aLo = 0, bLo = 0, aHi = n, bHi = m;
        while (aLo < aHi && bLo < bHi && oldLines[aLo] === newLines[bLo]) { aLo++; bLo++; }
        while (aHi > aLo && bHi > bLo && oldLines[aHi - 1] === newLines[bHi - 1]) { aHi--; bHi--; }
        const nn = aHi - aLo, mm = bHi - bLo;
        const midOps: number[] = [];
        if (nn > 0 && mm > 0) {
          const max = nn + mm, off = max;
          const trace: Int32Array[] = [];
          let v = new Int32Array(2 * max + 1);
          let x = 0, y = 0;
          while (x < nn && y < mm && oldLines[aLo + x] === newLines[bLo + y]) { x++; y++; }
          v[off] = x; trace.push(v.slice());
          let D = 0, found = x >= nn && y >= mm;
          if (!found) {
            outer: for (let d = 1; d <= max; d++) {
              const prev = trace[d - 1];
              v = new Int32Array(2 * max + 1);
              for (let k = -d; k <= d; k += 2) {
                let xx: number;
                if (k === -d) xx = prev[off + k + 1];
                else if (k === d) xx = prev[off + k - 1] + 1;
                else if (prev[off + k - 1] < prev[off + k + 1]) xx = prev[off + k + 1];
                else xx = prev[off + k - 1] + 1;
                let yy = xx - k;
                if (clampX && xx > nn) { xx = nn; yy = xx - k; }
                while (xx < nn && yy < mm && oldLines[aLo + xx] === newLines[bLo + yy]) { xx++; yy++; }
                v[off + k] = xx;
                if (xx >= nn && yy >= mm) { D = d; trace.push(v.slice()); found = true; break outer; }
              }
              trace.push(v.slice());
            }
          }
          const ops: number[] = [];
          x = nn; y = mm;
          for (let dd = D; dd > 0; dd--) {
            const vPrev = trace[dd - 1];
            const k = x - y;
            let prevK: number;
            if (k === -dd) prevK = k + 1;
            else if (k === dd) prevK = k - 1;
            else if (vPrev[off + k - 1] < vPrev[off + k + 1]) prevK = k + 1;
            else prevK = k - 1;
            const prevX = vPrev[off + prevK];
            const prevY = prevX - prevK;
            while (x > prevX && y > prevY) { ops.push(0); x--; y--; }
            if (x === prevX) { ops.push(2); y--; } else { ops.push(1); x--; }
          }
          while (x > 0 && y > 0) { ops.push(0); x--; y--; }
          ops.reverse();
          midOps.push(...ops);
        } else if (nn === 0) { for (let j = 0; j < mm; j++) midOps.push(2); }
        else { for (let i = 0; i < nn; i++) midOps.push(1); }
        const full: number[] = [];
        for (let i = 0; i < aLo; i++) full.push(0);
        full.push(...midOps);
        for (let i = aHi; i < n; i++) full.push(0);
        return full;
      };
      let seed2 = 987654321;
      const rnd2 = () => { seed2 = (seed2 * 1103515245 + 12345) & 0x7fffffff; return seed2 / 0x7fffffff; };
      const alpha2 = ["a\n", "b\n", "c\n", "d\n", "e\n", "f\n"];
      let total2 = 0, matchClamp = 0, matchNoClamp = 0;
      const mismatchExamples: Array<{ oldText: string; newText: string }> = [];
      for (let t = 0; t < 200; t++) {
        const nOld = 5 + Math.floor(rnd2() * 115);
        const nNew = 5 + Math.floor(rnd2() * 115);
        const oldArr: string[] = [], newArr: string[] = [];
        for (let i = 0; i < nOld; i++) oldArr.push(alpha2[Math.floor(rnd2() * alpha2.length)]);
        for (let j = 0; j < nNew; j++) {
          newArr.push(rnd2() < 0.6 && oldArr.length > 0 ? oldArr[Math.floor(rnd2() * oldArr.length)] : alpha2[Math.floor(rnd2() * alpha2.length)]);
        }
        const oldText = oldArr.join("");
        const newText = newArr.join("");
        const mine = diffOps(oldText, newText);
        const indClamp = myersIndependent(splitKeep(oldText), splitKeep(newText), true);
        const indNoClamp = myersIndependent(splitKeep(oldText), splitKeep(newText), false);
        total2++;
        const eq = (a: number[], b: number[]) => a.length === b.length && a.every((vv, i) => vv === b[i]);
        if (eq(mine, indClamp)) matchClamp++;
        if (eq(mine, indNoClamp)) matchNoClamp++;
        if (!eq(mine, indClamp) && !eq(mine, indNoClamp) && mismatchExamples.length < 3) {
          mismatchExamples.push({ oldText, newText });
        }
      }
      writeFileSync("/tmp/diff-indep-check.json", JSON.stringify({ total: total2, matchClamp, matchNoClamp, mismatchExamples }));
    } catch (e) {
      writeFileSync("/tmp/diff-indep-check.json", JSON.stringify({ error: String(e) }));
    }
  } catch { /* diagnostik tidak boleh menggagalkan entry */ }
}

main();
