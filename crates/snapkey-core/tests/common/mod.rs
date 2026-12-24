#![allow(dead_code)] // each test binary uses a subset

use snapkey_core::*;

pub fn binding(id: &str, from: &str, to: &str) -> Binding {
    Binding {
        id: id.into(),
        from: from.into(),
        to: to.into(),
        enabled: true,
    }
}

pub fn group(id: &str, keys: &[&str], resolution: Resolution) -> KeyGroup {
    KeyGroup {
        id: id.into(),
        name: id.into(),
        keys: keys.iter().map(|k| k.to_string()).collect(),
        resolution,
        color: 0,
    }
}

pub fn profile(bindings: Vec<Binding>, groups: Vec<KeyGroup>) -> Profile {
    Profile {
        id: "p".into(),
        name: "P".into(),
        bindings,
        groups,
    }
}

/// xorshift64*; deterministic so failures reproduce.
pub struct Rng(pub u64);

impl Rng {
    pub fn below(&mut self, n: usize) -> usize {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        (self.0.wrapping_mul(0x2545_F491_4F6C_DD1D) >> 33) as usize % n
    }
}
