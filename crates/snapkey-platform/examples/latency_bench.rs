//! Measures the latency the engine adds, with synthetic F13 presses:
//!
//! `cargo run --release -p snapkey-platform --features native-tests --example latency_bench [N]`
//!
//! The time runs from just before the injection until an observer hook behind the engine sees
//! the resulting event. It covers neither the keyboard nor the receiving application.

#[cfg(windows)]
#[path = "../tests/support/mod.rs"]
mod support;

#[cfg(windows)]
fn main() {
    use snapkey_platform::{EngineOptions, RemapEngine};
    use support::{frequency, inject, now, ObserverHook, F13, F14, F15};

    let n: usize = std::env::args()
        .nth(1)
        .map_or(5000, |a| a.parse().expect("N must be a number"));
    assert!(n > 0, "N must be positive");

    let measure = |label: &str, mapping: Option<(u16, u16)>, diagnostics: bool, expected: u16| {
        // Before the engine, so that it runs behind it.
        let observer = ObserverHook::install(true);
        let mut engine = RemapEngine::new();
        if let Some(pair) = mapping {
            engine
                .start(&[pair], EngineOptions { diagnostics })
                .unwrap();
        }
        let mut micros = Vec::with_capacity(n);
        // The first events warm up caches. Their number is even, and so is the total.
        for i in 0..100 + n.next_multiple_of(2) {
            let up = i % 2 == 1;
            let start = now();
            inject(F13, up);
            let seen = observer.next();
            assert_eq!(seen.key(), (expected, up));
            if i >= 100 {
                micros.push((seen.ticks - start) as f64 * 1e6 / frequency() as f64);
            }
            std::thread::sleep(std::time::Duration::from_millis(1));
        }
        micros.sort_by(f64::total_cmp);
        let last = micros.len() - 1;
        println!(
            "{label:<28} {:>8.1} {:>8.1} {:>8.1} {:>8.1}",
            micros[0],
            micros[last / 2],
            micros[last * 99 / 100],
            micros[last]
        );
        let status = engine.status();
        if let (Some(avg), Some(max)) = (status.avg_hook_micros, status.max_hook_micros) {
            println!("  inside the engine's callback: avg {avg:.1}, max {max:.1}");
        }
    };

    println!("{n} events each, microseconds");
    println!(
        "{:<28} {:>8} {:>8} {:>8} {:>8}",
        "", "min", "median", "p99", "max"
    );
    for _ in 0..2 {
        measure("engine off", None, false, F13);
        measure("engine on, key not mapped", Some((F15, F14)), false, F13);
        measure("engine on, F13 -> F14", Some((F13, F14)), false, F14);
    }
    measure("same, with diagnostics", Some((F13, F14)), true, F14);
}

#[cfg(not(windows))]
fn main() {
    eprintln!("only available on Windows");
}
