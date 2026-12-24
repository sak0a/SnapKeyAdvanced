//! Config v4: types, validation and import from text.

use crate::keys::key_by_code;
use crate::migrate::{migrate_legacy, MigrationReport};
use serde::ser::SerializeStruct;
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::Value;
use std::collections::HashSet;
use std::fmt;

/// The only schema version this crate reads and writes.
pub const SCHEMA_VERSION: u32 = 4;
/// Largest config text accepted by [`parse_config_text`], in bytes.
pub const MAX_CONFIG_BYTES: usize = 1024 * 1024;
/// Maximum number of profiles.
pub const MAX_PROFILES: usize = 32;
/// Maximum number of bindings per profile.
pub const MAX_BINDINGS: usize = 128;
/// Maximum number of key groups per profile.
pub const MAX_GROUPS: usize = 32;
/// Minimum number of keys per group.
pub const MIN_GROUP_KEYS: usize = 2;
/// Maximum number of keys per group.
pub const MAX_GROUP_KEYS: usize = 8;
/// Maximum length of profile and group names, in Unicode code points.
pub const MAX_NAME_CHARS: usize = 40;
/// Maximum length of a profile id.
pub const MAX_PROFILE_ID_CHARS: usize = 40;
/// Maximum length of binding and group ids, in Unicode code points.
pub const MAX_ID_CHARS: usize = 64;
/// Maximum number of app rules.
pub const MAX_APP_RULES: usize = 64;
/// Maximum length of an executable name in an app rule, in Unicode code points.
pub const MAX_EXE_CHARS: usize = 64;
/// Highest palette index a group may use.
pub const MAX_COLOR: u8 = 5;

/// A W3C `KeyboardEvent.code`. Membership in the key table is checked by [`validate`].
pub type KeyCode = String;

/// Keyboard layout: affects legends and the interpretation of legacy virtual keys only.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Layout {
    /// US QWERTY.
    #[default]
    Qwerty,
    /// German QWERTZ.
    Qwertz,
    /// French AZERTY.
    Azerty,
}

/// The layout setting: follow the operating system or force a [`Layout`].
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LayoutSetting {
    /// Follow the detected layout.
    #[default]
    Auto,
    /// Always [`Layout::Qwerty`].
    Qwerty,
    /// Always [`Layout::Qwertz`].
    Qwertz,
    /// Always [`Layout::Azerty`].
    Azerty,
}

impl LayoutSetting {
    /// The concrete layout to use. `detected_family` only matters for [`Auto`](Self::Auto),
    /// which falls back to QWERTY when it is `None`.
    pub fn resolve(self, detected_family: Option<Layout>) -> Layout {
        match self {
            Self::Auto => detected_family.unwrap_or(Layout::Qwerty),
            Self::Qwerty => Layout::Qwerty,
            Self::Qwertz => Layout::Qwertz,
            Self::Azerty => Layout::Azerty,
        }
    }
}

/// Classifies a layout by the legends of its Q, W, Y and Z keys, ignoring case. `legend_of`
/// takes a [`KeyCode`]. Layouts of no known family, such as Dvorak or Cyrillic, are `None`.
pub fn classify_layout_family<'a>(legend_of: impl Fn(&str) -> Option<&'a str>) -> Option<Layout> {
    let is = |code: &str, letter: &str| {
        legend_of(code).is_some_and(|legend| legend.eq_ignore_ascii_case(letter))
    };
    if is("KeyQ", "a") && is("KeyW", "z") {
        Some(Layout::Azerty)
    } else if is("KeyY", "z") && is("KeyZ", "y") {
        Some(Layout::Qwertz)
    } else if is("KeyQ", "q") && is("KeyW", "w") && is("KeyY", "y") && is("KeyZ", "z") {
        Some(Layout::Qwerty)
    } else {
        None
    }
}

/// UI theme.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    /// Follow the operating system.
    #[default]
    System,
    /// Always dark.
    Dark,
    /// Always light.
    Light,
}

