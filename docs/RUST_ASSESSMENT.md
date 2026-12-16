# Rust assessment for PackageForge

Owner: A.R.J. Rule applied: assess Rust first, use it only where measured
benefit exists, keep a safe fallback, and record the measurement.

## Candidates considered

1. Parsing the package status file (`/var/lib/dpkg/status`, 860 KB here,
   793 installed packages) for counts and total size.
2. Scanning the downloaded archive cache (`/var/cache/apt/archives`,
   408 .deb files, 438 MB here) for names, sizes, and totals.
3. Everything else (dependency resolution, simulation, search) belongs to
   the system package tools; reimplementing it in any language would be
   slower to trust and is explicitly out of scope.

## Measurement

Method: interleaved A/B runs on this machine (shared, throttled CPU, so
wall times are noisy; minimum and p25 are the least-noise statistics).
Rust figures include process spawn, exactly as the application runs it.
Reproduce with `node tools/bench.mjs 30` (real data) — synthetic scale
tests repeated the real status file 10x (7,930 packages, 8.6 MB) and used
a 5,000-file cache directory.

Real data (408 cache files; 793 packages), n=60 interleaved:

| Task | Node sync | Node async | Rust (spawn incl.) |
| --- | --- | --- | --- |
| Cache scan | min 2.26 ms, median 3.27 ms | min 2.98 ms, median 15.04 ms | min 5.93 ms, median 18.21 ms |
| Status parse | min 4.41 ms, median 11.24 ms | — | min 4.64 ms, median 11.77 ms |

At this scale the two are at parity; spawn overhead cancels the parsing
gain, and synchronous Node is fastest but blocks the main process.

Synthetic scale (5,000 cache files; 7,930 packages), n=40 interleaved:

| Task | Node sync | Rust (spawn incl.) |
| --- | --- | --- |
| Cache scan | min 85.20 ms, median 294.51 ms | min 20.81 ms, median 293.21 ms |
| Status parse | min 113.36 ms, median 385.35 ms | min 19.83 ms, median 102.60 ms |

Status parsing is about 5.7x faster by minimum and 3.8x by median at
scale. Cache scanning wins by minimum at scale after buffering stdout
(unbuffered per-line printing was measured slower and fixed). Results were
byte-identical between implementations in every run (408 files /
459,315,448 bytes; 793 installed / 1 residual / 3,126,593 KiB at first
measurement).

## Decision

- Ship the Rust scanner (`rust/src/main.rs`, read-only, symlink-refusing)
  for the status summary and cache scan. It scales, keeps parsing of a
  large system file off the main process, and is memory-safe.
- Keep the asynchronous Node implementation as an automatic fallback when
  the binary is missing or fails; the interface reports which engine ran.
- Do not use Rust elsewhere: the remaining work is process orchestration
  and rendering, where measurement shows no benefit.

## Fallback safety

The scanner refuses symlinked targets, skips symlinked cache entries,
never writes or executes anything, and exits non-zero on misuse; the main
process treats any failure as "use the Node fallback", never as empty
data presented as fact.
