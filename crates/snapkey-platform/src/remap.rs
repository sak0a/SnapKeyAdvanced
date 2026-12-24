//! Pure decision logic of the session engine: no OS calls, fully unit tested.
//!
//! State is held in `Cell`s rather than behind `&mut`, because the hook callback can be
//! re-entered on its own thread while `SendInput` runs. No borrow outlives a call.

use std::cell::Cell;

use crate::PlatformError;

/// Pause, the one key with an `E1` prefix.
pub(crate) const SC_PAUSE: u16 = 0xE11D;

/// `scanCode` the OS gives the Left Ctrl it synthesizes around AltGr.
const HOOK_ALTGR_FAKE_CTRL: u32 = 0x21D;

/// Virtual key of NumLock, which tells it from Pause when the extended flag does not.
const VK_NUMLOCK: u32 = 0x90;

const SLOTS: usize = 512;
const SLOT_RIGHT_ALT: usize = 0x138;
/// Scancode 0 does not exist, so its slot tracks the suppressed AltGr companion.
const SLOT_ALTGR_CTRL: usize = 0;

/// Held marker: this key went down before its mapping existed. It keeps acting as itself until
/// released, otherwise applications would never see its key-up.
const PASS_UNTIL_UP: u16 = 0xFFFF;

type Slots = [Cell<u16>; SLOTS];

const fn empty_slots() -> Slots {
    [const { Cell::new(0) }; SLOTS]
}

/// Resolves scancodes that name the same key.
pub(crate) fn canonical_scancode(sc: u16) -> u16 {
    match sc {
        0xE045 => 0x45, // NumLock
        0xE036 => 0x36, // Right Shift
        other => other,
    }
}

/// Table slot of a canonical scancode. It matches what [`hook_slot`] computes for the event
/// that key produces.
fn scancode_slot(sc: u16) -> usize {
    match sc {
        // The hook reports NumLock as extended and Pause as plain 0x45.
        0x45 => 0x145,
        SC_PAUSE => 0x045,
        _ => usize::from(sc & 0xFF) | (usize::from(sc >> 8 == 0xE0) << 8),
    }
}

/// Table slot of a hook event, `scancode | extended << 8` apart from a few quirks.
#[inline(always)]
fn hook_slot(event: KeyEvent) -> usize {
    match (event.scan as usize & 0xFF) | (usize::from(event.extended) << 8) {
        0x136 => 0x036,                           // Right Shift is reported as extended.
        0x045 if event.vk == VK_NUMLOCK => 0x145, // Not always reported as extended.
        0x146 => 0x045,                           // Ctrl+Pause arrives as Break.
        0x054 => 0x137,                           // Alt+PrintScreen arrives as SysRq.
        slot => slot,
    }
}

fn is_supported(sc: u16) -> bool {
    sc == SC_PAUSE || (matches!(sc >> 8, 0 | 0xE0) && matches!(sc & 0xFF, 1..=0x7F))
}

/// Flat source-to-target table. A target of 0 means "not remapped".
pub(crate) struct Table {
    targets: Slots,
}

impl Table {
    pub(crate) const fn empty() -> Self {
        Self {
            targets: empty_slots(),
        }
    }

    /// Validates `(from, to)` pairs and builds the table.
    pub(crate) fn build(pairs: &[(u16, u16)]) -> Result<Self, PlatformError> {
        let table = Self::empty();
        for &(from, to) in pairs {
            let (source, target) = (canonical_scancode(from), canonical_scancode(to));
            let slot = &table.targets[scancode_slot(source)];
            let reason = if !is_supported(source) {
                "unsupported source scancode"
            } else if !is_supported(target) {
                "unsupported target scancode"
            } else if source == target {
                "source and target are the same key"
            } else if slot.get() != 0 {
                "the source key is mapped twice"
            } else {
                slot.set(target);
                continue;
            };
            return Err(PlatformError::InvalidMapping { from, to, reason });
        }
        Ok(table)
    }

    pub(crate) fn copy_from(&self, other: &Table) {
        for (to, from) in self.targets.iter().zip(&other.targets) {
            to.set(from.get());
        }
    }

    /// Source scancodes that have a mapping.
    pub(crate) fn sources(&self) -> impl Iterator<Item = u16> + '_ {
        (1..SLOTS)
            .filter(|slot| self.targets[*slot].get() != 0)
            .map(|slot| match slot {
                0x145 => 0x45,
                0x045 => SC_PAUSE,
                s if s >= 0x100 => 0xE000 | (s & 0xFF) as u16,
                s => s as u16,
            })
    }
}

/// What each physically held source key currently acts as.
pub(crate) struct Held {
    slots: Slots,
}