/// Reduced-motion preference.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ReducedMotion {
    /// Follow the operating system.
    #[default]
    System,
    /// Always reduce motion.
    On,
    /// Never reduce motion.
    Off,
}

/// How a key group resolves several held members.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Resolution {
    /// The most recently pressed held member wins.
    #[default]
    LastInput,
    /// The earliest pressed held member wins.
    FirstInput,
    /// No member wins while two or more are held.
    Neutral,
}

/// The complete configuration file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Config {
    /// Always [`SCHEMA_VERSION`].
    pub schema_version: u32,
    /// Id of the profile the engine applies.
    pub active_profile_id: String,
    /// Application settings.
    pub settings: Settings,
    /// All profiles.
    pub profiles: Vec<Profile>,
    /// Per-application rules. Absent in files written before they existed.
    #[serde(default)]
    pub app_rules: Vec<AppRule>,
}

impl Config {
    /// The profile named by `active_profile_id`; always `Some` for a valid config.
    pub fn active_profile(&self) -> Option<&Profile> {
        self.profile(&self.active_profile_id)
    }

    /// The profile with this id.
    pub fn profile(&self, id: &str) -> Option<&Profile> {
        self.profiles.iter().find(|p| p.id == id)
    }
}

/// Application settings.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Settings {
    /// UI theme.
    pub theme: Theme,
    /// Keyboard layout used for legends.
    pub layout: LayoutSetting,
    /// Closing the window keeps the app in the tray.
    pub close_to_tray: bool,
    /// Start with the window hidden.
    pub start_minimized: bool,
    /// Reduced-motion preference.
    pub reduced_motion: ReducedMotion,
    /// Collect engine timing counters.
    pub diagnostics_enabled: bool,
}

/// A named set of bindings and groups.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Profile {
    /// Unique id matching `[a-z0-9-]{1,40}`.
    pub id: String,
    /// Display name.
    pub name: String,
    /// One-to-one key bindings.
    pub bindings: Vec<Binding>,
    /// Key groups. Live only in applications whose [`AppRule`] applies them.
    pub groups: Vec<KeyGroup>,
}

/// A one-to-one binding: `from` acts as `to`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Binding {
    /// Id, unique among the bindings of the profile.
    pub id: String,
    /// Physical key.
    pub from: KeyCode,
    /// Key it acts as.
    pub to: KeyCode,
    /// Disabled bindings are kept but have no effect.
    pub enabled: bool,
}

/// What the engine does while the application of an [`AppRule`] is in the foreground.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AppAction {
    /// Pass every key through untouched.
    Block,
    /// Apply the profile named by [`AppRule::profile_id`].
    Profile,
}

/// A rule for one application, identified by the file name of its executable.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AppRule {
    /// Id, unique among the rules.
    pub id: String,
    /// Lowercase executable file name without a path, e.g. `game.exe`.
    pub exe: String,
    /// What to do.
    pub action: AppAction,
    /// Present exactly for [`AppAction::Profile`]. The key is omitted otherwise, not `null`.
    #[serde(
        default,
        deserialize_with = "not_null",
        skip_serializing_if = "Option::is_none"
    )]
    pub profile_id: Option<String>,
    /// Apply the key groups of the profile to live input. No effect for [`AppAction::Block`].
    pub apply_groups: bool,
    /// Disabled rules are kept but have no effect.
    pub enabled: bool,
}

fn not_null<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<String>, D::Error> {
    String::deserialize(deserializer).map(Some)
}

/// A set of opposing keys of which at most one is down at a time.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct KeyGroup {
    /// Id, unique among the groups of the profile.
    pub id: String,
    /// Display name.
    pub name: String,
    /// Member keys.
    pub keys: Vec<KeyCode>,
    /// Resolution mode.
    pub resolution: Resolution,
    /// Palette index, `0..=5`.
    pub color: u8,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: Theme::System,
            layout: LayoutSetting::Auto,
            close_to_tray: true,
            start_minimized: false,
            reduced_motion: ReducedMotion::System,
            diagnostics_enabled: false,
        }
    }
}

