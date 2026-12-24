//! Pure decision logic of the session engine: no OS calls, fully unit tested.
//!
//! Translates between hook events and scancodes and picks the table of the foreground
//! application. What keys do is decided by the resolver of `snapkey-core`, which the simulator
//! uses as well.

use std::collections::HashMap;

use snapkey_core::plan::{EnginePlan, GroupPlan, PlanEntry, ProfilePlan};
use snapkey_core::resolver::{KeyOutput, Outputs, Resolver};
use snapkey_core::AppliedPlan;

use crate::PlatformError;

/// Pause, the one key with an `E1` prefix.
pub(crate) const SC_PAUSE: u16 = 0xE11D;
const SC_NUMLOCK: u16 = 0x45;
const SC_RIGHT_SHIFT: u16 = 0x36;
const SC_RIGHT_ALT: u16 = 0xE038;
const SC_PRINT_SCREEN: u16 = 0xE037;

/// `scanCode` the OS gives the Left Ctrl it synthesizes around AltGr.
const HOOK_ALTGR_FAKE_CTRL: u32 = 0x21D;

/// Virtual key of NumLock, which tells it from Pause when the extended flag does not.
const VK_NUMLOCK: u32 = 0x90;

/// Resolves scancodes that name the same key.
pub(crate) fn canonical_scancode(sc: u16) -> u16 {
    match sc {
        0xE045 => SC_NUMLOCK,
        0xE036 => SC_RIGHT_SHIFT,
        other => other,
    }
}

/// Canonical scancode of a hook event whose `scan` is at most 0xFF.
#[inline(always)]
fn hook_scancode(event: KeyEvent) -> u16 {
    let scan = event.scan as u16 & 0xFF;
    match (scan, event.extended) {
        (0x36, true) => SC_RIGHT_SHIFT, // Reported as extended.
        // NumLock is reported as extended, but not always, and Pause as plain 0x45.
        (0x45, false) if event.vk != VK_NUMLOCK => SC_PAUSE,
        (0x45, _) => SC_NUMLOCK,
        (0x46, true) => SC_PAUSE,         // Ctrl+Pause arrives as Break.
        (0x54, false) => SC_PRINT_SCREEN, // Alt+PrintScreen arrives as SysRq.
        (_, true) => 0xE000 | scan,
        (_, false) => scan,
    }
}

fn is_supported(sc: u16) -> bool {
    sc == SC_PAUSE || (matches!(sc >> 8, 0 | 0xE0) && matches!(sc & 0xFF, 1..=0x7F))
}

/// Checks a profile plan and resolves scancode aliases.
fn checked(plan: &ProfilePlan) -> Result<ProfilePlan, PlatformError> {
    let mut remaps: Vec<(u16, u16)> = Vec::with_capacity(plan.remaps.len());
    for &(from, to) in &plan.remaps {
        let (source, target) = (canonical_scancode(from), canonical_scancode(to));
        let reason = if !is_supported(source) {
            "unsupported source scancode"
        } else if !is_supported(target) {
            "unsupported target scancode"
        } else if source == target {
            "source and target are the same key"
        } else if remaps.iter().any(|(s, _)| *s == source) {
            "the source key is mapped twice"
        } else {
            remaps.push((source, target));
            continue;
        };
        return Err(PlatformError::InvalidMapping { from, to, reason });
    }
    let mut groups: Vec<GroupPlan> = Vec::with_capacity(plan.groups.len());
    let mut members = Vec::new();
    for group in &plan.groups {
        let keys: Vec<u16> = group.keys.iter().map(|k| canonical_scancode(*k)).collect();
        for &key in &keys {
            let reason = if !is_supported(key) {
                "unsupported scancode"
            } else if members.contains(&key) {
                "the key is a member twice"
            } else {
                members.push(key);
                continue;
            };
            return Err(PlatformError::InvalidGroup { key, reason });
        }
        groups.push(GroupPlan { keys, ..*group });
    }
    Ok(ProfilePlan { remaps, groups })
}

