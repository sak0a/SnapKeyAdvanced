//! The IPC commands of docs/CONTRACT.md. All run off the main thread.

use serde::de::DeserializeOwned;
use serde::{Serialize, Serializer};
use serde_json::Value;
use snapkey_core::{
    list_prohibition_advisories as core_advisories, to_pretty_json, Config, ErrorCode,
    ImportResult, Layout, LayoutSetting, MigrationReport, ProhibitionAdvisory, SimulationResult,
    ValidationError,
};
use snapkey_platform::RemapEngine;
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, FilePath};

use crate::app::{lock, publish, AppState};
use crate::config_store::{read_text, write_atomic};
use crate::elevation;
use crate::engine::EngineStatus;
use crate::error::{AppError, Result};
use crate::layout::{self, DetectedLayout};
use crate::system_remap::{Change, RemapPair, SystemRemapStatus};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    name: &'static str,
    version: String,
    platform: &'static str,
    config_path: String,
    capabilities: AppCapabilities,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppCapabilities {
    session_remap: bool,
    system_remap: bool,
    tray: bool,
    /// Per-application rules and live key groups work here (i.e. the session engine does).
    app_rules: bool,
}

#[derive(Serialize)]
pub struct LoadResult {
    config: Config,
    migration: Option<MigrationReport>,
}

/// `{ ok: true } | { ok: false, errors }`.
pub struct SaveResult(std::result::Result<(), Vec<ValidationError>>);

impl Serialize for SaveResult {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        #[derive(Serialize)]
        struct Wire<'a> {
            ok: bool,
            #[serde(skip_serializing_if = "Option::is_none")]
            errors: Option<&'a [ValidationError]>,
        }
        let errors = self.0.as_ref().err().map(Vec::as_slice);
        Wire {
            ok: errors.is_none(),
            errors,
        }
        .serialize(serializer)
    }
}

/// Deserializes an argument here rather than in Tauri, whose errors are plain strings.
fn argument<T: DeserializeOwned>(name: &str, value: Value) -> Result<T> {
    serde_json::from_value(value)
        .map_err(|e| AppError::new("invalidArgument", format!("Invalid {name}: {e}")))
}

/// Reads a v4 config from the UI with the parser's precise error paths.
fn parse_v4(value: &Value) -> std::result::Result<Config, Vec<ValidationError>> {
    match snapkey_core::parse_config_text(&value.to_string(), Layout::default()) {
        ImportResult::Success {
            config,
            migration: None,
        } => Ok(config),
        ImportResult::Success { .. } => Err(vec![ValidationError {
            path: "/schemaVersion".into(),
            code: ErrorCode::MissingField,
            message: "missing field `schemaVersion`".into(),
        }]),
        ImportResult::Failure { errors } => Err(errors),
    }
}

fn require(consent: Option<bool>) -> Result<()> {
    match consent {
        Some(true) => Ok(()),
        _ => Err(AppError::consent_required()),
    }
}

/// Runs something that waits for the user.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .unwrap_or_else(|e| Err(AppError::new("internalError", e.to_string())))
}

#[tauri::command(async)]
pub fn get_app_info(app: AppHandle, state: State<'_, AppState>) -> AppInfo {
    let capabilities = RemapEngine::capabilities();
    AppInfo {
        name: "SnapKey Advanced",
        version: app.package_info().version.to_string(),
        platform: std::env::consts::OS,
        config_path: lock(&state.store).path().display().to_string(),
        capabilities: AppCapabilities {
            session_remap: capabilities.session_remap,
            system_remap: capabilities.system_remap,
            tray: true,
            // App rules follow the foreground application, which needs the session engine.
            app_rules: capabilities.session_remap,
        },
    }
}

/// The display-only publisher advisories from the core. They block nothing.
#[tauri::command(async)]
pub fn list_prohibition_advisories() -> Vec<ProhibitionAdvisory> {
    core_advisories().to_vec()
}

