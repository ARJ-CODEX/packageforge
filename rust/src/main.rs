// PackageForge scanner by A.R.J.
// Modes:
//   cache <dir>   -> JSON lines for each regular *.deb file directly inside
//                    <dir>: {"name":...,"bytes":N,"mtimeMs":N}, then a final
//                    {"total":true,"bytes":N,"files":N} line.
//   status <file> -> one JSON object summarizing a dpkg status file:
//                    {"installed":N,"residual":N,"totalKiB":N}
// Symlinks are never followed. Unreadable entries are skipped, never fatal.
// The scanner is read-only: it never writes, deletes, or executes anything.
use std::fs;
use std::io::{BufWriter, Write};
use std::path::Path;
use std::process::ExitCode;
use std::time::UNIX_EPOCH;

fn json_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 8);
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out
}

fn cache(dir: &Path) -> ExitCode {
    // Refuse a symlinked or non-directory target outright.
    let meta = match fs::symlink_metadata(dir) {
        Ok(m) => m,
        Err(_) => return ExitCode::from(2),
    };
    if meta.file_type().is_symlink() || !meta.is_dir() {
        return ExitCode::from(2);
    }
    let entries = match fs::read_dir(dir) {
        Ok(e) => e,
        Err(_) => return ExitCode::from(2),
    };
    let mut rows: Vec<(String, u64, u128)> = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.ends_with(".deb") {
            continue;
        }
        // symlink_metadata: a symlinked .deb is skipped, never followed.
        let m = match fs::symlink_metadata(entry.path()) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if !m.is_file() || m.file_type().is_symlink() {
            continue;
        }
        let mtime_ms = m
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis())
            .unwrap_or(0);
        rows.push((name, m.len(), mtime_ms));
    }
    rows.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    let mut total: u64 = 0;
    let stdout = std::io::stdout();
    let mut out = BufWriter::new(stdout.lock());
    for (name, bytes, mtime_ms) in &rows {
        total = total.saturating_add(*bytes);
        let _ = writeln!(
            out,
            "{{\"name\":\"{}\",\"bytes\":{},\"mtimeMs\":{}}}",
            json_escape(name),
            bytes,
            mtime_ms
        );
    }
    let _ = writeln!(
        out,
        "{{\"total\":true,\"bytes\":{},\"files\":{}}}",
        total,
        rows.len()
    );
    let _ = out.flush();
    ExitCode::SUCCESS
}

fn status(path: &Path) -> ExitCode {
    let text = match fs::read_to_string(path) {
        Ok(t) => t,
        Err(_) => return ExitCode::from(2),
    };
    let mut installed: u64 = 0;
    let mut residual: u64 = 0;
    let mut total_kib: u64 = 0;
    let mut stanza_installed = false;
    let mut stanza_residual = false;
    let mut stanza_kib: u64 = 0;
    let flush = |installed: &mut u64, residual: &mut u64, total_kib: &mut u64,
                     si: &mut bool, sr: &mut bool, sk: &mut u64| {
        if *si {
            *installed += 1;
            *total_kib = total_kib.saturating_add(*sk);
        } else if *sr {
            *residual += 1;
        }
        *si = false;
        *sr = false;
        *sk = 0;
    };
    for line in text.lines() {
        if line.is_empty() {
            flush(&mut installed, &mut residual, &mut total_kib,
                  &mut stanza_installed, &mut stanza_residual, &mut stanza_kib);
        } else if let Some(v) = line.strip_prefix("Status: ") {
            stanza_installed = v == "install ok installed";
            stanza_residual = v == "deinstall ok config-files";
        } else if let Some(v) = line.strip_prefix("Installed-Size: ") {
            stanza_kib = v.trim().parse::<u64>().unwrap_or(0);
        }
    }
    flush(&mut installed, &mut residual, &mut total_kib,
          &mut stanza_installed, &mut stanza_residual, &mut stanza_kib);
    println!(
        "{{\"installed\":{},\"residual\":{},\"totalKiB\":{}}}",
        installed, residual, total_kib
    );
    ExitCode::SUCCESS
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().collect();
    match (args.get(1).map(String::as_str), args.get(2)) {
        (Some("cache"), Some(dir)) if args.len() == 3 => cache(Path::new(dir)),
        (Some("status"), Some(file)) if args.len() == 3 => status(Path::new(file)),
        _ => {
            eprintln!("usage: packageforge-scan cache <dir> | status <file>");
            ExitCode::from(64)
        }
    }
}