/// The rules for one application, and which keys are held under them.
pub(crate) struct Table {
    /// The plan entry this was built from.
    pub(crate) applied: AppliedPlan,
    /// Number of one-to-one remaps.
    pub(crate) bindings: usize,
    /// `None` if the application is blocked.
    resolver: Option<Box<Resolver>>,
    /// The Ctrl the OS adds to AltGr is being swallowed.
    altgr_ctrl_swallowed: bool,
}

impl Table {
    fn build(entry: &PlanEntry) -> Result<Self, PlatformError> {
        let plan = entry.profile.as_ref().map(checked).transpose()?;
        Ok(Self {
            applied: entry.applied.clone(),
            bindings: plan.as_ref().map_or(0, |p| p.remaps.len()),
            resolver: plan.map(|p| Box::new(Resolver::new(&p))),
            altgr_ctrl_swallowed: false,
        })
    }

    #[inline(always)]
    pub(crate) fn is_blocked(&self) -> bool {
        self.resolver.is_none()
    }

    /// Keys whose events the table can change.
    pub(crate) fn tracked_keys(&self) -> Vec<u16> {
        let resolver = self.resolver.iter();
        resolver.flat_map(|r| r.tracked_keys()).collect()
    }

    /// Lets a key that is already down act as itself until it is released.
    pub(crate) fn exempt_until_release(&mut self, scancode: u16) {
        if let Some(resolver) = &mut self.resolver {
            resolver.exempt_until_release(scancode);
        }
    }

    /// Forgets all held keys and returns those that must be released.
    pub(crate) fn release_all(&mut self) -> Vec<u16> {
        self.altgr_ctrl_swallowed = false;
        let resolver = self.resolver.as_mut();
        resolver.map_or_else(Vec::new, |r| r.release_all())
    }
}

/// The tables of a plan, one of which is active.
pub(crate) struct Tables {
    /// The first one is the default.
    tables: Vec<Table>,
    by_exe: HashMap<String, usize>,
    active: usize,
}

impl Tables {
    /// Validates and compiles a plan. The default table is active.
    pub(crate) fn build(plan: &EnginePlan) -> Result<Self, PlatformError> {
        let mut tables = vec![Table::build(&plan.default)?];
        let mut by_exe = HashMap::with_capacity(plan.apps.len());
        for (exe, entry) in &plan.apps {
            by_exe.insert(exe.clone(), tables.len());
            tables.push(Table::build(entry)?);
        }
        Ok(Self {
            tables,
            by_exe,
            active: 0,
        })
    }

    /// Tables that change nothing.
    pub(crate) fn pass_through() -> Self {
        let table = Table {
            applied: AppliedPlan::default(),
            bindings: 0,
            resolver: None,
            altgr_ctrl_swallowed: false,
        };
        Self {
            tables: vec![table],
            by_exe: HashMap::new(),
            active: 0,
        }
    }

    /// Activates the table for a lowercase executable name. Returns the keys that the previous
    /// table holds down and that must be released, or `None` if the table stays the same.
    pub(crate) fn select(&mut self, exe: Option<&str>) -> Option<Vec<u16>> {
        let index = exe.and_then(|e| self.by_exe.get(e)).copied().unwrap_or(0);
        if index == self.active {
            return None;
        }
        let held = self.active_mut().release_all();
        self.active = index;
        Some(held)
    }

    pub(crate) fn active(&self) -> &Table {
        &self.tables[self.active]
    }

    #[inline(always)]
    pub(crate) fn active_mut(&mut self) -> &mut Table {
        &mut self.tables[self.active]
    }
}

/// A key event as the hook reports it.
#[derive(Debug, Clone, Copy)]
pub(crate) struct KeyEvent {
    pub(crate) vk: u32,
    pub(crate) scan: u32,
    pub(crate) extended: bool,
    pub(crate) up: bool,
}

/// What to do with a key event.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Action {
    /// Leave the event alone.
    PassThrough,
    /// Swallow the event and emit these instead, if any.
    Replace(Outputs),
}

