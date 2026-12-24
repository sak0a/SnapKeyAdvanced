use serde::Serialize;
use snapkey_core::{SimError, ValidationError};
use snapkey_platform::PlatformError;

/// Rejection value of every command: `{ code, message }`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AppError {
    pub code: &'static str,
    pub message: String,
}

pub type Result<T> = std::result::Result<T, AppError>;

impl AppError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    pub fn io(what: &str, error: &std::io::Error) -> Self {
        Self::new("ioError", format!("{what}: {error}"))
    }

    pub fn invalid_config(errors: &[ValidationError]) -> Self {
        let first = errors.first().map(ToString::to_string).unwrap_or_default();
        Self::new("invalidConfig", format!("Invalid configuration: {first}"))
    }

    pub fn consent_required() -> Self {
        Self::new("consentRequired", "This action needs explicit consent")
    }
}

impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for AppError {}

impl From<PlatformError> for AppError {
    fn from(e: PlatformError) -> Self {
        Self::new(e.code(), e.to_string())
    }
}

impl From<SimError> for AppError {
    fn from(e: SimError) -> Self {
        let code = match e {
            SimError::TooManyEvents(_) => "tooManyEvents",
            SimError::UnknownKey { .. } => "unknownKey",
            SimError::InvalidProfile(_) => "invalidProfile",
        };
        Self::new(code, e.to_string())
    }
}
