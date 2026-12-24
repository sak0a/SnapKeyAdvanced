mod common;
#[path = "common/reference.rs"]
mod reference;

use common::{binding, group, profile, Rng};
use snapkey_core::keys::key_by_code;
use snapkey_core::*;

const POOL: [&str; 9] = [
    "KeyA", "KeyD", "KeyW", "KeyS", "KeyQ", "KeyE", "Space", "ArrowUp", "Pause",
];
const MODES: [Resolution; 3] = [
    Resolution::LastInput,
    Resolution::FirstInput,
    Resolution::Neutral,
];

fn random_profile(rng: &mut Rng) -> Profile {
    let mut bindings = Vec::new();
    for (i, from) in POOL.iter().enumerate() {
        let to = POOL[rng.below(POOL.len())];
        if *from != to && rng.below(3) == 0 {
            bindings.push(binding(&i.to_string(), from, to));
        }
    }
    let split = 2 + rng.below(4);
    let groups = vec![
        group("a", &POOL[..split], MODES[rng.below(3)]),
        group("b", &POOL[split..split + 2], MODES[rng.below(3)]),
    ];
    profile(bindings, groups)
}

fn sc(code: &str) -> u16 {
    key_by_code(code).unwrap().scancode
}

#[test]
fn simulate_equals_the_reference_model() {
    let mut rng = Rng(0x5EED);
    for round in 0..1000 {
        let p = random_profile(&mut rng);
        let input: Vec<SynthEvent> = (0..200)
            .map(|i| SynthEvent {
                code: POOL[rng.below(POOL.len())].into(),
                down: rng.below(5) < 3,
                t_ms: i as f64,
            })
            .collect();
        assert_eq!(
            simulate(&p, &input),
            reference::simulate(&p, &input),
            "round {round}: {p:?}"
        );
    }
}

#[test]
fn release_all_reports_what_is_down() {
    let mut rng = Rng(0xF00D);
    for _ in 0..1000 {
        let p = random_profile(&mut rng);
        let mut resolver = Resolver::new(&ProfilePlan::new(&p, true));
        let mut down: Vec<u16> = Vec::new();
        for _ in 0..rng.below(30) {
            let key = sc(POOL[rng.below(POOL.len())]);
            let outputs = resolver.on_event(key, rng.below(3) > 0);
            assert!(outputs.iter().filter(|o| o.down).count() <= 1);
            for o in outputs.iter() {
                assert_ne!(down.contains(&o.scancode), o.down);
                if o.down {
                    down.push(o.scancode);
                } else {
                    down.retain(|k| *k != o.scancode);
                }
            }
        }
        down.sort_unstable();
        assert_eq!(resolver.release_all(), down);
        assert!(resolver.release_all().is_empty());
        assert_eq!(resolver.held_targets().count(), 0);
        // It behaves like a new one afterwards.
        let key = sc("KeyA");
        let mut fresh = Resolver::new(&ProfilePlan::new(&p, true));
        assert_eq!(resolver.on_event(key, true), fresh.on_event(key, true));
    }
}

#[test]
fn repeats_and_exempt_keys() {
    let p = profile(
        vec![binding("1", "KeyQ", "KeyA")],
        vec![group("g", &["KeyA", "KeyD"], Resolution::LastInput)],
    );
    let mut r = Resolver::new(&ProfilePlan::new(&p, true));
    let (q, a, d) = (sc("KeyQ"), sc("KeyA"), sc("KeyD"));
    let press = |scancode| KeyOutput {
        scancode,
        down: true,
    };
    assert!(r.repeat(q).is_empty());
    r.on_event(q, true);
    assert_eq!(*r.repeat(q), [press(a)]);
    r.on_event(d, true);
    assert!(r.repeat(q).is_empty());
    assert_eq!(*r.repeat(d), [press(d)]);
    r.release_all();

    assert_eq!(r.remap_of(q), Some(a));
    r.exempt_until_release(q);
    assert_eq!(r.remap_of(q), None);
    assert_eq!(*r.on_event(q, true), [press(q)]);
    assert!(!r.is_held(q));
    r.on_event(q, false);
    assert_eq!(*r.on_event(q, true), [press(a)]);
}

#[test]
fn exempt_keys_keep_ownership_of_their_target() {
    // KeyA acts as KeyB. KeyB is physically held when the resolver takes over, so it is exempt:
    // it owns KeyB (its own, unchanged output) until released, but stays out of group resolution.
    let p = profile(vec![binding("1", "KeyA", "KeyB")], vec![]);
    let (a, b) = (sc("KeyA"), sc("KeyB"));
    let up = |scancode| KeyOutput {
        scancode,
        down: false,
    };

    // (a) Press A (it drives B, already owned) then release the physical B: B must not lift
    // while A still holds that target.
    let mut r = Resolver::new(&ProfilePlan::new(&p, true));
    r.exempt_until_release(b);
    assert!(r.is_exempt(b));
    assert!(r.is_down(b)); // the exempt hold owns B
    assert!(r.on_event(a, true).is_empty()); // B is already down, so nothing new is emitted
    assert!(r.on_event(b, false).is_empty()); // the exempt release emits no premature B-up
    assert!(r.is_down(b)); // B stays down, now owned only by A
    assert!(!r.is_exempt(b));
    assert_eq!(*r.on_event(a, false), [up(b)]); // the last owner releasing lifts B

    // (b) The mirror case: with A and the exempt B both holding B, releasing A first must not
    // emit B-up while physical B is still held.
    let mut r = Resolver::new(&ProfilePlan::new(&p, true));
    r.exempt_until_release(b);
    assert!(r.on_event(a, true).is_empty());
    assert!(r.on_event(a, false).is_empty()); // A released, B still held by the exempt hold
    assert!(r.is_down(b));
    assert_eq!(*r.on_event(b, false), [up(b)]); // only now, with every owner up, B lifts
    assert!(!r.is_down(b));
}

#[test]
fn unusable_input_is_ignored() {
    let mut r = Resolver::new(&ProfilePlan {
        remaps: vec![(0, 1), (1, 0x1234), (2, 2), (3, 4), (3, 5)],
        groups: vec![],
    });
    let mut tracked: Vec<_> = r.tracked_keys().collect();
    tracked.sort_unstable();
    assert_eq!(tracked, [3, 4]);
    for key in [0, 0x1234, 0xE100] {
        assert!(!r.tracks(key));
        assert!(r.on_event(key, true).is_empty());
    }
}