impl Default for Config {
    fn default() -> Self {
        let group = |id: &str, name: &str, keys: [&str; 2], color| KeyGroup {
            id: id.into(),
            name: name.into(),
            keys: keys.map(String::from).into(),
            resolution: Resolution::LastInput,
            color,
        };
        Self {
            schema_version: SCHEMA_VERSION,
            active_profile_id: "default".into(),
            settings: Settings::default(),
            profiles: vec![Profile {
                id: "default".into(),
                name: "Default".into(),
                bindings: Vec::new(),
                groups: vec![
                    group("horizontal", "Horizontal", ["KeyA", "KeyD"], 0),
                    group("vertical", "Vertical", ["KeyW", "KeyS"], 1),
                ],
            }],
            app_rules: Vec::new(),
        }
    }
}

/// Stable machine-readable validation codes (serialized in snake_case).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    /// The text exceeds [`MAX_CONFIG_BYTES`].
    FileTooLarge,
    /// The text is not well-formed JSON.
    InvalidJson,
    /// Valid JSON that is neither a v4 nor a v3 config.
    UnrecognizedFormat,
    /// A field is not part of the schema.
    UnknownField,
    /// A required field is absent.
    MissingField,
    /// A field has the wrong type or an unsupported value.
    InvalidValue,
    /// `schemaVersion` is not 4.
    UnsupportedSchemaVersion,
    /// `activeProfileId` names no profile.
    ActiveProfileNotFound,
    /// There are no profiles.
    NoProfiles,
    /// More than [`MAX_PROFILES`] profiles.
    TooManyProfiles,
    /// More than [`MAX_BINDINGS`] bindings.
    TooManyBindings,
    /// More than [`MAX_GROUPS`] groups.
    TooManyGroups,
    /// An id is empty, too long or has forbidden characters.
    InvalidId,
    /// An id is already used in the same scope.
    DuplicateId,
    /// A name is empty, too long or has surrounding whitespace.
    InvalidName,
    /// A key code is not in the supported set.
    UnknownKey,
    /// `from` equals `to`.
    SelfBinding,
    /// Another enabled binding already uses the same `from`.
    DuplicateBinding,
    /// Fewer than [`MIN_GROUP_KEYS`] keys.
    TooFewGroupKeys,
    /// More than [`MAX_GROUP_KEYS`] keys.
    TooManyGroupKeys,
    /// A key is listed twice in one group.
    DuplicateGroupKey,
    /// A key already belongs to another group of the profile.
    KeyInMultipleGroups,
    /// The palette index is above [`MAX_COLOR`].
    InvalidColor,
    /// More than [`MAX_APP_RULES`] app rules.
    TooManyAppRules,
    /// Not a lowercase `.exe` file name of at most [`MAX_EXE_CHARS`] characters.
    InvalidExe,
    /// Another enabled app rule already names the same executable.
    DuplicateExe,
    /// An app rule with action `profile` has no `profileId`.
    ProfileRequired,
    /// An app rule with action `block` has a `profileId`.
    ProfileNotAllowed,
    /// The `profileId` of an app rule names no profile.
    ProfileNotFound,
}

/// One problem found in a config.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, thiserror::Error)]
#[error("{path}: {message}")]
pub struct ValidationError {
    /// JSON pointer to the offending value, e.g. `/profiles/0/bindings/2/from`; empty for
    /// the document itself.
    pub path: String,
    /// Stable code.
    pub code: ErrorCode,
    /// Human-readable English message.
    pub message: String,
}

impl ValidationError {
    pub(crate) fn new(
        path: impl Into<String>,
        code: ErrorCode,
        message: impl Into<String>,
    ) -> Self {
        Self {
            path: path.into(),
            code,
            message: message.into(),
        }
    }
}

