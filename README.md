# Diff Two Texts Faster — entry-diff-speed-20261126

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/aizen99829/entry-diff-speed-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/aizen99829/entry-diff-speed-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

Entri untuk kompetisi make.fun **"Diff two texts faster, 27 November 2026"**
(`diff-speed-01-run-20261126`, $100 untuk top 10 × $10 USDC on-chain).
Tugasnya sederhana untuk diucapkan dan ketat untuk dikerjakan: hitung diff
dua teks dengan jawaban yang **persis sama** seperti implementasi referensi
`makefun-diff 1.0.0` di setiap kasus, tetapi dengan CPU time yang lebih
kecil. Hanya entri yang lolos exact-match yang diadu kecepatannya di heat
berwaktu, jadi kebenaran didahulukan dan kecepatan dibangun di atasnya,
bukan sebaliknya.

Deliverable-nya satu ES module, `solve.js`, yang bisa dipakai sebagai
drop-in: panggil `diff(oldText, newText)` dan terima patch dalam format
`makefun-diff/1`. Modul ini deterministik dan tidak menyentuh network sama
sekali — tidak ada fetch, tidak ada I/O di jalur diff, tidak ada
keacakan. Semua yang dilakukan hanyalah mengubah dua string menjadi satu
string patch, secepat mungkin.

## Format patch

Patch diawali baris `makefun-diff/1 old=N new=M hunks=H deleted=D
inserted=I` — jumlah baris teks lama dan baru, jumlah hunk, serta total
baris yang dihapus dan disisipkan — lalu satu atau lebih hunk. Setiap
hunk dibuka header `@ os ol ns nl`: `os` adalah satu lebih dari jumlah
baris lama sebelum hunk, `ol` jumlah baris lama yang dicakup hunk, `ns`
dan `nl` yang sama untuk teks baru. Di dalam hunk, baris yang
dipertahankan diawali `=`, baris yang dihapus `-`, dan baris yang
disisipkan `+`. Tiap hunk membawa sampai tiga baris konteks di tiap sisi
perubahan, dan dua run perubahan yang dipisahkan enam baris konteks atau
kurang digabung menjadi satu hunk.

Baris dihitung dengan memotong teks setelah tiap `\n`, dan `\n` itu
termasuk dalam barisnya; baris terakhir tanpa `\n` tetap satu baris, dan
`\r` adalah isi baris, bukan pemisah. Karena itu baris yang berakhir
tanpa newline ditulis dengan `\n` tambahan lalu diikuti baris `%`, persis
seperti penanda git untuk baris tanpa newline di akhir berkas. Dua teks
yang identik menghasilkan patch yang hanya berisi baris pertamanya.

## Algoritma

Inti perhitungannya adalah algoritma Myers greedy, algoritma yang sama
dengan referensi, sehingga edit script yang dihasilkan minimal dan
tie-breaking-nya mengikuti langkah greedy klasik: pada tiap jarak edit `d`,
diagonal `k` dipilih dari pendahulu yang membawa posisi `x` terjauh, dan
bila hapus dan sisip mencapai titik yang sama, yang dipakai adalah hapus.
Pencarian memangkas prefix baris yang sama, lalu suffix dari sisanya,
sebelum Myers berjalan pada bagian tengah; snake (baris yang sama persis)
diikuti sejauh mungkin tanpa pernah melewati ujung teks. Backtrack memakai
trace `V` per langkah `d` untuk merekonstruksi urutan operasi yang sama
persis dengan yang dihasilkan pencarian maju. Karena algoritmanya sama,
jawabannya sama; kecepatan datang dari cara algoritma itu dijalankan,
bukan dari jalan pintas yang mengubah hasil.

## Kenapa ini lebih cepat

Kecepatan di sini bukan dari algoritma yang berbeda, melainkan dari
menghilangkan pekerjaan yang tidak perlu di jalur panas:

- **Early exit untuk input identik.** Dua teks yang sama persis dikenali
  lewat perbandingan per baris yang murah dan langsung mengembalikan patch
  kosong — Myers tidak pernah berjalan. Kasus ini nyata dalam heat, karena
  sebagian pasangan uji memang identik atau nyaris identik.