#[tauri::command(async)]
pub fn load_config(app: AppHandle, state: State<'_, AppState>) -> Result<LoadResult> {
    let result = {
        let mut store = lock(&state.store);
        store.load()?;
        lock(&state.engine).config_changed(store.config());
        LoadResult {
            config: store.config().clone(),
            migration: store.take_report(),
        }
    };
    publish(&app);
    Ok(result)
}

#[tauri::command(async)]
pub fn save_config(
    app: AppHandle,
    state: State<'_, AppState>,
    config: Value,
) -> Result<SaveResult> {
    let config = match parse_v4(&config) {
        Ok(config) => config,
        Err(errors) => return Ok(SaveResult(Err(errors))),
    };
    let result = {
        let mut store = lock(&state.store);
        let result = store.save(config)?;
        lock(&state.engine).config_changed(store.config());
        result
    };
    publish(&app);
    Ok(SaveResult(result))
}

#[tauri::command(async)]
pub fn reset_config(app: AppHandle, state: State<'_, AppState>) -> Result<Config> {
    let config = {
        let mut store = lock(&state.store);
        let config = store.reset()?.clone();
        lock(&state.engine).config_changed(&config);
        config
    };
    publish(&app);
    Ok(config)
}

/// Parses text the user wants to import. The UI applies it with `save_config`.
fn import(state: &AppState, text: &str, layout: LayoutSetting) -> ImportResult {
    let result = snapkey_core::parse_config_text(text, layout::resolve(layout));
    if matches!(result, ImportResult::Success { .. }) {
        lock(&state.store).import_started();
    }
    result
}

#[tauri::command(async)]
pub fn parse_config_text(
    state: State<'_, AppState>,
    text: String,
    layout: Value,
) -> Result<ImportResult> {
    Ok(import(&state, &text, argument("layout", layout)?))
}

#[tauri::command]
pub async fn import_config_from_file(
    app: AppHandle,
    window: WebviewWindow,
    layout: Value,
) -> Result<Option<ImportResult>> {
    let layout = argument("layout", layout)?;
    blocking(move || {
        let picked = app
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("Import configuration")
            .add_filter("Configuration", &["json"])
            .blocking_pick_file();
        let Some(path) = to_path(picked)? else {
            return Ok(None);
        };
        let text = read_text(&path).map_err(|e| AppError::io("The file could not be read", &e))?;
        Ok(Some(import(&app.state::<AppState>(), &text, layout)))
    })
    .await
}

#[tauri::command]
pub async fn export_config_to_file(
    app: AppHandle,
    window: WebviewWindow,
    config: Value,
) -> Result<Option<String>> {
    let config = parse_v4(&config).map_err(|errors| AppError::invalid_config(&errors))?;
    blocking(move || {
        let picked = app
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("Export configuration")
            .set_file_name("snapkey-config.json")
            .add_filter("Configuration", &["json"])
            .blocking_save_file();
        let Some(path) = to_path(picked)? else {
            return Ok(None);
        };
        write_atomic(&path, to_pretty_json(&config).as_bytes())
            .map_err(|e| AppError::io("The file could not be written", &e))?;
        Ok(Some(path.display().to_string()))
    })
    .await
}

fn to_path(picked: Option<FilePath>) -> Result<Option<std::path::PathBuf>> {
    picked
        .map(FilePath::into_path)
        .transpose()
        .map_err(|e| AppError::new("ioError", e.to_string()))
}

#[tauri::command(async)]
pub fn simulate(profile: Value, events: Value) -> Result<SimulationResult> {
    let profile = argument("profile", profile)?;
    let events: Vec<_> = argument("events", events)?;
    Ok(snapkey_core::simulate(&profile, &events)?)
}

#[tauri::command(async)]
pub fn engine_status(state: State<'_, AppState>) -> EngineStatus {
    lock(&state.engine).status()
}