/// Quotes untrusted text for a message, shortened so messages stay bounded.
pub(crate) fn quote(text: &str) -> String {
    format!("\"{}\"", shorten(text, 48))
}

pub(crate) fn shorten(text: &str, max: usize) -> String {
    match text.char_indices().nth(max) {
        Some((end, _)) => format!("{}...", &text[..end]),
        None => text.to_owned(),
    }
}

/// Collects errors relative to a path prefix.
struct Checker {
    prefix: String,
    errors: Vec<ValidationError>,
}

impl Checker {
    fn push(&mut self, path: impl fmt::Display, code: ErrorCode, message: impl Into<String>) {
        let path = format!("{}{path}", self.prefix);
        self.errors.push(ValidationError::new(path, code, message));
    }

    fn name(&mut self, path: impl fmt::Display, name: &str) {
        if name.trim().is_empty() {
            self.push(path, ErrorCode::InvalidName, "Name must not be empty");
        } else if name.trim() != name {
            self.push(
                path,
                ErrorCode::InvalidName,
                "Name must not start or end with whitespace",
            );
        } else if name.chars().count() > MAX_NAME_CHARS {
            self.push(
                path,
                ErrorCode::InvalidName,
                format!("Name must have at most {MAX_NAME_CHARS} characters"),
            );
        }
    }

    fn item_id<'a>(&mut self, path: impl fmt::Display, id: &'a str, seen: &mut HashSet<&'a str>) {
        if id.is_empty() || id.chars().count() > MAX_ID_CHARS {
            self.push(
                path,
                ErrorCode::InvalidId,
                format!("Id must have 1 to {MAX_ID_CHARS} characters"),
            );
        } else if !seen.insert(id) {
            self.duplicate_id(path, id);
        }
    }

    fn duplicate_id(&mut self, path: impl fmt::Display, id: &str) {
        self.push(
            path,
            ErrorCode::DuplicateId,
            format!("Id {} is used more than once", quote(id)),
        );
    }

    fn key(&mut self, path: impl fmt::Display, code: &str) -> bool {
        let known = key_by_code(code).is_some();
        if !known {
            self.push(
                path,
                ErrorCode::UnknownKey,
                format!("Unknown key code {}", quote(code)),
            );
        }
        known
    }

    fn profile(&mut self, profile: &Profile) {
        self.name("/name", &profile.name);
        self.bindings(&profile.bindings);
        self.groups(&profile.groups);
    }

    fn bindings(&mut self, bindings: &[Binding]) {
        if bindings.len() > MAX_BINDINGS {
            self.push(
                "/bindings",
                ErrorCode::TooManyBindings,
                format!("A profile can have at most {MAX_BINDINGS} bindings"),
            );
        }
        let mut ids = HashSet::new();
        let mut sources = HashSet::new();
        for (i, b) in bindings.iter().take(MAX_BINDINGS).enumerate() {
            let at = format!("/bindings/{i}");
            self.item_id(format_args!("{at}/id"), &b.id, &mut ids);
            let from_known = self.key(format_args!("{at}/from"), &b.from);
            self.key(format_args!("{at}/to"), &b.to);
            if from_known && b.from == b.to {
                self.push(
                    format_args!("{at}/to"),
                    ErrorCode::SelfBinding,
                    format!("{} cannot be bound to itself", b.from),
                );
            }
            if from_known && b.enabled && !sources.insert(b.from.as_str()) {
                self.push(
                    format_args!("{at}/from"),
                    ErrorCode::DuplicateBinding,
                    format!("{} already has an enabled binding", b.from),
                );
            }
        }
    }

    fn groups(&mut self, groups: &[KeyGroup]) {
        if groups.len() > MAX_GROUPS {
            self.push(
                "/groups",
                ErrorCode::TooManyGroups,
                format!("A profile can have at most {MAX_GROUPS} groups"),
            );
        }
        let mut ids = HashSet::new();
        let mut grouped = HashSet::new();
        for (i, g) in groups.iter().take(MAX_GROUPS).enumerate() {
            let at = format!("/groups/{i}");
            self.item_id(format_args!("{at}/id"), &g.id, &mut ids);
            self.name(format_args!("{at}/name"), &g.name);
            if g.keys.len() < MIN_GROUP_KEYS {
                self.push(
                    format_args!("{at}/keys"),
                    ErrorCode::TooFewGroupKeys,
                    format!("A group needs at least {MIN_GROUP_KEYS} keys"),
                );
            } else if g.keys.len() > MAX_GROUP_KEYS {
                self.push(
                    format_args!("{at}/keys"),
                    ErrorCode::TooManyGroupKeys,
                    format!("A group can have at most {MAX_GROUP_KEYS} keys"),
                );
            }
            let mut own = HashSet::new();
            for (k, code) in g.keys.iter().take(MAX_GROUP_KEYS).enumerate() {
                let path = format!("{at}/keys/{k}");
                if !self.key(&path, code) {
                    continue;
                }
                if !own.insert(code.as_str()) {
                    self.push(
                        &path,
                        ErrorCode::DuplicateGroupKey,
                        format!("{code} is listed more than once in this group"),
                    );
                } else if grouped.contains(code.as_str()) {
                    self.push(
                        &path,
                        ErrorCode::KeyInMultipleGroups,
                        format!("{code} already belongs to another group"),
                    );
                }
            }
            grouped.extend(own);
            if g.color > MAX_COLOR {
                self.push(
                    format_args!("{at}/color"),
                    ErrorCode::InvalidColor,
                    format!("Color must be between 0 and {MAX_COLOR}"),
                );
            }
        }
    }
}