- **Kasus trivial tanpa Myers.** Bila salah satu teks kosong, jawabannya
  adalah satu hunk yang berisi seluruh sisi lain; tidak ada pencarian
  edit distance yang perlu dilakukan.
- **Pemangkasan prefix dan suffix.** Baris-baris yang sama di awal dan
  akhir dipangkas sebelum Myers berjalan, jadi ukuran masalah yang masuk
  ke loop inti hanyalah bagian tengah yang benar-benar berbeda. Pada teks
  yang hanya berubah di sedikit tempat, ini mengubah masalah besar menjadi
  masalah kecil.
- **Interning baris menjadi integer.** Tiap baris unik — termasuk `\n`
  penutupnya — dipetakan sekali ke sebuah id integer, sehingga seluruh
  perbandingan di dalam Myers adalah perbandingan integer di `Int32Array`,
  bukan perbandingan string yang berulang. Teks tidak pernah di-scan
  ulang: sekali dipecah dan di-intern, representasi integer itulah yang
  dipakai sampai patch selesai dirender.
- **Loop inti yang rapat.** Myers berjalan di atas `Int32Array` dengan
  variabel lokal dan offset tetap, tanpa alokasi di dalam loop kecuali
  satu array `V` per langkah `d`. Tidak ada closure, tidak ada objek
  per sel, tidak ada string yang dibangun di tengah perhitungan.
- **Satu pemindaian untuk hunks.** Backtrack, pengelompokan perubahan, dan
  perakitan hunks masing-masing berjalan sekali secara linear; kursor
  tidak pernah mundur dan teks tidak pernah dibaca dua kali. Patch akhir
  dirakit dengan satu `join`, bukan dengan concat per baris.

## Penggunaan

```js
import { run } from "./solve.js";

const patch = run({ old: "alpha\nbeta\ngamma\n", new: "alpha\nBETA\ngamma\ndelta\n" });
console.log(patch);
```

Fungsi `run` menerima satu objek `{ old, new }` berisi dua teks dan
mengembalikan string patch. Fungsi `diff(oldText, newText)` adalah inti
yang sama dengan dua argumen string (atau dua array baris, atau satu
objek `{ old, new }`). Alias `makeDiff`, `diffTexts`, `createPatch`, dan
`solve` menunjuk fungsi yang sama, begitu juga default export, supaya
pemanggil dengan konvensi berbeda tetap mendapat hasil yang sama.

Dari baris perintah, `node solve.js` tanpa argumen hanya menjalankan smoke
check kecil dan keluar dengan kode 0 jauh di bawah sepuluh detik.
`node solve.js lama.txt baru.txt` mencetak patch kedua file ke stdout.

## Verifikasi lokal

Kit menyediakan practice set (dibangkitkan dari drand round sebelum
kompetisi dibuka) beserta perintah `grade-local` yang mengukur exactness
di semua case dan waktu CPU terhadap baseline. Jalankan grade-local dari
repo ini dan ulangi setelah tiap perubahan hot path sampai skor practice
berhenti membaik; grading final memakai drand round 34376552, jadi angka
practice adalah proksi, bukan jaminan — yang dijamin adalah jawaban yang
sama persis dengan referensi di setiap case yang diuji.

## Catatan

Entri ini ditulis progresif sebagai karya sendiri untuk kompetisi ini:
algoritma, struktur hunk, dan optimasi di atas dirumuskan dari pemahaman
tentang Myers greedy dan format `makefun-diff/1`, bukan disalin dari
implementasi referensi. Kompetisi ditutup 29 November 2026 pukul 13:07 WIB.

## Implementation note (27 Nov 2026)

The edit script follows the brief literally: Myers greedy, and when a deletion and an insertion reach the same point the deletion's path is kept. Each run of changes is rendered with its deletions before its insertions. The search is the classic greedy Myers with no clamping of the furthest-reaching values; the backtracked script never moves past either text's end. Lines are cut after every `\n` only (`\r` stays part of its line); a last line without `\n` is a line too. `run(input)` returns the patch as one JSON string.
