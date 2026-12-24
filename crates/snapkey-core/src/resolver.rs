//! The state machine that turns key events into resolved key events.
//!
//! It is the only implementation of remapping and group resolution: the simulator and the live
//! engine both run on it. It is deterministic, knows no time, and never allocates while
//! processing events.
//!
//! An input key is mapped first and then belongs to the group of the key it acts as. Of each
//! group at most one member is down. A key that several input keys act as stays held until all
//! of them are released.

use crate::config::{Resolution, MAX_GROUPS};
use crate::plan::ProfilePlan;

const SLOTS: usize = 512;
const SC_PAUSE: u16 = 0xE11D;

/// Table slot of a set-1 scancode, or `None` if it is not one. No key has scancode 0, so
/// Pause, the one key with an `E1` prefix, gets that slot.
#[inline(always)]
fn slot(scancode: u16) -> Option<usize> {
    let low = usize::from(scancode & 0xFF);
    match scancode >> 8 {
        0 if low != 0 => Some(low),
        0xE0 => Some(0x100 | low),
        _ if scancode == SC_PAUSE => Some(0),
        _ => None,
    }
}

fn slot_scancode(slot: usize) -> u16 {
    match slot {
        0 => SC_PAUSE,
        s if s >= 0x100 => 0xE000 | (s & 0xFF) as u16,
        s => s as u16,
    }
}

/// A key event to emit.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct KeyOutput {
    /// Set-1 scancode.
    pub scancode: u16,
    /// `true` for press, `false` for release.
    pub down: bool,
}

/// The events one input event results in: at most one release followed by at most one press.
/// Dereferences to a slice.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Outputs {
    events: [KeyOutput; 2],
    len: u8,
}

impl Outputs {
    /// Largest number of events.
    pub const CAPACITY: usize = 2;

    #[inline(always)]
    fn push(&mut self, scancode: u16, down: bool) {
        self.events[usize::from(self.len)] = KeyOutput { scancode, down };
        self.len += 1;
    }

    #[inline(always)]
    fn one(scancode: u16, down: bool) -> Self {
        let mut outputs = Self::default();
        outputs.push(scancode, down);
        outputs
    }
}

impl std::ops::Deref for Outputs {
    type Target = [KeyOutput];

    #[inline(always)]
    fn deref(&self) -> &[KeyOutput] {
        &self.events[..usize::from(self.len)]
    }
}

/// What the plan says about a key.
#[derive(Debug, Clone, Copy, Default)]
struct Rule {
    /// What the key acts as; 0 for itself.
    target: u16,
    /// 1-based index of the group this key is in, looked up for targets; 0 for none.
    group: u8,
    tracked: bool,
}

#[derive(Debug, Clone, Copy, Default)]
struct Held {
    input: u16,
    target: u16,
}

/// Remaps keys and resolves key groups, see the [module documentation](self).
#[derive(Debug, Clone)]
pub struct Resolver {
    rules: [Rule; SLOTS],
    resolutions: [Resolution; MAX_GROUPS],
    /// The member of each group that is down; 0 for none.
    winners: [u16; MAX_GROUPS],
    /// Held input keys in press order. Each occurs once, so there is room for all of them.
    held: [Held; SLOTS],
    held_len: usize,
    /// Keys exempt from all rules until released.
    exempt: [bool; SLOTS],
}

impl Resolver {
    /// Builds a resolver with no key held.
    ///
    /// Plans of valid profiles are taken as they are. Otherwise the first remap of a key and
    /// the first group of a key win, and unusable scancodes and groups beyond the limit are
    /// skipped.
    pub fn new(plan: &ProfilePlan) -> Self {
        let mut rules = [Rule::default(); SLOTS];
        let mut resolutions = [Resolution::default(); MAX_GROUPS];
        for &(from, to) in &plan.remaps {
            let (Some(source), Some(target)) = (slot(from), slot(to)) else {
                continue;
            };
            if source != target && rules[source].target == 0 {
                rules[source].target = to;
                rules[source].tracked = true;
                // Releasing the source must not release a target that is held itself.
                rules[target].tracked = true;
            }
        }
        for (i, group) in plan.groups.iter().take(MAX_GROUPS).enumerate() {
            resolutions[i] = group.resolution;
            for rule in group.keys.iter().filter_map(|k| slot(*k)) {
                let rule = &mut rules[rule];
                if rule.group == 0 {
                    rule.group = i as u8 + 1;
                    rule.tracked = true;
                }
            }
        }
        Self {
            rules,
            resolutions,
            winners: [0; MAX_GROUPS],
            held: [Held::default(); SLOTS],
            held_len: 0,
            exempt: [false; SLOTS],
        }
    }

    /// Whether the plan involves this key as a remap source, a remap target or a group member.
    /// Events of all other keys only ever result in themselves and need not be passed in.
    #[inline(always)]
    pub fn tracks(&self, scancode: u16) -> bool {
        slot(scancode).is_some_and(|s| self.rules[s].tracked)
    }

    /// What a new press of this key would act as, if it is remapped and not exempt.
    pub fn remap_of(&self, scancode: u16) -> Option<u16> {
        let slot = slot(scancode)?;
        let target = self.rules[slot].target;
        (target != 0 && !self.exempt[slot]).then_some(target)
    }

    /// Whether this key is currently held and exempt from the rules, acting as itself. Its events
    /// must go straight to [`on_event`](Self::on_event), which keeps the key's ownership of its
    /// own output and reports whether the event still has to reach applications.
    #[inline(always)]
    pub fn is_exempt(&self, scancode: u16) -> bool {
        slot(scancode).is_some_and(|s| self.exempt[s])
    }