impl Checker {
    fn app_rules(&mut self, config: &Config) {
        let rules = &config.app_rules;
        if rules.len() > MAX_APP_RULES {
            self.push(
                "/appRules",
                ErrorCode::TooManyAppRules,
                format!("At most {MAX_APP_RULES} app rules are supported"),
            );
        }
        let mut ids = HashSet::new();
        let mut apps = HashSet::new();
        for (i, rule) in rules.iter().take(MAX_APP_RULES).enumerate() {
            let at = format!("/appRules/{i}");
            self.item_id(format_args!("{at}/id"), &rule.id, &mut ids);
            if !is_exe_name(&rule.exe) {
                self.push(
                    format_args!("{at}/exe"),
                    ErrorCode::InvalidExe,
                    format!(
                        "Must be a lowercase file name such as \"game.exe\", without a path and with at most {MAX_EXE_CHARS} characters"
                    ),
                );
            } else if rule.enabled && !apps.insert(rule.exe.as_str()) {
                self.push(
                    format_args!("{at}/exe"),
                    ErrorCode::DuplicateExe,
                    format!("{} already has an enabled rule", quote(&rule.exe)),
                );
            }
            match (rule.action, &rule.profile_id) {
                (AppAction::Block, None) => {}
                (AppAction::Block, Some(_)) => self.push(
                    format_args!("{at}/profileId"),
                    ErrorCode::ProfileNotAllowed,
                    "A blocking rule cannot name a profile",
                ),
                (AppAction::Profile, None) => self.push(
                    format_args!("{at}/profileId"),
                    ErrorCode::ProfileRequired,
                    "The rule needs a profile",
                ),
                (AppAction::Profile, Some(id)) => {
                    if config.profile(id).is_none() {
                        self.push(
                            format_args!("{at}/profileId"),
                            ErrorCode::ProfileNotFound,
                            format!("No profile has the id {}", quote(id)),
                        );
                    }
                }
            }
        }
    }
}