impl Held {
    pub(crate) const fn new() -> Self {
        Self {
            slots: empty_slots(),
        }
    }

    /// Whether remapped input currently holds `target` down.
    pub(crate) fn is_target_down(&self, target: u16) -> bool {
        self.slots.iter().any(|s| s.get() == target)
    }

    /// Lets `source` act as itself until it is released.
    pub(crate) fn pass_until_up(&self, source: u16) {
        self.slots[scancode_slot(source)].set(PASS_UNTIL_UP);
    }

    /// Forgets all held keys and returns the targets that must be released.
    pub(crate) fn drain(&self) -> Vec<u16> {
        let mut targets: Vec<u16> = self
            .slots
            .iter()
            .map(|s| s.replace(0))
            .filter(|t| !matches!(*t, 0 | PASS_UNTIL_UP))
            .collect();
        targets.sort_unstable();
        targets.dedup();
        targets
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
    /// Swallow the event and emit this one instead.
    Emit { scancode: u16, up: bool },
    /// Swallow the event. Only for the Ctrl the OS adds to a remapped AltGr.
    Suppress,
}

/// Decides one event. An event of an unmapped key costs a single table read.
#[inline(always)]
pub(crate) fn decide(table: &Table, held: &Held, event: KeyEvent) -> Action {
    if event.scan > 0xFF {
        return decide_synthesized(table, held, event);
    }
    let slot = hook_slot(event);
    if event.up {
        // The held state, not the table, decides what a key-up releases.
        return match held.slots[slot].get() {
            0 => Action::PassThrough,
            target => {
                held.slots[slot].set(0);
                if target == PASS_UNTIL_UP {
                    Action::PassThrough
                } else {
                    Action::Emit {
                        scancode: target,
                        up: true,
                    }
                }
            }
        };
    }
    let mapped = table.targets[slot].get();
    if mapped == 0 {
        return Action::PassThrough;
    }
    let scancode = match held.slots[slot].get() {
        0 => {
            held.slots[slot].set(mapped);
            mapped
        }
        PASS_UNTIL_UP => return Action::PassThrough,
        repeated => repeated,
    };
    Action::Emit {
        scancode,
        up: false,
    }
}

/// Events the OS makes up itself have a `scanCode` above 0xFF. On layouts with AltGr, Right Alt
/// is accompanied by a Left Ctrl. When Right Alt is remapped, that Ctrl has to go with it, or
/// the target key would arrive as Ctrl+key. Everything else passes.
#[cold]
fn decide_synthesized(table: &Table, held: &Held, event: KeyEvent) -> Action {
    if event.scan != HOOK_ALTGR_FAKE_CTRL {
        return Action::PassThrough;
    }
    let suppressed = &held.slots[SLOT_ALTGR_CTRL];
    if event.up {
        if suppressed.replace(0) != 0 {
            return Action::Suppress;
        }
    } else if table.targets[SLOT_RIGHT_ALT].get() != 0
        && held.slots[SLOT_RIGHT_ALT].get() != PASS_UNTIL_UP
    {
        suppressed.set(PASS_UNTIL_UP);
        return Action::Suppress;
    }
    Action::PassThrough
}

#[cfg(test)]
mod tests {
    use super::*;

    const A: u16 = 0x1E;
    const B: u16 = 0x30;
    const C: u16 = 0x2E;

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
    fn emit(scancode: u16, up: bool) -> Action {
        Action::Emit { scancode, up }
    }

    #[test]
    fn unmapped_keys_pass_through() {
        let (t, h) = (Table::build(&[(A, B)]).unwrap(), Held::new());
        for sc in [B, C, 0xE01E, 0xFF] {
            assert_eq!(decide(&t, &h, down(sc)), Action::PassThrough);
            assert_eq!(decide(&t, &h, up(sc)), Action::PassThrough);
        }
        assert!(h.drain().is_empty());
    }

    #[test]
    fn press_repeat_release() {
        let (t, h) = (Table::build(&[(A, B)]).unwrap(), Held::new());
        for _ in 0..3 {
            assert_eq!(decide(&t, &h, down(A)), emit(B, false));
        }
        assert_eq!(decide(&t, &h, up(A)), emit(B, true));
        assert_eq!(decide(&t, &h, up(A)), Action::PassThrough);
        assert!(h.drain().is_empty());
    }

    #[test]
    fn swap_is_single_pass() {
        let (t, h) = (Table::build(&[(A, B), (B, A)]).unwrap(), Held::new());
        assert_eq!(decide(&t, &h, down(A)), emit(B, false));
        assert_eq!(decide(&t, &h, down(B)), emit(A, false));
        assert_eq!(decide(&t, &h, up(A)), emit(B, true));
        assert_eq!(decide(&t, &h, up(B)), emit(A, true));
    }