#[tauri::command(async)]
pub fn engine_start(
    app: AppHandle,
    state: State<'_, AppState>,
    consent: Option<bool>,
) -> Result<EngineStatus> {
    require(consent)?;
    let result = {
        let store = lock(&state.store);
        let mut engine = lock(&state.engine);
        engine.give_consent();
        engine.start(store.config()).map(|()| engine.status())
    };
    publish(&app);
    result
}

#[tauri::command(async)]
pub fn engine_stop(app: AppHandle, state: State<'_, AppState>) -> EngineStatus {
    let status = {
        let mut engine = lock(&state.engine);
        engine.stop();
        engine.status()
    };
    publish(&app);
    status
}

#[tauri::command]
pub async fn system_remap_status(app: AppHandle) -> Result<SystemRemapStatus> {
    // Waits while an elevation prompt is open.
    blocking(move || Ok(lock(&app.state::<AppState>().system_remap).status())).await
}

#[tauri::command]
pub async fn system_remap_apply(
    app: AppHandle,
    window: WebviewWindow,
    bindings: Value,
    consent: Option<bool>,
) -> Result<SystemRemapStatus> {
    require(consent)?;
    let bindings: Vec<RemapPair> = argument("bindings", bindings)?;
    change_system_remap(app, window, Change::apply(&bindings)?).await
}

#[tauri::command]
pub async fn system_remap_clear(
    app: AppHandle,
    window: WebviewWindow,
    consent: Option<bool>,
) -> Result<SystemRemapStatus> {
    require(consent)?;
    change_system_remap(app, window, Change::Clear).await
}

async fn change_system_remap(
    app: AppHandle,
    window: WebviewWindow,
    change: Change,
) -> Result<SystemRemapStatus> {
    #[cfg(windows)]
    let owner = window.hwnd().map_or(0, |h| h.0 as isize);
    #[cfg(not(windows))]
    let owner = {
        let _ = window;
        0
    };
    blocking(move || {
        let state = app.state::<AppState>();
        let mut system_remap = lock(&state.system_remap);
        system_remap.change(&change, |change| elevation::write(change, owner))?;
        Ok(system_remap.status())
    })
    .await
}

#[tauri::command(async)]
pub fn open_config_folder(state: State<'_, AppState>) -> Result<()> {
    let path = lock(&state.store).path().to_owned();
    let dir = path.parent().unwrap_or(&path);
    std::fs::create_dir_all(dir)
        .map_err(|e| AppError::io("The folder could not be created", &e))?;
    tauri_plugin_opener::open_path(dir, None::<&str>)
        .map_err(|e| AppError::new("ioError", format!("The folder could not be opened: {e}")))
}

#[tauri::command(async)]
pub fn detect_keyboard_layout() -> Option<DetectedLayout> {
    layout::detect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn save_result_wire_shape() {
        let wire = |r| serde_json::to_value(SaveResult(r)).unwrap();
        assert_eq!(wire(Ok(())), json!({ "ok": true }));
        let errors = parse_v4(&json!({ "schemaVersion": 5 })).unwrap_err();
        let failed = wire(Err(errors));
        assert_eq!(failed["ok"], json!(false));
        assert_eq!(failed["errors"][0]["path"], json!("/schemaVersion"));
    }

    #[test]
    fn saving_accepts_only_v4() {
        let config = serde_json::to_value(Config::default()).unwrap();
        assert_eq!(parse_v4(&config), Ok(Config::default()));
        assert!(parse_v4(&json!({ "groups": [] })).is_err());
        let mut unknown = config;
        unknown["extra"] = json!(1);
        assert_eq!(
            parse_v4(&unknown).unwrap_err()[0].code,
            ErrorCode::UnknownField
        );
    }

    #[test]
    fn consent_must_be_true() {
        assert!(require(Some(true)).is_ok());
        assert_eq!(require(Some(false)).unwrap_err().code, "consentRequired");
        assert_eq!(require(None).unwrap_err().code, "consentRequired");
    }
}