/// A bare, lowercase `.exe` file name that Windows allows.
fn is_exe_name(exe: &str) -> bool {
    exe.chars().count() <= MAX_EXE_CHARS
        && exe
            .strip_suffix(".exe")
            .is_some_and(|stem| !stem.is_empty())
        && !exe.starts_with(char::is_whitespace)
        && !exe.contains(|c: char| c < ' ' || "\\/:*?\"<>|".contains(c))
        && exe.to_lowercase() == exe
}

fn is_profile_id(id: &str) -> bool {
    (1..=MAX_PROFILE_ID_CHARS).contains(&id.len())
        && id
            .bytes()
            .all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'-'))
}

/// Checks every rule of the v4 contract and reports all violations in document order.
///
/// Entries beyond a collection limit are not inspected; the limit itself is reported.
pub fn validate(config: &Config) -> Result<(), Vec<ValidationError>> {
    let mut c = Checker {
        prefix: String::new(),
        errors: Vec::new(),
    };
    if config.schema_version != SCHEMA_VERSION {
        c.errors.push(unsupported_version(config.schema_version));
    }
    if config.active_profile().is_none() {
        c.push(
            "/activeProfileId",
            ErrorCode::ActiveProfileNotFound,
            format!("No profile has the id {}", quote(&config.active_profile_id)),
        );
    }
    if config.profiles.is_empty() {
        c.push(
            "/profiles",
            ErrorCode::NoProfiles,
            "At least one profile is required",
        );
    } else if config.profiles.len() > MAX_PROFILES {
        c.push(
            "/profiles",
            ErrorCode::TooManyProfiles,
            format!("At most {MAX_PROFILES} profiles are supported"),
        );
    }
    let mut ids = HashSet::new();
    for (i, profile) in config.profiles.iter().take(MAX_PROFILES).enumerate() {
        c.prefix = format!("/profiles/{i}");
        c.profile_id(&profile.id);
        if !ids.insert(profile.id.as_str()) {
            c.duplicate_id("/id", &profile.id);
        }
        c.profile(profile);
    }
    c.prefix.clear();
    c.app_rules(config);
    c.finish()
}

/// Checks a single profile. Paths are relative to the profile, e.g. `/bindings/0/from`.
pub fn validate_profile(profile: &Profile) -> Result<(), Vec<ValidationError>> {
    let mut c = Checker {
        prefix: String::new(),
        errors: Vec::new(),
    };
    c.profile_id(&profile.id);
    c.profile(profile);
    c.finish()
}

impl Checker {
    fn profile_id(&mut self, id: &str) {
        if !is_profile_id(id) {
            self.push(
                "/id",
                ErrorCode::InvalidId,
                format!(
                    "Profile id must have 1 to {MAX_PROFILE_ID_CHARS} characters from a-z, 0-9 and -"
                ),
            );
        }
    }

    fn finish(self) -> Result<(), Vec<ValidationError>> {
        if self.errors.is_empty() {
            Ok(())
        } else {
            Err(self.errors)
        }
    }
}

fn unsupported_version(found: impl fmt::Display) -> ValidationError {
    ValidationError::new(
        "/schemaVersion",
        ErrorCode::UnsupportedSchemaVersion,
        format!(
            "Unsupported schema version {}; expected {SCHEMA_VERSION}",
            shorten(&found.to_string(), 48)
        ),
    )
}

/// Outcome of importing config text. Serializes to the `{ ok: true, .. } | { ok: false, .. }`
/// wire shape.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ImportResult {
    /// A valid config, with a report if it was converted from v3.
    Success {
        /// The validated config.
        config: Config,
        /// Present only for legacy input.
        migration: Option<MigrationReport>,
    },
    /// The text was rejected.
    Failure {
        /// At least one error.
        errors: Vec<ValidationError>,
    },
}

impl ImportResult {
    fn fail(error: ValidationError) -> Self {
        Self::Failure {
            errors: vec![error],
        }
    }
}

