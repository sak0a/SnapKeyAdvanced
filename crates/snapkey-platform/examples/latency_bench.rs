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
    use snapkey_core::{AppliedKind, EnginePlan, Resolution};
    use snapkey_platform::{EngineOptions, RemapEngine};
    use support::{frequency, inject, now, profile_entry, ObserverHook, F13, F14, F15};

    /// `(scancode, up)`
    type Event = (u16, bool);
    const GROUP: (&[u16], Resolution) = (&[F13, F14], Resolution::LastInput);

    let n: usize = std::env::args()
        .nth(1)
        .map_or(5000, |a| a.parse().expect("N must be a number"));
    assert!(n > 0, "N must be positive");

    // Alternates between two events. Each result is timed up to its last event.
    let measure = |label: &str,
                   plan: Option<&EnginePlan>,
                   diagnostics: bool,
                   setup: Option<Event>,
                   cycle: [(Event, &[Event]); 2]| {
        // Before the engine, so that it runs behind it.
        let observer = ObserverHook::install(true);
        let mut engine = RemapEngine::new();
        if let Some(plan) = plan {
            engine
                .start_plan(plan, EngineOptions { diagnostics })
                .unwrap();
        }
        if let Some((scan, up)) = setup {
            inject(scan, up);
            observer.next();
        }
        let mut micros = Vec::with_capacity(n);
        // The first events warm up caches. Their number is even, and so is the total.
        for i in 0..100 + n.next_multiple_of(2) {
            let ((scan, up), expected) = cycle[i % 2];
            let start = now();
            inject(scan, up);
            let mut end = start;
            for event in expected {
                let seen = observer.next();
                assert_eq!(seen.key(), *event);
                end = seen.ticks;
            }
            if i >= 100 {
                micros.push((end - start) as f64 * 1e6 / frequency() as f64);
            }
            std::thread::sleep(std::time::Duration::from_millis(1));
        }
        if let Some((scan, _)) = setup {
            inject(scan, true);
            observer.next();
        }
        micros.sort_by(f64::total_cmp);
        let last = micros.len() - 1;
        println!(
            "{label:<32} {:>8.1} {:>8.1} {:>8.1} {:>8.1}",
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

    let plan = |remaps: &[(u16, u16)], group| EnginePlan {
        default: profile_entry(AppliedKind::Default, remaps, group),
        apps: Default::default(),
    };
    let (unmapped, remap, group) = (
        plan(&[(F15, F14)], None),
        plan(&[(F13, F14)], None),
        plan(&[], Some(GROUP)),
    );
    let same: [(Event, &[Event]); 2] = [
        ((F13, false), &[(F13, false)]),
        ((F13, true), &[(F13, true)]),
    ];
    let remapped: [(Event, &[Event]); 2] = [
        ((F13, false), &[(F14, false)]),
        ((F13, true), &[(F14, true)]),
    ];
    // With F13 held, every F14 event results in a release and a press.
    let resolved: [(Event, &[Event]); 2] = [
        ((F14, false), &[(F13, true), (F14, false)]),
        ((F14, true), &[(F14, true), (F13, false)]),
    ];

    println!("{n} events each, microseconds");
    println!(
        "{:<32} {:>8} {:>8} {:>8} {:>8}",
        "", "min", "median", "p99", "max"
    );
    for _ in 0..2 {
        measure("engine off", None, false, None, same);
        measure("key without a rule", Some(&unmapped), false, None, same);
        measure("remapped key", Some(&remap), false, None, remapped);
        measure(
            "group member, passed through",
            Some(&group),
            false,
            None,
            same,
        );
        measure(
            "group member, resolved (2 out)",
            Some(&group),
            false,
            Some((F13, false)),
            resolved,
        );
    }
    measure(
        "remapped, with diagnostics",
        Some(&remap),
        true,
        None,
        remapped,
    );
    measure(
        "resolved, with diagnostics",
        Some(&group),
        true,
        Some((F13, false)),
        resolved,
    );
}

#[cfg(not(windows))]
fn main() {
    eprintln!("only available on Windows");
}
