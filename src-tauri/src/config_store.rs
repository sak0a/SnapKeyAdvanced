//! The config file: loading, legacy migration, atomic writes and backups.

use std::fs::{self, File};
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};

use snapkey_core::config::MAX_CONFIG_BYTES;
use snapkey_core::{
    parse_config_text, to_pretty_json, validate, Config, ErrorCode, ImportResult, Layout,
    MigrationReport, ValidationError,
};
use time::OffsetDateTime;

use crate::error::{AppError, Result};

/// Backups kept in the `backups` folder; older ones are deleted.
const MAX_BACKUPS: usize = 10;

pub struct ConfigStore {
    path: PathBuf,
    /// Where a v3 config may be. Only ever read.
    legacy_path: Option<PathBuf>,
    /// Layout with which a v3 config is interpreted.
    legacy_layout: Layout,
    config: Config,
    /// Handed out once by [`take_report`](Self::take_report).
    report: Option<MigrationReport>,
    /// Set when this run created the config; see [`take_created`](Self::take_created).
    created: bool,
    /// The next save replaces something worth keeping.
    backup_before_save: bool,
}

impl ConfigStore {
    /// Creates a store with the default config. Touches no files.
    pub fn new(dir: &Path, legacy_path: Option<PathBuf>, legacy_layout: Layout) -> Self {
        Self {
            path: dir.join("config.json"),
            legacy_path,
            legacy_layout,
            config: Config::default(),
            report: None,
            created: false,
            backup_before_save: false,
        }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn config(&self) -> &Config {
        &self.config
    }

    pub fn take_report(&mut self) -> Option<MigrationReport> {
        self.report.take()
    }

    /// True once after the config was created: on the first run, or from a v3 file.
    pub fn take_created(&mut self) -> bool {
        std::mem::take(&mut self.created)
    }

    /// Reads the config file. Creates it from a v3 file or the defaults when there is none, and
    /// replaces it (after a backup) when it is a v3 file or damaged.
    ///
    /// Fails only when files cannot be read or written; the previous config stays active then.
    pub fn load(&mut self) -> Result<()> {
        let result = self.try_load();
        if result.is_err() {
            // The file may be fine but locked, so a later save must not lose it.
            self.backup_before_save = true;
        }
        result
    }

    fn try_load(&mut self) -> Result<()> {
        let text = match read_text(&self.path) {
            Ok(text) => text,
            Err(e) if e.kind() == ErrorKind::NotFound => return self.first_run(),
            Err(e) => return Err(AppError::io("The configuration could not be read", &e)),
        };
        match parse_config_text(&text, self.legacy_layout) {
            ImportResult::Success {
                config,
                migration: None,
            } => {
                self.config = config;
                Ok(())
            }
            ImportResult::Success {
                config,
                migration: Some(report),
            } => {
                self.backup(&self.path, "migration")?;
                self.write(config)?;
                self.report = Some(report);
                self.created = true;
                Ok(())
            }
            ImportResult::Failure { errors } => {
                let backup = self.backup(&self.path, "damaged")?;
                self.write(Config::default())?;
                self.report = Some(recovery_report(
                    "The configuration file could not be used, so the defaults were restored",
                    &errors,
                    &backup,
                ));
                Ok(())
            }
        }
    }

    fn first_run(&mut self) -> Result<()> {
        let legacy = self
            .legacy_path
            .clone()
            .and_then(|path| Some((read_text(&path).ok()?, path)));
        let Some((text, path)) = legacy else {
            self.write(Config::default())?;
            self.created = true;
            return Ok(());
        };
        let (config, report) = match parse_config_text(&text, self.legacy_layout) {
            ImportResult::Success {
                config,
                migration: Some(report),
            } => {
                self.backup(&path, "v3")?;
                (config, Some(report))
            }
            ImportResult::Failure { errors } if errors[0].code != ErrorCode::UnrecognizedFormat => {
                let backup = self.backup(&path, "v3")?;
                let report = recovery_report(
                    "The version 3 configuration could not be read, so the defaults are used",
                    &errors,
                    &backup,
                );
                (Config::default(), Some(report))
            }
            // Not a v3 config: some other program's file.
            _ => (Config::default(), None),
        };
        self.write(config)?;
        self.report = report;
        self.created = true;
        Ok(())
    }

    /// Validates and persists `config`, then makes it the current one.
    pub fn save(
        &mut self,
        config: Config,
    ) -> Result<std::result::Result<(), Vec<ValidationError>>> {
        if let Err(errors) = validate(&config) {
            return Ok(Err(errors));
        }
        if self.backup_before_save {
            self.backup_current("import")?;
        }
        self.write(config)?;
        self.backup_before_save = false;
        Ok(Ok(()))
    }

    /// Replaces the config by the defaults after a backup.
    pub fn reset(&mut self) -> Result<&Config> {
        self.backup_current("reset")?;
        self.write(Config::default())?;
        self.backup_before_save = false;
        Ok(&self.config)
    }

    /// Notes that the user is importing, so the next save backs up what it replaces.
    pub fn import_started(&mut self) {
        self.backup_before_save = true;
    }

    fn write(&mut self, config: Config) -> Result<()> {
        write_atomic(&self.path, to_pretty_json(&config).as_bytes())
            .map_err(|e| AppError::io("The configuration could not be saved", &e))?;
        self.config = config;
        Ok(())
    }

    fn backup_current(&self, reason: &str) -> Result<()> {
        match self.path.try_exists() {
            Ok(false) => Ok(()),
            _ => self.backup(&self.path, reason).map(drop),
        }
    }

    /// Copies `source` to `backups/config-<UTC time>-<reason>.json` and drops old backups.
    fn backup(&self, source: &Path, reason: &str) -> Result<PathBuf> {
        let dir = self.path.with_file_name("backups");
        copy_to_backup(source, &dir, reason)
            .inspect(|_| prune_backups(&dir))
            .map_err(|e| AppError::io("The configuration could not be backed up", &e))
    }
}

fn recovery_report(what: &str, errors: &[ValidationError], backup: &Path) -> MigrationReport {
    MigrationReport {
        from_version: "unknown".into(),
        notes: vec![
            format!("{what}."),
            format!("The original content was saved to {}", backup.display()),
        ],
        dropped: errors.iter().take(20).map(ToString::to_string).collect(),
    }
}

/// Reads a text file, but not more than the parser accepts anyway. Invalid UTF-8 is replaced,
/// since v3 files may contain names in a legacy encoding.
pub fn read_text(path: &Path) -> std::io::Result<String> {
    let mut bytes = Vec::new();
    File::open(path)?
        .take(MAX_CONFIG_BYTES as u64 + 1)
        .read_to_end(&mut bytes)?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

/// Writes to a temporary file next to `path` and renames it, so `path` is never half-written.
pub fn write_atomic(path: &Path, data: &[u8]) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let mut name = path.file_name().unwrap_or_default().to_owned();
    name.push(format!(".{}.tmp", std::process::id()));
    let temp = path.with_file_name(name);
    let result = File::create(&temp)
        .and_then(|mut file| {
            file.write_all(data)?;
            file.sync_all()
        })
        .and_then(|()| fs::rename(&temp, path));
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

fn copy_to_backup(source: &Path, dir: &Path, reason: &str) -> std::io::Result<PathBuf> {
    fs::create_dir_all(dir)?;
    let mut time = OffsetDateTime::now_utc();
    loop {
        let target = dir.join(backup_name(time, reason));
        match File::create_new(&target) {
            Ok(mut file) => {
                let copied = File::open(source)
                    .and_then(|mut source| std::io::copy(&mut source, &mut file))
                    .and_then(|_| file.sync_all());
                if let Err(e) = copied {
                    drop(file);
                    let _ = fs::remove_file(&target);
                    return Err(e);
                }
                return Ok(target);
            }
            Err(e) if e.kind() == ErrorKind::AlreadyExists => {
                time += time::Duration::MILLISECOND;
            }
            Err(e) => return Err(e),
        }
    }
}

/// Sorts chronologically by name.
fn backup_name(t: OffsetDateTime, reason: &str) -> String {
    format!(
        "config-{:04}{:02}{:02}-{:02}{:02}{:02}-{:03}-{reason}.json",
        t.year(),
        u8::from(t.month()),
        t.day(),
        t.hour(),
        t.minute(),
        t.second(),
        t.millisecond()
    )
}

/// Best effort: a backup that cannot be deleted is no reason to fail.
fn prune_backups(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut names: Vec<String> = entries
        .filter_map(|e| e.ok()?.file_name().into_string().ok())
        .filter(|n| n.starts_with("config-") && n.ends_with(".json"))
        .collect();
    names.sort_unstable();
    let excess = names.len().saturating_sub(MAX_BACKUPS);
    for name in &names[..excess] {
        let _ = fs::remove_file(dir.join(name));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use snapkey_core::Binding;

    const LEGACY: &str = include_str!("../../legacy/config.json");

    struct Fixture {
        root: tempfile::TempDir,
    }

    impl Fixture {
        fn new() -> Self {
            Self {
                root: tempfile::tempdir().unwrap(),
            }
        }

        fn legacy(&self) -> PathBuf {
            self.root.path().join("config.json")
        }

        fn dir(&self) -> PathBuf {
            self.root.path().join("data")
        }

        fn config(&self) -> PathBuf {
            self.dir().join("config.json")
        }

        fn store(&self) -> ConfigStore {
            ConfigStore::new(&self.dir(), Some(self.legacy()), Layout::Qwerty)
        }

        fn write_config(&self, text: &str) {
            fs::create_dir_all(self.dir()).unwrap();
            fs::write(self.config(), text).unwrap();
        }

        fn backups(&self) -> Vec<PathBuf> {
            let Ok(entries) = fs::read_dir(self.dir().join("backups")) else {
                return Vec::new();
            };
            let mut paths: Vec<_> = entries.map(|e| e.unwrap().path()).collect();
            paths.sort();
            paths
        }
    }

    fn with_binding() -> Config {
        let mut config = Config::default();
        config.profiles[0].bindings.push(Binding {
            id: "b1".into(),
            from: "CapsLock".into(),
            to: "Escape".into(),
            enabled: true,
        });
        config
    }

    #[test]
    fn first_run_creates_defaults() {
        let f = Fixture::new();
        let mut store = f.store();
        store.load().unwrap();
        assert_eq!(store.config(), &Config::default());
        assert_eq!(store.take_report(), None);
        assert_eq!(
            fs::read_to_string(f.config()).unwrap(),
            to_pretty_json(&Config::default())
        );
        assert!(f.backups().is_empty());
    }

    #[test]
    fn first_run_migrates_the_legacy_file_and_leaves_it_alone() {
        let f = Fixture::new();
        fs::write(f.legacy(), LEGACY).unwrap();
        let mut store = f.store();
        store.load().unwrap();

        assert!(!store.config().profiles[0].groups.is_empty());
        assert!(store.take_report().is_some());
        assert_eq!(store.take_report(), None, "the report is returned once");
        assert_eq!(fs::read_to_string(f.legacy()).unwrap(), LEGACY);
        assert_eq!(fs::read_to_string(&f.backups()[0]).unwrap(), LEGACY);

        // The v4 file exists now, so the next start does not migrate again.
        let migrated = store.config().clone();
        let mut store = f.store();
        store.load().unwrap();
        assert_eq!(store.config(), &migrated);
        assert_eq!(store.take_report(), None);
    }

    #[test]
    fn unusable_legacy_files() {
        let f = Fixture::new();
        fs::write(f.legacy(), "{ broken").unwrap();
        let mut store = f.store();
        store.load().unwrap();
        assert_eq!(store.config(), &Config::default());
        assert!(!store.take_report().unwrap().dropped.is_empty());
        assert_eq!(fs::read_to_string(f.legacy()).unwrap(), "{ broken");

        let f = Fixture::new();
        fs::write(f.legacy(), r#"{"someOther":"program"}"#).unwrap();
        let mut store = f.store();
        store.load().unwrap();
        assert_eq!(store.take_report(), None);
    }

    #[test]
    fn existing_config_wins_over_the_legacy_file() {
        let f = Fixture::new();
        fs::write(f.legacy(), LEGACY).unwrap();
        f.write_config(&to_pretty_json(&with_binding()));
        let mut store = f.store();
        store.load().unwrap();
        assert_eq!(store.config(), &with_binding());
        assert_eq!(store.take_report(), None);
        assert!(f.backups().is_empty());
    }

    #[test]
    fn legacy_content_in_the_config_path_is_backed_up_and_converted() {
        let f = Fixture::new();
        f.write_config(LEGACY);
        let mut store = f.store();
        store.load().unwrap();
        assert!(store.take_report().is_some());
        assert_eq!(fs::read_to_string(&f.backups()[0]).unwrap(), LEGACY);
        assert!(fs::read_to_string(f.config())
            .unwrap()
            .contains("schemaVersion"));
    }

    #[test]
    fn damaged_config_is_backed_up_and_replaced() {
        for text in ["", "{ \"schemaVersion\": 4, ", "{\"schemaVersion\": 99}"] {
            let f = Fixture::new();
            f.write_config(text);
            let mut store = f.store();
            store.load().unwrap();
            assert_eq!(store.config(), &Config::default());
            assert!(!store.take_report().unwrap().notes.is_empty());
            assert_eq!(fs::read_to_string(&f.backups()[0]).unwrap(), text);
            f.store().load().unwrap();
            assert_eq!(f.backups().len(), 1);
        }
    }

    #[test]
    fn unreadable_config_is_an_error_and_is_kept() {
        let f = Fixture::new();
        // A directory in place of the file fails to open on every platform.
        fs::create_dir_all(f.config()).unwrap();
        let mut store = f.store();
        assert_eq!(store.load().unwrap_err().code, "ioError");
        assert!(store.save(with_binding()).is_err());
        assert!(f.config().is_dir());
    }

    #[test]
    fn save_is_atomic_and_validated() {
        let f = Fixture::new();
        let mut store = f.store();
        store.load().unwrap();
        store.save(with_binding()).unwrap().unwrap();
        let saved = fs::read_to_string(f.config()).unwrap();
        assert_eq!(saved, to_pretty_json(&with_binding()));

        let mut invalid = with_binding();
        invalid.active_profile_id = "missing".into();
        let errors = store.save(invalid).unwrap().unwrap_err();
        assert_eq!(errors[0].path, "/activeProfileId");
        assert_eq!(store.config(), &with_binding());
        assert_eq!(fs::read_to_string(f.config()).unwrap(), saved);

        // No temporary files stay behind, and plain saves make no backups.
        assert_eq!(fs::read_dir(f.dir()).unwrap().count(), 1);
    }

    #[test]
    fn failed_write_leaves_no_temporary_file() {
        let f = Fixture::new();
        fs::create_dir_all(f.config()).unwrap();
        assert!(write_atomic(&f.config(), b"x").is_err());
        assert_eq!(fs::read_dir(f.dir()).unwrap().count(), 1);
    }

    #[test]
    fn reset_and_import_back_up_the_previous_config() {
        let f = Fixture::new();
        let mut store = f.store();
        store.load().unwrap();
        store.save(with_binding()).unwrap().unwrap();
        assert_eq!(store.reset().unwrap(), &Config::default());
        assert_eq!(f.backups().len(), 1);
        assert_eq!(
            fs::read_to_string(&f.backups()[0]).unwrap(),
            to_pretty_json(&with_binding())
        );

        store.import_started();
        store.save(with_binding()).unwrap().unwrap();
        store.save(Config::default()).unwrap().unwrap();
        assert_eq!(f.backups().len(), 2, "only the first save after an import");
    }

    #[test]
    fn only_the_newest_backups_are_kept() {
        let f = Fixture::new();
        let mut store = f.store();
        store.load().unwrap();
        let unrelated = f.dir().join("backups").join("mine.txt");
        fs::create_dir_all(unrelated.parent().unwrap()).unwrap();
        fs::write(&unrelated, "").unwrap();
        let mut newest = Vec::new();
        for i in 0..MAX_BACKUPS + 5 {
            let mut config = Config::default();
            config.profiles[0].name = format!("Profile {i}");
            newest.push(to_pretty_json(&config));
            store.save(config).unwrap().unwrap();
            store.reset().unwrap();
        }
        assert!(unrelated.exists());
        let kept: Vec<_> = f
            .backups()
            .iter()
            .filter(|p| **p != unrelated)
            .map(|p| fs::read_to_string(p).unwrap())
            .collect();
        assert_eq!(kept, newest[5..]);
    }
}