    /// All keys for which [`tracks`](Self::tracks) holds.
    pub fn tracked_keys(&self) -> impl Iterator<Item = u16> + '_ {
        (0..SLOTS)
            .filter(|s| self.rules[*s].tracked)
            .map(slot_scancode)
    }

    /// Whether this input key is held.
    #[inline]
    pub fn is_held(&self, scancode: u16) -> bool {
        self.held().iter().any(|h| h.input == scancode)
    }

    /// What the held input keys act as, in press order. Can contain a key more than once.
    pub fn held_targets(&self) -> impl Iterator<Item = u16> + '_ {
        self.held().iter().map(|h| h.target)
    }

    /// Whether this output key is down after resolution.
    #[inline]
    pub fn is_down(&self, scancode: u16) -> bool {
        match self.group_of(scancode) {
            Some(group) => self.winners[group] == scancode,
            None => self.is_target_held(scancode),
        }
    }

    /// Processes a press or release and returns the resulting changes.
    ///
    /// A press of a held key and a release of a key that is not held change nothing. Use
    /// [`repeat`](Self::repeat) for what auto-repeat should emit.
    #[inline]
    pub fn on_event(&mut self, scancode: u16, down: bool) -> Outputs {
        let Some(source) = slot(scancode) else {
            return Outputs::default();
        };
        if self.exempt[source] {
            self.exempt[source] = down;
            if down {
                return Outputs::one(scancode, down);
            }
            // The exempt key owns its own unchanged output. On release it gives that ownership
            // up, but the target only lifts when no other input key still acts as it. Checked
            // after clearing the flag above, so this key no longer counts as an owner itself.
            return if self.is_target_held(scancode) {
                Outputs::default()
            } else {
                Outputs::one(scancode, false)
            };
        }
        let position = self.held().iter().position(|h| h.input == scancode);
        let (target, was_held) = match (down, position) {
            (true, None) => {
                let target = match self.rules[source].target {
                    0 => scancode,
                    target => target,
                };
                let was_held = self.is_target_held(target);
                self.held[self.held_len] = Held {
                    input: scancode,
                    target,
                };
                self.held_len += 1;
                (target, was_held)
            }
            (false, Some(i)) => {
                let target = self.held[i].target;
                self.held.copy_within(i + 1..self.held_len, i);
                self.held_len -= 1;
                (target, true)
            }
            _ => return Outputs::default(),
        };

        let mut outputs = Outputs::default();
        // An event only ever affects its own target or, if that is in a group, the group.
        if let Some(group) = self.group_of(target) {
            let winner = self.resolve(group);
            let previous = std::mem::replace(&mut self.winners[group], winner);
            if winner != previous {
                if previous != 0 {
                    outputs.push(previous, false);
                }
                if winner != 0 {
                    outputs.push(winner, true);
                }
            }
        } else if was_held != self.is_target_held(target) {
            outputs.push(target, down);
        }
        outputs
    }

    /// What auto-repeat of a held input key emits: another press of the key it acts as, or
    /// nothing if that key is not down.
    #[inline]
    pub fn repeat(&self, scancode: u16) -> Outputs {
        match self.held().iter().find(|h| h.input == scancode) {
            Some(h) if self.is_down(h.target) => Outputs::one(h.target, true),
            _ => Outputs::default(),
        }
    }

    /// Exempts a key that went down before this resolver took over: it acts as itself and is
    /// invisible to groups until its release, which applications would otherwise never see.
    pub fn exempt_until_release(&mut self, scancode: u16) {
        if let Some(slot) = slot(scancode) {
            self.exempt[slot] = true;
        }
    }

    /// Forgets all held keys and returns those that are down and have to be released, each
    /// once. Exempt keys release themselves and are not included.
    pub fn release_all(&mut self) -> Vec<u16> {
        let mut down: Vec<u16> = self.held_targets().filter(|t| self.is_down(*t)).collect();
        down.sort_unstable();
        down.dedup();
        self.held_len = 0;
        self.winners = [0; MAX_GROUPS];
        self.exempt = [false; SLOTS];
        down
    }

    #[inline(always)]
    fn held(&self) -> &[Held] {
        &self.held[..self.held_len]
    }

    #[inline(always)]
    fn is_target_held(&self, scancode: u16) -> bool {
        // An exempt key owns its own output (it acts as itself), so it holds that target down
        // just like an input key remapped to it does.
        self.held().iter().any(|h| h.target == scancode)
            || slot(scancode).is_some_and(|s| self.exempt[s])
    }

    #[inline(always)]
    fn group_of(&self, scancode: u16) -> Option<usize> {
        let group = self.rules[slot(scancode)?].group;
        (group != 0).then(|| usize::from(group) - 1)
    }

    /// The member of `group` that should be down, or 0.
    fn resolve(&self, group: usize) -> u16 {
        let is_member = |t: &u16| self.group_of(*t) == Some(group);
        let mut members = self.held_targets().filter(is_member);
        let Some(first) = members.next() else {
            return 0;
        };
        // `last` counts another input key acting as a member as a newer press of it.
        let (mut last, mut conflict) = (first, false);
        for member in members {
            conflict |= member != first;
            last = member;
        }
        match self.resolutions[group] {
            _ if !conflict => first,
            Resolution::FirstInput => first,
            Resolution::LastInput => last,
            Resolution::Neutral => 0,
        }
    }
}