/// Decides one event. An event of a key without a rule costs a single table read.
#[inline(always)]
pub(crate) fn decide(table: &mut Table, event: KeyEvent) -> Action {
    let Some(resolver) = &mut table.resolver else {
        return Action::PassThrough;
    };
    if event.scan > 0xFF {
        return decide_synthesized(resolver, &mut table.altgr_ctrl_swallowed, event);
    }
    let scancode = hook_scancode(event);
    if !resolver.tracks(scancode) {
        return Action::PassThrough;
    }
    let down = !event.up;
    if resolver.is_exempt(scancode) {
        // An exempt key acts as itself. The resolver keeps its ownership of its own output and
        // tells us whether the event still has to reach applications: a release is swallowed
        // while another input key holds the same target down, so a key shared with a remap does
        // not lift early. The resulting events, if any, are injected like any other.
        let outputs = resolver.on_event(scancode, down);
        return if *outputs == [KeyOutput { scancode, down }] {
            Action::PassThrough
        } else {
            Action::Replace(outputs)
        };
    }
    let outputs = match (down, resolver.is_held(scancode)) {
        (true, true) => resolver.repeat(scancode),
        (false, false) => {
            // Pressed before the table was active. Applications may still wait for the release.
            resolver.on_event(scancode, false);
            return Action::PassThrough;
        }
        _ => resolver.on_event(scancode, down),
    };
    if *outputs == [KeyOutput { scancode, down }] {
        Action::PassThrough
    } else {
        Action::Replace(outputs)
    }
}