    #[test]
    fn extended_and_plain_keys_are_distinct() {
        let (t, h) = (Table::build(&[(0xE048, A)]).unwrap(), Held::new());
        assert_eq!(decide(&t, &h, down(0x48)), Action::PassThrough);
        assert_eq!(decide(&t, &h, down(0xE048)), emit(A, false));
    }

    #[test]
    fn release_follows_the_press_when_the_table_changes() {
        let (t, h) = (Table::build(&[(A, B)]).unwrap(), Held::new());
        decide(&t, &h, down(A));
        t.copy_from(&Table::build(&[(A, C)]).unwrap());
        assert_eq!(decide(&t, &h, down(A)), emit(B, false));
        t.copy_from(&Table::empty());
        assert_eq!(decide(&t, &h, up(A)), emit(B, true));
        assert!(h.drain().is_empty());
    }

    #[test]
    fn drain_reports_each_held_target_once() {
        let (t, h) = (
            Table::build(&[(A, C), (B, C), (0xE048, 0xE050)]).unwrap(),
            Held::new(),
        );
        for sc in [A, B, 0xE048] {
            decide(&t, &h, down(sc));
        }
        assert!(h.is_target_down(C) && !h.is_target_down(A));
        assert_eq!(h.drain(), [C, 0xE050]);
        assert!(h.drain().is_empty());
        assert_eq!(decide(&t, &h, up(A)), Action::PassThrough);
    }

    #[test]
    fn key_held_before_its_mapping_acts_as_itself_until_released() {
        let (t, h) = (Table::build(&[(A, B)]).unwrap(), Held::new());
        h.pass_until_up(A);
        assert_eq!(decide(&t, &h, down(A)), Action::PassThrough);
        assert_eq!(decide(&t, &h, up(A)), Action::PassThrough);
        assert_eq!(decide(&t, &h, down(A)), emit(B, false));
        h.drain();
        h.pass_until_up(A);
        assert!(h.drain().is_empty());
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
            let (t, h) = (Table::build(&[(source, A)]).unwrap(), Held::new());
            assert_eq!(decide(&t, &h, ev(scan, extended, false)), emit(A, false));
            assert_eq!(decide(&t, &h, ev(scan, extended, true)), emit(A, true));
        }
        // ScrollLock and Break, NumLock and Pause must not be confused.
        let (t, h) = (Table::build(&[(0x46, A), (0x45, B)]).unwrap(), Held::new());
        let num_lock = KeyEvent {
            vk: VK_NUMLOCK,
            ..ev(0x45, false, false)
        };
        assert_eq!(decide(&t, &h, num_lock), emit(B, false));
        assert_eq!(decide(&t, &h, ev(0x46, true, false)), Action::PassThrough);
        assert_eq!(decide(&t, &h, ev(0x45, false, false)), Action::PassThrough);
    }

    #[test]
    fn altgr_companion_ctrl_follows_right_alt() {
        let ctrl = |up| ev(HOOK_ALTGR_FAKE_CTRL, false, up);
        let h = Held::new();
        let unmapped = Table::build(&[(0x1D, A)]).unwrap();
        assert_eq!(decide(&unmapped, &h, ctrl(false)), Action::PassThrough);
        assert_eq!(decide(&unmapped, &h, ctrl(true)), Action::PassThrough);

        let mapped = Table::build(&[(0xE038, A)]).unwrap();
        assert_eq!(decide(&mapped, &h, ctrl(false)), Action::Suppress);
        assert_eq!(decide(&mapped, &h, ctrl(true)), Action::Suppress);
        decide(&mapped, &h, ctrl(false));
        assert!(h.drain().is_empty());
        h.pass_until_up(0xE038);
        assert_eq!(decide(&mapped, &h, ctrl(false)), Action::PassThrough);
        // The fake Shift around numpad keys is never ours.
        let fake_shift = ev(0x22A, false, false);
        assert_eq!(decide(&mapped, &h, fake_shift), Action::PassThrough);
    }

    #[test]
    fn sources_round_trip() {
        let mut from = vec![A, 0x36, 0x45, 0xE037, 0xE048, SC_PAUSE];
        let pairs: Vec<_> = from.iter().map(|f| (*f, B)).collect();
        let mut sources: Vec<_> = Table::build(&pairs).unwrap().sources().collect();
        sources.sort_unstable();
        from.sort_unstable();
        assert_eq!(sources, from);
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
                    Table::build(pairs),
                    Err(PlatformError::InvalidMapping { .. })
                ),
                "{pairs:x?}"
            );
        }
        assert!(Table::build(&[]).is_ok());
    }
}
