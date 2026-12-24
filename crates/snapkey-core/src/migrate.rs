//! Conversion of v3 (`config.json`) files to config v4.

use crate::config::{
    quote, shorten, validate, Config, ErrorCode, KeyGroup, Layout, Resolution, Settings,
    ValidationError, MAX_COLOR, MAX_GROUPS, MAX_GROUP_KEYS, MAX_NAME_CHARS, MIN_GROUP_KEYS,
};
use crate::keys::key_by_legacy_vk;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::HashSet;

/// Longest `notes`/`dropped` list; further entries are only counted.
const MAX_REPORT_LINES: usize = 100;

/// What a migration did, for display to the user.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MigrationReport {
    /// `settings.version` of the source, or `"unknown"`.
    pub from_version: String,
    /// Conversions and assumptions worth knowing about.
    pub notes: Vec<String>,
    /// Source content that was not carried over.
    pub dropped: Vec<String>,
}

/// Appends lines up to a limit and summarizes the rest.
#[derive(Default)]
struct Lines {
    lines: Vec<String>,
    omitted: usize,
}

impl Lines {
    fn push(&mut self, line: String) {
        if self.lines.len() < MAX_REPORT_LINES {
            self.lines.push(line);
        } else {
            self.omitted += 1;
        }
    }

    fn finish(mut self) -> Vec<String> {
        if self.omitted > 0 {
            self.lines.push(format!("... and {} more", self.omitted));
        }
        self.lines
    }
}

#[derive(Default)]
struct Report {
    notes: Lines,
    dropped: Lines,
}

/// Converts a parsed v3 config, reading virtual keys according to `layout`.
///
/// Content that cannot be expressed is dropped and reported; the only error is a document
/// that is not a JSON object. The returned config always passes [`validate`].
pub fn migrate_legacy(
    json: &Value,
    layout: Layout,
) -> Result<(Config, MigrationReport), Vec<ValidationError>> {
    let Some(root) = json.as_object() else {
        return Err(vec![ValidationError::new(
            "",
            ErrorCode::UnrecognizedFormat,
            "A legacy config must be a JSON object",
        )]);
    };
    let mut report = Report::default();

    let from_version = migrate_settings(root.get("settings"), &mut report);
    let groups = migrate_groups(root.get("groups"), layout, &mut report);
    if root.contains_key("keymap") {
        report
            .dropped
            .push("keymap: key labels now come from the selected keyboard layout".into());
    }
    for key in root.keys() {
        if !matches!(key.as_str(), "settings" | "groups" | "keymap") {
            report.dropped.push(format!("Unknown field {}", quote(key)));
        }
    }

    let mut config = Config {
        settings: Settings {
            layout,
            ..Settings::default()
        },
        ..Config::default()
    };
    config.profiles[0].groups = groups;
    validate(&config)?;

    Ok((
        config,
        MigrationReport {
            from_version,
            notes: report.notes.finish(),
            dropped: report.dropped.finish(),
        },
    ))
}

