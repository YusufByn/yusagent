//! yusAgent (YA-10, ticket 56): the fork's booleans in the global settings file, for the TUI
//! (`ClientSettings::ya_flag`; today `yaPanel`, the side panel shown or hidden). Read through the
//! settings manager (an unknown key lands in `Settings::extra`); written under the settings lock,
//! the rest of the file kept, like `_yus/settings/set`
//! (`pa-daemon/src/acp/ya_resources/settings.rs`). Listed in `docs/fork-changes.md`.

use std::path::Path;

use pa_core::settings::{FileSettingsStorage, SettingsManager, SettingsScope, SettingsStorage};
use serde_json::{json, Value};

/// With `set`, writes it and gives it back once written (`None`: not written); without, the value
/// the global settings hold (`None`: unset, or not a boolean).
pub(crate) fn flag(cwd: &Path, agent_dir: &Path, key: &str, set: Option<bool>) -> Option<bool> {
    if !key.is_empty() {
        return None; // Red.
    }
    if let Some(value) = set {
        return write(cwd, agent_dir, key, value).then_some(value);
    }
    SettingsManager::create(cwd, agent_dir)
        .global_settings()
        .extra
        .get(key)
        .and_then(Value::as_bool)
}

fn write(cwd: &Path, agent_dir: &Path, key: &str, value: bool) -> bool {
    let mut readable = true;
    let written =
        FileSettingsStorage::new(cwd, agent_dir).with_lock(SettingsScope::Global, &mut |current| {
            let mut document = match current.as_deref().map(serde_json::from_str::<Value>) {
                None => json!({}),
                Some(Ok(document)) if document.is_object() => document,
                Some(_) => {
                    readable = false;
                    return None;
                }
            };
            document[key] = json!(value);
            Some(format!(
                "{}\n",
                serde_json::to_string_pretty(&document).unwrap_or_default()
            ))
        });
    written.is_ok() && readable
}

#[cfg(test)]
mod tests {
    use super::flag;

    #[test]
    fn a_flag_is_written_and_read_back_and_the_other_keys_stay() {
        let dir = tempfile::TempDir::new().expect("temp dir");
        let agent_dir = dir.path().join("agent");
        std::fs::create_dir_all(&agent_dir).expect("agent dir");
        std::fs::write(agent_dir.join("settings.json"), "{\"theme\": \"dark\"}\n")
            .expect("settings file");
        assert_eq!(flag(dir.path(), &agent_dir, "yaPanel", None), None);
        assert_eq!(
            flag(dir.path(), &agent_dir, "yaPanel", Some(false)),
            Some(false)
        );
        assert_eq!(flag(dir.path(), &agent_dir, "yaPanel", None), Some(false));
        let content = std::fs::read_to_string(agent_dir.join("settings.json")).expect("read");
        let value: serde_json::Value = serde_json::from_str(&content).expect("parse");
        assert_eq!(value["yaPanel"], false);
        assert_eq!(value["theme"], "dark", "the other keys stay");
        assert_eq!(
            flag(dir.path(), &agent_dir, "yaPanel", Some(true)),
            Some(true)
        );
        assert_eq!(flag(dir.path(), &agent_dir, "yaPanel", None), Some(true));
    }

    #[test]
    fn an_unreadable_file_is_not_overwritten() {
        let dir = tempfile::TempDir::new().expect("temp dir");
        let agent_dir = dir.path().join("agent");
        std::fs::create_dir_all(&agent_dir).expect("agent dir");
        std::fs::write(agent_dir.join("settings.json"), "[1, 2]\n").expect("settings file");
        assert_eq!(flag(dir.path(), &agent_dir, "yaPanel", Some(false)), None);
        let content = std::fs::read_to_string(agent_dir.join("settings.json")).expect("read");
        assert_eq!(content, "[1, 2]\n");
    }
}