impl Serialize for ImportResult {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Success { config, migration } => {
                let mut s = serializer.serialize_struct("ImportResult", 3)?;
                s.serialize_field("ok", &true)?;
                s.serialize_field("config", config)?;
                s.serialize_field("migration", migration)?;
                s.end()
            }
            Self::Failure { errors } => {
                let mut s = serializer.serialize_struct("ImportResult", 2)?;
                s.serialize_field("ok", &false)?;
                s.serialize_field("errors", errors)?;
                s.end()
            }
        }
    }
}

/// Parses and validates config text, converting v3 files automatically.
///
/// A document with `schemaVersion` is treated as v4. One without it, but with a v3 section
/// (`groups`, `keymap` or `settings`) and no v4-only section, goes through
/// [`migrate_legacy`] with `layout`. `layout` is ignored for v4 input. A leading UTF-8 BOM
/// is accepted. Never panics; every problem is returned as a [`ValidationError`].
pub fn parse_config_text(text: &str, layout: Layout) -> ImportResult {
    if text.len() > MAX_CONFIG_BYTES {
        return ImportResult::fail(ValidationError::new(
            "",
            ErrorCode::FileTooLarge,
            format!("Config is larger than {} KiB", MAX_CONFIG_BYTES / 1024),
        ));
    }
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let value: Value = match serde_json::from_str(text) {
        Ok(value) => value,
        Err(e) => {
            return ImportResult::fail(ValidationError::new(
                "",
                ErrorCode::InvalidJson,
                format!("Invalid JSON: {e}"),
            ))
        }
    };

    let has = |key: &str| value.get(key).is_some();
    if let Some(version) = value.get("schemaVersion") {
        if version.as_u64() != Some(SCHEMA_VERSION.into()) {
            return ImportResult::fail(unsupported_version(version));
        }
    } else if !has("profiles") && !has("activeProfileId") {
        if !(has("groups") || has("keymap") || has("settings")) {
            return ImportResult::fail(ValidationError::new(
                "",
                ErrorCode::UnrecognizedFormat,
                "Not a SnapKey Advanced configuration",
            ));
        }
        return match migrate_legacy(&value, layout) {
            Ok((config, report)) => ImportResult::Success {
                config,
                migration: Some(report),
            },
            Err(errors) => ImportResult::Failure { errors },
        };
    }

    // Deserialize from the text, not `value`, so duplicate fields are still visible.
    match parse_v4(text) {
        Ok(config) => match validate(&config) {
            Ok(()) => ImportResult::Success {
                config,
                migration: None,
            },
            Err(errors) => ImportResult::Failure { errors },
        },
        Err(error) => ImportResult::fail(error),
    }
}

fn parse_v4(text: &str) -> Result<Config, ValidationError> {
    let mut de = serde_json::Deserializer::from_str(text);
    serde_path_to_error::deserialize(&mut de).map_err(|e| {
        let path = json_pointer(e.path());
        let message = e.inner().to_string();
        let code = if message.starts_with("unknown field") {
            ErrorCode::UnknownField
        } else if message.starts_with("missing field") {
            ErrorCode::MissingField
        } else {
            ErrorCode::InvalidValue
        };
        ValidationError::new(path, code, shorten(&message, 300))
    })
}

fn json_pointer(path: &serde_path_to_error::Path) -> String {
    use serde_path_to_error::Segment;
    let mut out = String::new();
    for segment in path.iter() {
        match segment {
            Segment::Seq { index } => out.push_str(&format!("/{index}")),
            Segment::Map { key } | Segment::Enum { variant: key } => {
                out.push('/');
                out.push_str(&shorten(key, 48).replace('~', "~0").replace('/', "~1"));
            }
            Segment::Unknown => {}
        }
    }
    out
}

/// Serializes a config the way it is stored on disk: indented JSON with a final newline.
pub fn to_pretty_json(config: &Config) -> String {
    let mut text = serde_json::to_string_pretty(config).expect("config has only string keys");
    text.push('\n');
    text
}