/// Events the OS makes up itself have a `scanCode` above 0xFF. On layouts with AltGr, Right Alt
/// is accompanied by a Left Ctrl. When Right Alt is remapped, that Ctrl has to go with it, or
/// the target key would arrive as Ctrl+key. Everything else passes.
#[cold]
fn decide_synthesized(resolver: &Resolver, swallowed: &mut bool, event: KeyEvent) -> Action {
    if event.scan != HOOK_ALTGR_FAKE_CTRL {
        return Action::PassThrough;
    }
    let swallow = if event.up {
        std::mem::take(swallowed)
    } else {
        *swallowed = resolver.remap_of(SC_RIGHT_ALT).is_some();
        *swallowed
    };
    if swallow {
        Action::Replace(Outputs::default())
    } else {
        Action::PassThrough
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use snapkey_core::{AppliedKind, Resolution};

    const A: u16 = 0x1E;
    const B: u16 = 0x30;
    const C: u16 = 0x2E;
    const D: u16 = 0x20;

    fn ev(scan: u32, extended: bool, up: bool) -> KeyEvent {
        KeyEvent {
            vk: 0,
            scan,
            extended,
            up,
        }
    }
    fn down(sc: u16) -> KeyEvent {
        ev(u32::from(sc & 0xFF), sc >> 8 == 0xE0, false)
    }
    fn up(sc: u16) -> KeyEvent {
        KeyEvent {
            up: true,
            ..down(sc)
        }
    }

    fn entry(remaps: &[(u16, u16)], groups: &[(&[u16], Resolution)]) -> PlanEntry {
        PlanEntry {
            applied: AppliedPlan::default(),
            profile: Some(ProfilePlan {
                remaps: remaps.to_vec(),
                groups: groups
                    .iter()
                    .map(|(keys, resolution)| GroupPlan {
                        keys: keys.to_vec(),
                        resolution: *resolution,
                    })
                    .collect(),
            }),
        }
    }
    fn remaps(pairs: &[(u16, u16)]) -> Table {
        Table::build(&entry(pairs, &[])).unwrap()
    }
    fn ad(resolution: Resolution) -> Table {
        Table::build(&entry(&[], &[(&[A, D], resolution)])).unwrap()
    }

    /// Decides one event and renders it: `pass`, or the emitted events such as `-1e +20`.
    fn run(table: &mut Table, event: KeyEvent) -> String {
        match decide(table, event) {
            Action::PassThrough => "pass".into(),
            Action::Replace(outputs) => outputs
                .iter()
                .map(|o| format!("{}{:x}", if o.down { '+' } else { '-' }, o.scancode))
                .collect::<Vec<_>>()
                .join(" "),
        }
    }
    fn run_all(table: &mut Table, events: &[KeyEvent]) -> Vec<String> {
        events.iter().map(|e| run(table, *e)).collect()
    }

    #[test]
    fn unmapped_keys_pass_through() {
        let mut t = remaps(&[(A, B)]);
        for sc in [B, C, 0xE01E, 0xFF, 0] {
            assert_eq!(run_all(&mut t, &[down(sc), up(sc)]), ["pass", "pass"]);
        }
        assert!(t.release_all().is_empty());
    }

    #[test]
    fn press_repeat_release() {
        let mut t = remaps(&[(A, B)]);
        assert_eq!(
            run_all(&mut t, &[down(A), down(A), down(A), up(A), up(A)]),
            ["+30", "+30", "+30", "-30", "pass"]
        );
        assert!(t.release_all().is_empty());
    }

    #[test]
    fn swap_is_single_pass() {
        let mut t = remaps(&[(A, B), (B, A)]);
        assert_eq!(
            run_all(&mut t, &[down(A), down(B), up(A), up(B)]),
            ["+30", "+1e", "-30", "-1e"]
        );
    }

    #[test]
    fn a_target_stays_down_until_every_key_acting_as_it_is_up() {
        let mut t = remaps(&[(A, B)]);
        assert_eq!(
            run_all(&mut t, &[down(B), down(A), down(A), up(B), down(A), up(A)]),
            ["pass", "", "+30", "", "+30", "-30"]
        );
    }

    #[test]
    fn extended_and_plain_keys_are_distinct() {
        let mut t = remaps(&[(0xE048, A)]);
        assert_eq!(
            run_all(&mut t, &[down(0x48), down(0xE048)]),
            ["pass", "+1e"]
        );
    }

    #[test]
    fn release_all_reports_each_held_target_once() {
        let mut t = remaps(&[(A, C), (B, C), (0xE048, 0xE050)]);
        run_all(&mut t, &[down(A), down(B), down(0xE048)]);
        assert_eq!(t.release_all(), [C, 0xE050]);
        assert!(t.release_all().is_empty());
        assert_eq!(run(&mut t, up(A)), "pass");
    }

    #[test]
    fn key_held_before_its_rule_acts_as_itself_until_released() {
        let mut t = remaps(&[(A, B)]);
        t.exempt_until_release(A);
        assert_eq!(
            run_all(&mut t, &[down(A), up(A), down(A)]),
            ["pass", "pass", "+30"]
        );
        t.release_all();
        t.exempt_until_release(A);
        assert!(t.release_all().is_empty());

        // An exempt group member takes no part in the group.
        let mut t = ad(Resolution::LastInput);
        t.exempt_until_release(A);
        assert_eq!(
            run_all(&mut t, &[down(D), down(A), up(A), down(A), up(A), up(D)]),
            ["pass", "pass", "pass", "-20 +1e", "-1e +20", "pass"]
        );
    }

    #[test]
    fn an_exempt_target_is_not_released_while_a_remap_still_holds_it() {
        // A acts as B; B is held when the table takes over, so it is exempt and owns B.
        // (a) Press A (drives B, already down) then release the physical B: both are swallowed
        // and B stays down, because A still holds it. The last owner releasing lifts B.
        let mut t = remaps(&[(A, B)]);
        t.exempt_until_release(B);
        assert_eq!(run_all(&mut t, &[down(A), up(B)]), ["", ""]);
        assert_eq!(run(&mut t, up(A)), "-30");
        assert!(t.release_all().is_empty());

        // (b) Mirror: release the remap A first; the still-held exempt B keeps B down, and B's
        // own release then passes through unchanged.
        let mut t = remaps(&[(A, B)]);
        t.exempt_until_release(B);
        assert_eq!(run_all(&mut t, &[down(A), up(A)]), ["", ""]);
        assert_eq!(run(&mut t, up(B)), "pass");
        assert!(t.release_all().is_empty());
    }

    #[test]
    fn groups_pass_through_whatever_needs_no_change() {
        for resolution in [
            Resolution::LastInput,
            Resolution::FirstInput,
            Resolution::Neutral,
        ] {
            let mut t = ad(resolution);
            for key in [A, D, C] {
                assert_eq!(
                    run_all(&mut t, &[down(key), down(key), up(key), up(key)]),
                    ["pass"; 4]
                );
            }
        }
    }

    #[test]
    fn group_modes() {
        // Press A, press D, repeat A, repeat D, then release D and A or A and D.
        let start = [down(A), down(D), down(A), down(D)];
        for (resolution, expected, d_first, a_first) in [
            (
                Resolution::LastInput,
                ["pass", "-1e +20", "", "pass"],
                ["-20 +1e", "pass"],
                ["", "pass"],
            ),
            (
                Resolution::FirstInput,
                ["pass", "", "pass", ""],
                ["", "pass"],
                ["-1e +20", "pass"],
            ),
            (
                Resolution::Neutral,
                ["pass", "-1e", "", ""],
                ["+1e", "pass"],
                ["+20", "pass"],
            ),
        ] {
            for (releases, after) in [([up(D), up(A)], d_first), ([up(A), up(D)], a_first)] {
                let mut t = ad(resolution);
                assert_eq!(run_all(&mut t, &start), expected, "{resolution:?}");
                assert_eq!(run_all(&mut t, &releases), after, "{resolution:?}");
                assert!(t.release_all().is_empty());
            }
        }
    }

    #[test]
    fn groups_resolve_remapped_keys() {
        // B acts as A, and D is mapped away from the group.
        let groups: &[(&[u16], _)] = &[(&[A, D], Resolution::LastInput)];
        let mut t = Table::build(&entry(&[(B, A)], groups)).unwrap();
        assert_eq!(
            run_all(&mut t, &[down(D), down(B), down(B), up(B), up(D)]),
            ["pass", "-20 +1e", "+1e", "-1e +20", "pass"]
        );
        let mut t = Table::build(&entry(&[(D, C)], groups)).unwrap();
        assert_eq!(
            run_all(&mut t, &[down(A), down(D), up(A), up(D)]),
            ["pass", "+2e", "pass", "-2e"]
        );
    }

    #[test]
    fn release_all_of_a_group_reports_the_winner_only() {
        for (resolution, held) in [
            (Resolution::LastInput, &[D][..]),
            (Resolution::FirstInput, &[A]),
            (Resolution::Neutral, &[]),
        ] {
            let mut t = ad(resolution);
            run_all(&mut t, &[down(A), down(D)]);
            assert_eq!(t.release_all(), held);
            // The keys are still physically held. Their releases must not be lost.
            assert_eq!(run_all(&mut t, &[up(A), up(D)]), ["pass", "pass"]);
        }
    }

    #[test]
    fn tables_follow_the_foreground_application() {
        let blocked = PlanEntry {
            applied: AppliedPlan {
                kind: AppliedKind::Blocked,
                ..AppliedPlan::default()
            },
            profile: None,
        };
        let grouped = entry(&[], &[(&[A, D], Resolution::LastInput)]);
        let plan = EnginePlan {
            default: entry(&[(A, B)], &[]),
            apps: [
                ("blocked.exe".into(), blocked),
                ("game.exe".into(), grouped),
            ]
            .into(),
        };
        let mut tables = Tables::build(&plan).unwrap();
        assert_eq!(tables.active().bindings, 1);
        assert_eq!(run(tables.active_mut(), down(A)), "+30");
        // Nothing is released as long as the same table applies.
        assert_eq!(tables.select(None), None);
        assert_eq!(tables.select(Some("other.exe")), None);
        assert_eq!(tables.select(Some("game.exe")), Some(vec![B]));
        assert_eq!(
            run_all(tables.active_mut(), &[up(A), down(A), down(D)]),
            ["pass", "pass", "-1e +20"]
        );
        assert_eq!(tables.select(Some("blocked.exe")), Some(vec![D]));
        assert!(tables.active().is_blocked());
        assert_eq!(tables.active().applied.kind, AppliedKind::Blocked);
        assert!(tables.active().tracked_keys().is_empty());
        assert_eq!(
            run_all(tables.active_mut(), &[up(D), up(A), down(A), up(A)]),
            ["pass"; 4]
        );
        // The tables left behind remember nothing.
        assert_eq!(tables.select(Some("game.exe")), Some(vec![]));
        assert_eq!(run(tables.active_mut(), down(D)), "pass");
    }

    #[test]
    fn hook_quirks_resolve_to_the_right_key() {
        // (scancode in the table, scan and extended flag the hook reports)
        for (source, scan, extended) in [
            (0x36, 0x36, true),
            (0x36, 0x36, false),
            (0x45, 0x45, true),
            (0xE045, 0x45, true),
            (SC_PAUSE, 0x45, false),
            (SC_PAUSE, 0x46, true),
            (0xE037, 0x37, true),
            (0xE037, 0x54, false),
        ] {
            let mut t = remaps(&[(source, A)]);
            let events = [ev(scan, extended, false), ev(scan, extended, true)];
            assert_eq!(run_all(&mut t, &events), ["+1e", "-1e"]);
        }
        // ScrollLock and Break, NumLock and Pause must not be confused.
        let mut t = remaps(&[(0x46, A), (0x45, B)]);
        let num_lock = KeyEvent {
            vk: VK_NUMLOCK,
            ..ev(0x45, false, false)
        };
        let events = [num_lock, ev(0x46, true, false), ev(0x45, false, false)];
        assert_eq!(run_all(&mut t, &events), ["+30", "pass", "pass"]);
    }

    #[test]
    fn hook_scancodes_agree_with_the_key_table() {
        for scan in 1..=0xFF {
            for extended in [false, true] {
                let Some(key) = snapkey_core::keys::key_by_hook_scancode(scan, extended) else {
                    continue;
                };
                assert_eq!(hook_scancode(ev(scan, extended, false)), key.scancode);
            }
        }
    }

    #[test]
    fn altgr_companion_ctrl_follows_right_alt() {
        let ctrl = |up| ev(HOOK_ALTGR_FAKE_CTRL, false, up);
        let mut unmapped = remaps(&[(0x1D, A)]);
        assert_eq!(
            run_all(&mut unmapped, &[ctrl(false), ctrl(true)]),
            ["pass", "pass"]
        );

        let mut mapped = remaps(&[(0xE038, A)]);
        assert_eq!(
            run_all(&mut mapped, &[ctrl(false), ctrl(true), ctrl(true)]),
            ["", "", "pass"]
        );
        run(&mut mapped, ctrl(false));
        assert!(mapped.release_all().is_empty());
        mapped.exempt_until_release(0xE038);
        assert_eq!(run(&mut mapped, ctrl(false)), "pass");
        // The fake Shift around numpad keys is never ours.
        assert_eq!(run(&mut mapped, ev(0x22A, false, false)), "pass");
    }

    #[test]
    fn invalid_tables_are_rejected() {
        for pairs in [
            &[(A, A)][..],
            &[(A, B), (A, C)],
            &[(0x45, A), (0xE045, B)],
            &[(0x45, 0xE045)],
            &[(0, A)],
            &[(A, 0)],
            &[(A, 0x9E)],
            &[(0xE000, A)],
            &[(0xE145, A)],
            &[(0x011E, A)],
        ] {
            assert!(
                matches!(
                    Table::build(&entry(pairs, &[])),
                    Err(PlatformError::InvalidMapping { .. })
                ),
                "{pairs:x?}"
            );
        }
        for keys in [&[A, 0][..], &[A, A], &[0x36, 0xE036], &[A, 0x9E]] {
            let entry = entry(&[], &[(keys, Resolution::Neutral)]);
            assert!(
                matches!(
                    Table::build(&entry),
                    Err(PlatformError::InvalidGroup { .. })
                ),
                "{keys:x?}"
            );
        }
        assert!(Table::build(&entry(&[], &[])).is_ok());
    }
}