/// Reports every setting (none has a v4 equivalent) and returns the source version.
fn migrate_settings(settings: Option<&Value>, report: &mut Report) -> String {
    let empty = Map::new();
    let settings = match settings {
        Some(Value::Object(map)) => map,
        Some(other) => {
            report.dropped.push(format!(
                "settings: expected an object, found {}",
                show(other)
            ));
            &empty
        }
        None => &empty,
    };
    for (key, value) in settings {
        let line = match key.as_str() {
            "version" => continue,
            "use_keyboard" => format!(
                "settings.use_keyboard = {}: the v3 input modes no longer exist",
                show(value)
            ),
            k if k.ends_with("_delay_ns") => format!(
                "settings.{} = {}: randomized delays are intentionally not carried over",
                shorten(k, 48),
                show(value)
            ),
            k => format!("Unknown setting {}", quote(k)),
        };
        report.dropped.push(line);
    }
    let version = match settings.get("version") {
        Some(Value::String(s)) => s.trim().to_owned(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    };
    if version.is_empty() {
        report
            .notes
            .push("The file does not state its version; it was read as v3".into());
        "unknown".into()
    } else {
        shorten(&version, 32)
    }
}

fn migrate_groups(groups: Option<&Value>, layout: Layout, report: &mut Report) -> Vec<KeyGroup> {
    let source = match groups {
        Some(Value::Array(items)) => items.as_slice(),
        Some(other) => {
            report
                .dropped
                .push(format!("groups: expected a list, found {}", show(other)));
            &[]
        }
        None => &[],
    };

    let mut result: Vec<KeyGroup> = Vec::new();
    let mut used = HashSet::new();
    for (i, item) in source.iter().enumerate() {
        let number = i + 1;
        let name = group_name(item.get("name"), number);
        let label = format!("Group {number} {}", quote(&name));
        if result.len() == MAX_GROUPS {
            report.dropped.push(format!(
                "{label}: a profile can have at most {MAX_GROUPS} groups"
            ));
            continue;
        }
        let Some(source_keys) = item.get("keys").and_then(Value::as_array) else {
            report.dropped.push(format!("{label}: it has no key list"));
            continue;
        };
        let keys = migrate_keys(source_keys, &label, layout, &used, report);
        if keys.len() < MIN_GROUP_KEYS {
            report.dropped.push(format!(
                "{label}: fewer than {MIN_GROUP_KEYS} usable keys remain"
            ));
            continue;
        }
        used.extend(keys.iter().copied());
        result.push(KeyGroup {
            id: format!("group-{number}"),
            name,
            keys: keys.into_iter().map(String::from).collect(),
            resolution: Resolution::LastInput,
            color: (result.len() % (usize::from(MAX_COLOR) + 1)) as u8,
        });
    }

    if result.is_empty() {
        report.notes.push("No key groups were imported".into());
    } else {
        report.notes.push(format!(
            "Imported {} key group(s) with last-input resolution, reading key codes as {}",
            result.len(),
            match layout {
                Layout::Qwerty => "QWERTY",
                Layout::Qwertz => "QWERTZ",
                Layout::Azerty => "AZERTY",
            }
        ));
        report.notes.push(
            "Key groups now work only in the offline simulator and are never applied to live input"
                .into(),
        );
    }
    result
}

fn migrate_keys(
    source: &[Value],
    label: &str,
    layout: Layout,
    used: &HashSet<&'static str>,
    report: &mut Report,
) -> Vec<&'static str> {
    let mut keys = Vec::new();
    for value in source {
        let vk = value.as_u64().and_then(|n| u16::try_from(n).ok());
        let Some(key) = vk.and_then(|vk| key_by_legacy_vk(vk, layout)) else {
            report
                .dropped
                .push(format!("{label}: unsupported key code {}", show(value)));
            continue;
        };
        let code = key.code;
        if keys.contains(&code) {
            report
                .dropped
                .push(format!("{label}: {code} is listed more than once"));
        } else if used.contains(code) {
            report
                .dropped
                .push(format!("{label}: {code} already belongs to another group"));
        } else if keys.len() == MAX_GROUP_KEYS {
            report.dropped.push(format!(
                "{label}: {code} exceeds the limit of {MAX_GROUP_KEYS} keys"
            ));
        } else {
            if matches!(vk, Some(0x10..=0x12)) {
                report.notes.push(format!(
                    "{label}: key code {} does not name a side and was read as {code}",
                    show(value)
                ));
            }
            keys.push(code);
        }
    }
    keys
}

fn group_name(value: Option<&Value>, number: usize) -> String {
    let name: String = value
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim()
        .chars()
        .take(MAX_NAME_CHARS)
        .collect();
    match name.trim_end() {
        "" => format!("Group {number}"),
        trimmed => trimmed.to_owned(),
    }
}

/// Short rendering of an untrusted value; containers are only named.
fn show(value: &Value) -> String {
    match value {
        Value::Array(_) => "a list".into(),
        Value::Object(_) => "an object".into(),
        other => shorten(&other.to_string(), 48),
    }
}
