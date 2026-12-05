//! Portable self-update: check the release feed, verify, swap the exe, restart.
//!
//! BELEN ships as a single portable executable with `data/` beside it, so an
//! update is a signed file swap, not an installer run — on macOS the
//! executable may sit inside a `BELEN.app`, and the bundle's version follows.
//! The feed is
//! `latest.json` on the GitHub release, signed with Ed25519; the public key is
//! compiled into this binary. Nothing checks or downloads unless the user asks
//! from the About tab — no unprompted network traffic.
//!
//! Restarting safely with the single-instance plugin: the old process spawns
//! the new exe with `--wait-pid=<pid>` and exits; the new process waits for
//! that PID before building the Tauri app, so the newcomer is never seen as a
//! duplicate instance.

use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Duration;

use futures_util::StreamExt;
use ring::digest::Context;
use ring::signature::{UnparsedPublicKey, ED25519};
use semver::Version;
use serde::{Deserialize, Serialize};

/// Stable asset URL of the newest release. `BELEN_UPDATE_FEED` overrides it so
/// a local rehearsal can serve the manifest from loopback (http is allowed
/// there; every other host must be https). Separate feeds per platform so a
/// Windows install can never be handed a macOS binary.
#[cfg(windows)]
pub const DEFAULT_FEED: &str =
    "https://github.com/mrlfarano/belen/releases/latest/download/latest.json";
#[cfg(target_os = "macos")]
pub const DEFAULT_FEED: &str =
    "https://github.com/mrlfarano/belen/releases/latest/download/latest-macos.json";
pub const RELEASE_PAGE: &str = "https://github.com/mrlfarano/belen/releases/latest";

/// Shown when a debug build tries to update; per platform because the build
/// command differs.
#[cfg(windows)]
const DEBUG_UPDATES_MESSAGE: &str =
    "updates are disabled in debug builds — build with scripts/build.ps1 -TauriBuild first";
#[cfg(target_os = "macos")]
const DEBUG_UPDATES_MESSAGE: &str =
    "updates are disabled in debug builds — build with `pnpm tauri build --no-bundle` first";

/// First line of every signed message; bump when the manifest format changes.
const SIGNING_PREFIX: &str = "BELEN-UPDATE-1";

/// Raw Ed25519 public key, 64 hex chars, written by `pnpm release init`.
/// `trim` at the use site — `str::trim` is not callable in const context.
const PUBLIC_KEY_HEX: &str = include_str!("../update.pubkey");

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub version: String,
    pub url: String,
    pub sha256: String,
    #[serde(default)]
    pub notes: Option<String>,
    pub signature: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub notes: Option<String>,
    pub url: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckResult {
    pub current: String,
    pub available: Option<UpdateInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyProgress {
    pub received: u64,
    pub total: Option<u64>,
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(180))
        .connect_timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())
}

fn feed_url() -> String {
    std::env::var("BELEN_UPDATE_FEED").unwrap_or_else(|_| DEFAULT_FEED.to_string())
}

fn signed_message(version: &str, sha256: &str) -> Vec<u8> {
    format!("{SIGNING_PREFIX}\n{version}\n{sha256}").into_bytes()
}

fn decode_hex(input: &str) -> Result<Vec<u8>, String> {
    let text = input.trim();
    if text.len() % 2 != 0 {
        return Err("hex input has an odd length".to_string());
    }
    (0..text.len() / 2)
        .map(|i| {
            u8::from_str_radix(&text[2 * i..2 * i + 2], 16)
                .map_err(|e| format!("invalid hex at byte {i}: {e}"))
        })
        .collect()
}

fn verify_signature(key_hex: &str, message: &[u8], signature_hex: &str) -> Result<(), String> {
    let key = decode_hex(key_hex)?;
    if key.len() != 32 {
        return Err(format!("public key must be 32 bytes, got {}", key.len()));
    }
    let signature = decode_hex(signature_hex)?;
    if signature.len() != 64 {
        return Err(format!("signature must be 64 bytes, got {}", signature.len()));
    }
    let verifier = UnparsedPublicKey::new(&ED25519, key);
    verifier
        .verify(message, &signature)
        .map_err(|_| "signature does not match this manifest (or this app's key)".to_string())
}

/// The signature covers exactly `BELEN-UPDATE-1`, the version and the hash —
/// never the URL or notes, which are advisory.
pub fn verify_manifest(manifest: &Manifest) -> Result<(), String> {
    let message = signed_message(&manifest.version, &manifest.sha256);
    verify_signature(PUBLIC_KEY_HEX.trim(), &message, &manifest.signature)
}

fn parse_version(text: &str) -> Result<Version, String> {
    let cleaned = text.trim().trim_start_matches('v');
    Version::parse(cleaned).map_err(|e| format!("invalid version {cleaned:?}: {e}"))
}

fn is_newer(candidate: &str, current: &str) -> Result<bool, String> {
    Ok(parse_version(candidate)? > parse_version(current)?)
}

/// Updates are release-build only: `tauri dev` binaries would otherwise try to
/// overwrite the source tree's target exe.
fn ensure_updatable() -> Result<(), String> {
    if cfg!(debug_assertions) {
        return Err(DEBUG_UPDATES_MESSAGE.to_string());
    }
    Ok(())
}

fn validate_url(raw: &str) -> Result<reqwest::Url, String> {
    let url = reqwest::Url::parse(raw).map_err(|e| format!("invalid update URL {raw:?}: {e}"))?;
    let host = url.host_str().unwrap_or_default();
    let loopback = host == "localhost" || host == "[::1]" || host.starts_with("127.0.0.");
    if url.scheme() != "https" && !loopback {
        return Err(format!("update URL must be https, got {raw:?}"));
    }
    Ok(url)
}

async fn fetch_manifest() -> Result<Manifest, String> {
    let url = feed_url();
    let response = client()?
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("could not reach the update feed: {e}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "no update manifest at {url} (HTTP {}) — publish one with \"pnpm release publish\", or download from {RELEASE_PAGE}",
            response.status()
        ));
    }
    let bytes = response
        .bytes()
        .await
        .map_err(|e| format!("could not read the update manifest: {e}"))?;
    serde_json::from_slice(&bytes).map_err(|e| format!("update manifest is not valid JSON: {e}"))
}

pub async fn check() -> Result<CheckResult, String> {
    let manifest = fetch_manifest().await?;
    verify_manifest(&manifest)?;
    let current = env!("CARGO_PKG_VERSION").to_string();
    let available = if is_newer(&manifest.version, &current)? {
        Some(UpdateInfo {
            version: manifest.version,
            notes: manifest.notes,
            url: manifest.url,
        })
    } else {
        None
    };
    Ok(CheckResult { current, available })
}

/// Download, hash-verify and swap the exe. The URL always comes from the
/// re-fetched, re-verified manifest — never from the webview.
pub async fn apply(
    on_progress: &mut (dyn FnMut(ApplyProgress) + Send),
) -> Result<UpdateInfo, String> {
    ensure_updatable()?;

    let manifest = fetch_manifest().await?;
    verify_manifest(&manifest)?;

    let current = parse_version(env!("CARGO_PKG_VERSION"))?;
    let latest = parse_version(&manifest.version)?;
    if latest <= current {
        return Err(format!(
            "the feed's version ({}) is not newer than the running one ({current})",
            manifest.version
        ));
    }

    let url = validate_url(&manifest.url)?;
    let exe = std::env::current_exe().map_err(|e| format!("cannot locate the executable: {e}"))?;
    let dir = exe
        .parent()
        .ok_or("executable has no parent directory")?
        .to_path_buf();
    let (new_path, old_path) = staged_paths(&exe)?;

    let response = client()?
        .get(url)
        .send()
        .await
        .map_err(|e| format!("download failed: {e}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "download failed: HTTP {} from {}",
            response.status(),
            manifest.url
        ));
    }

    let total = response.content_length();
    let mut file = File::create(&new_path)
        .map_err(|e| format!("cannot write beside the executable ({dir:?}): {e}"))?;
    let mut hasher = Context::new(&ring::digest::SHA256);
    let mut received: u64 = 0;
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| {
            let _ = fs::remove_file(&new_path);
            format!("download interrupted: {e}")
        })?;
        hasher.update(&chunk);
        if let Err(e) = file.write_all(&chunk) {
            let _ = fs::remove_file(&new_path);
            return Err(format!("cannot write the downloaded exe: {e}"));
        }
        received += chunk.len() as u64;
        on_progress(ApplyProgress {
            received,
            total,
        });
    }
    if let Err(e) = file.flush() {
        let _ = fs::remove_file(&new_path);
        return Err(format!("cannot flush the downloaded exe: {e}"));
    }
    drop(file);

    let sha256 = hex_lower(&hasher.finish().as_ref());
    if !sha256.eq_ignore_ascii_case(&manifest.sha256) {
        let _ = fs::remove_file(&new_path);
        return Err(format!(
            "the downloaded exe failed verification (sha256 {sha256}, expected {}) — update refused, nothing was changed",
            manifest.sha256
        ));
    }

    // `File::create` wrote 0644; without the running exe's mode the relaunch
    // after the swap fails with Permission denied.
    #[cfg(unix)]
    if let Err(e) = copy_permissions(&exe, &new_path) {
        let _ = fs::remove_file(&new_path);
        return Err(e);
    }

    swap(&exe, &new_path, &old_path)?;
    // Inside a bundle the app is more than its executable: Finder and
    // LaunchServices read the version from the bundle's plist, so it follows.
    if let Some(bundle) = crate::keys::app_bundle_of(&exe) {
        set_bundle_version(&bundle, &manifest.version);
    }
    Ok(UpdateInfo {
        version: manifest.version,
        notes: manifest.notes,
        url: manifest.url,
    })
}

/// The downloaded file and the parked old image, named after the running
/// executable itself: `BELEN.exe` → `BELEN.exe.new`/`.old`; a bare `BELEN`
/// → `BELEN.new`/`.old`.
fn staged_paths(exe: &Path) -> Result<(PathBuf, PathBuf), String> {
    let name = exe.file_name().ok_or("executable has no file name")?;
    let dir = exe.parent().ok_or("executable has no parent directory")?;
    let mut new_name = name.to_os_string();
    new_name.push(".new");
    let mut old_name = name.to_os_string();
    old_name.push(".old");
    Ok((dir.join(new_name), dir.join(old_name)))
}

/// Rename-based swap: a running exe cannot be deleted on Windows, but it can
/// be renamed — so move the old image aside, slide the new one in, and roll
/// back if the second rename fails.
fn swap(exe: &Path, new_path: &Path, old_path: &Path) -> Result<(), String> {
    let _ = fs::remove_file(old_path);
    fs::rename(exe, old_path).map_err(|e| format!("could not move the running exe aside: {e}"))?;
    if let Err(e) = fs::rename(new_path, exe) {
        let _ = fs::rename(old_path, exe);
        return Err(format!("could not move the new exe into place (rolled back): {e}"));
    }
    Ok(())
}

/// Write `version` into a bundle's `Info.plist` — the two keys Finder,
/// Spotlight and LaunchServices read. Best effort: a bundle without a plist,
/// or one Tauri did not write, keeps a stale number in Get Info and nothing
/// worse; the update itself never fails on this.
fn set_bundle_version(bundle: &Path, version: &str) {
    let path = bundle.join("Contents").join("Info.plist");
    let Ok(original) = fs::read_to_string(&path) else {
        return;
    };
    let patched = ["CFBundleShortVersionString", "CFBundleVersion"]
        .into_iter()
        .fold(original.clone(), |text, key| replace_plist_value(&text, key, version));
    if patched != original {
        let _ = fs::write(&path, patched);
    }
}

/// The `<string>` right after `<key>key</key>`, given a new value. Textual on
/// purpose — Tauri writes the plist as XML and a version is digits and dots —
/// and strict about the shape: a key that is missing, or followed by anything
/// but a string, leaves the text as it is.
fn replace_plist_value(plist: &str, key: &str, value: &str) -> String {
    let tag = format!("<key>{key}</key>");
    let Some(start) = plist.find(&tag) else {
        return plist.to_string();
    };
    let after = plist[start + tag.len()..].trim_start();
    let Some(body) = after.strip_prefix("<string>") else {
        return plist.to_string();
    };
    let Some(len) = body.find("</string>") else {
        return plist.to_string();
    };
    let from = plist.len() - body.len();
    format!("{}{value}{}", &plist[..from], &body[len..])
}

/// Copy the running executable's permission mode onto the downloaded file, so
/// the swapped-in version is as runnable as the one it replaces.
#[cfg(unix)]
fn copy_permissions(from: &Path, to: &Path) -> Result<(), String> {
    let mode = fs::metadata(from)
        .map_err(|e| format!("cannot read the running exe's permissions: {e}"))?
        .permissions();
    fs::set_permissions(to, mode)
        .map_err(|e| format!("cannot set the new exe's permissions: {e}"))
}

/// Record what the next launch should report. The marker doubles as the user's
/// visible confirmation that the whole update loop worked.
pub fn write_applied_note(version: &str) {
    if let Ok(root) = crate::keys::data_root() {
        let note = serde_json::json!({ "version": version, "appliedAt": now_millis() });
        let _ = fs::write(root.join("update.json"), note.to_string());
    }
}

/// Consume the applied-update marker, if one is pending.
pub fn take_applied_note() -> Option<String> {
    let root = crate::keys::data_root().ok()?;
    let path = root.join("update.json");
    let text = fs::read_to_string(path).ok()?;
    let _ = fs::remove_file(root.join("update.json"));
    let note: serde_json::Value = serde_json::from_str(&text).ok()?;
    note.get("version").and_then(|v| v.as_str()).map(String::from)
}

/// Called before anything else on every launch: clear a previous update's
/// leftovers, and if this launch is the handoff (`--wait-pid=`), wait for the
/// old process to exit so the single-instance plugin never sees both of us.
pub fn handle_startup_args() {
    cleanup_leftovers();
    if let Some(pid) = std::env::args()
        .find_map(|a| a.strip_prefix("--wait-pid=").map(String::from))
        .and_then(|v| v.parse::<u32>().ok())
    {
        wait_for_process_exit(pid);
    }
}

fn cleanup_leftovers() {
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    if let Ok((new_path, old_path)) = staged_paths(&exe) {
        let _ = fs::remove_file(old_path);
        let _ = fs::remove_file(new_path);
    }
}

/// Spawn the freshly installed exe and let the caller exit; the child waits
/// for `after_pid` before coming up.
pub fn relaunch(after_pid: u32) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| format!("cannot locate the executable: {e}"))?;
    std::process::Command::new(&exe)
        .arg(format!("--wait-pid={after_pid}"))
        .spawn()
        .map_err(|e| format!("could not start the new version: {e}"))?;
    Ok(())
}

#[cfg(windows)]
fn wait_for_process_exit(pid: u32) {
    use windows::Win32::Foundation::{CloseHandle, WAIT_OBJECT_0};
    use windows::Win32::System::Threading::{
        OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE,
    };

    const HANDOFF_TIMEOUT_MS: u32 = 30_000;

    unsafe {
        // If the old process is already gone, OpenProcess fails and we are done.
        let Ok(handle) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) else {
            return;
        };
        let waited = WaitForSingleObject(handle, HANDOFF_TIMEOUT_MS);
        let _ = CloseHandle(handle);
        if waited == WAIT_OBJECT_0 {
            return;
        }
        // Timed out: the old instance is hung. Proceed anyway — the
        // single-instance plugin will send the newcomer home rather than let
        // two windows fight.
    }
}

#[cfg(target_os = "macos")]
fn wait_for_process_exit(pid: u32) {
    // Poll kill(pid, 0): signal 0 is not delivered, it only checks the process
    // exists. Same cap as Windows; on timeout proceed anyway — the
    // single-instance plugin will send the newcomer home rather than let two
    // windows fight.
    const HANDOFF_TIMEOUT_MS: u64 = 30_000;
    const POLL_MS: u64 = 25;

    let deadline = std::time::Instant::now() + Duration::from_millis(HANDOFF_TIMEOUT_MS);
    while unsafe { libc::kill(pid as libc::pid_t, 0) } == 0 {
        if std::time::Instant::now() >= deadline {
            return;
        }
        std::thread::sleep(Duration::from_millis(POLL_MS));
    }
}

fn now_millis() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn hex_lower(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    // Throwaway Ed25519 identity generated with Node (the same code path as
    // `pnpm release sign`), proving the Node-signed format verifies here.
    const TEST_KEY_HEX: &str = "50c1c9edc6c3ffe34ce3525d86a8f74d89990b9f2edb9fd8b6708771c63997f9";
    const TEST_SIG_HEX: &str = "b80a28a77bf57735ba6e2a3649c413c09688a305617adb6c7cfbe43589386ca73a06bfd6d23122d8a40a148d026483908dd4b28b298c5521507d7a10bbd36800";

    fn test_message(version: &str) -> Vec<u8> {
        // The payload the Node vector was signed over: prefix, version, hash.
        signed_message(version, &"ab".repeat(32))
    }

    #[test]
    fn node_signed_vector_verifies() {
        verify_signature(TEST_KEY_HEX, &test_message("0.2.0"), TEST_SIG_HEX).expect("valid vector");
    }

    #[test]
    fn tampered_message_is_rejected() {
        let tampered = test_message("0.2.1");
        assert!(verify_signature(TEST_KEY_HEX, &tampered, TEST_SIG_HEX).is_err());
    }

    #[test]
    fn wrong_key_is_rejected() {
        let other = "26aa645b14e8bc52babbded398056c61d8120a3095f79ec04452abad2f587fb1";
        assert!(verify_signature(other, &test_message("0.2.0"), TEST_SIG_HEX).is_err());
    }

    #[test]
    fn truncated_signature_is_rejected() {
        assert!(verify_signature(TEST_KEY_HEX, &test_message("0.2.0"), &TEST_SIG_HEX[..16]).is_err());
    }

    #[test]
    fn committed_key_is_well_formed() {
        let key = decode_hex(PUBLIC_KEY_HEX.trim()).expect("hex");
        assert_eq!(key.len(), 32, "committed update key must be 32 raw bytes");
    }

    #[test]
    fn signed_message_format_is_stable() {
        assert_eq!(
            signed_message("0.2.0", "deadbeef"),
            b"BELEN-UPDATE-1\n0.2.0\ndeadbeef".to_vec()
        );
    }

    #[test]
    fn version_comparison() {
        assert!(is_newer("0.2.0", "0.1.0").unwrap());
        assert!(is_newer("v0.2.0", "0.1.0").unwrap(), "leading v allowed");
        assert!(is_newer("0.10.0", "0.9.9").unwrap(), "numeric, not lexical");
        assert!(is_newer("0.1.1", "0.1.0").unwrap());
        assert!(!is_newer("0.1.0", "0.1.0").unwrap());
        assert!(!is_newer("0.1.0", "0.2.0").unwrap());
        assert!(is_newer("0.2.0", "0.2.0-rc.1").unwrap(), "release beats pre-release");
        assert!(!is_newer("0.2.0-rc.1", "0.2.0").unwrap());
        assert!(is_newer("0.2.0", "0.1.0").is_ok());
        assert!(is_newer("not-a-version", "0.1.0").is_err());
    }

    #[test]
    fn url_rules() {
        assert!(validate_url("https://example.com/BELEN.exe").is_ok());
        assert!(validate_url("http://127.0.0.1:8788/BELEN.exe").is_ok(), "loopback rehearsal");
        assert!(validate_url("http://localhost:9000/latest").is_ok());
        assert!(validate_url("http://example.com/BELEN.exe").is_err(), "plain http refused");
        assert!(validate_url("ftp://example.com/BELEN.exe").is_err());
        assert!(validate_url("not a url").is_err());
    }

    #[test]
    fn decode_hex_roundtrip() {
        assert_eq!(decode_hex("00ff10").unwrap(), vec![0x00, 0xff, 0x10]);
        assert!(decode_hex("abc").is_err());
        assert!(decode_hex("zz").is_err());
    }

    #[test]
    fn swap_replaces_the_exe() {
        let dir = std::env::temp_dir().join("belen-swap-test");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let exe = dir.join("BELEN.exe");
        let new_path = dir.join("BELEN.exe.new");
        let old_path = dir.join("BELEN.exe.old");
        fs::write(&exe, b"old").unwrap();
        fs::write(&new_path, b"new").unwrap();

        swap(&exe, &new_path, &old_path).expect("swap");

        assert_eq!(fs::read(&exe).unwrap(), b"new");
        assert_eq!(fs::read(&old_path).unwrap(), b"old");
        assert!(!new_path.exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn swap_rolls_back_when_the_new_exe_cannot_move() {
        let dir = std::env::temp_dir().join("belen-swap-rollback-test");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let exe = dir.join("BELEN.exe");
        let old_path = dir.join("BELEN.exe.old");
        fs::write(&exe, b"old").unwrap();

        let missing = dir.join("BELEN.exe.missing");
        let error = swap(&exe, &missing, &old_path).expect_err("second rename fails");
        assert!(error.contains("rolled back"), "unexpected message: {error}");
        assert_eq!(fs::read(&exe).unwrap(), b"old", "original exe restored");
        assert!(!old_path.exists(), "old image moved back");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn updates_are_refused_in_debug_builds() {
        // In `cargo test` debug_assertions is on, so this must refuse; in a
        // release test build the branch is compiled out and the check passes.
        let result = ensure_updatable();
        if cfg!(debug_assertions) {
            assert!(result.is_err());
        } else {
            assert!(result.is_ok());
        }
    }

    #[test]
    fn applied_note_roundtrip() {
        let dir = std::env::temp_dir().join("belen-update-note-test");
        let _ = fs::remove_dir_all(&dir);
        let _data_dir = crate::keys::use_data_dir(&dir);

        assert!(take_applied_note().is_none());
        write_applied_note("0.2.0");
        assert_eq!(take_applied_note(), Some("0.2.0".to_string()));
        assert!(take_applied_note().is_none(), "marker consumed once");
        drop(_data_dir);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn startup_args_parse_wait_pid() {
        // handle_startup_args itself would block on a live pid; assert the
        // parsing shape it relies on instead.
        let args = vec!["BELEN.exe".to_string(), "--wait-pid=4242".to_string()];
        let parsed = args
            .iter()
            .find_map(|a| a.strip_prefix("--wait-pid=").map(String::from))
            .and_then(|v| v.parse::<u32>().ok());
        assert_eq!(parsed, Some(4242));
    }

    #[test]
    fn staged_paths_follow_the_exe_name() {
        let dir = Path::new("/somewhere");

        let (new_path, old_path) = staged_paths(&dir.join("BELEN.exe")).expect("windows shape");
        assert_eq!(new_path, Path::new("/somewhere/BELEN.exe.new"));
        assert_eq!(old_path, Path::new("/somewhere/BELEN.exe.old"));

        let (new_path, old_path) = staged_paths(&dir.join("BELEN")).expect("macos shape");
        assert_eq!(new_path, Path::new("/somewhere/BELEN.new"));
        assert_eq!(old_path, Path::new("/somewhere/BELEN.old"));

        assert!(staged_paths(Path::new("")).is_err());
    }

    /// The bundle Tauri writes, with only the keys that matter here.
    const TAURI_PLIST: &str = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>
<plist version=\"1.0\">
<dict>
\t<key>CFBundleExecutable</key>
\t<string>belen</string>
\t<key>CFBundleIdentifier</key>
\t<string>dev.belen.desktop</string>
\t<key>CFBundleShortVersionString</key>
\t<string>0.8.0</string>
\t<key>CFBundleVersion</key>
\t<string>0.8.0</string>
</dict>
</plist>
";

    #[test]
    fn plist_version_follows_the_update() {
        let patched = ["CFBundleShortVersionString", "CFBundleVersion"]
            .into_iter()
            .fold(TAURI_PLIST.to_string(), |text, key| {
                replace_plist_value(&text, key, "0.9.0")
            });

        assert!(patched.contains("<key>CFBundleShortVersionString</key>\n\t<string>0.9.0</string>"));
        assert!(patched.contains("<key>CFBundleVersion</key>\n\t<string>0.9.0</string>"));
        // Everything else is as it was.
        assert!(patched.contains("<string>dev.belen.desktop</string>"));
        assert!(patched.contains("<string>belen</string>"));
        assert!(!patched.contains("0.8.0"));
    }

    #[test]
    fn plist_is_left_alone_when_the_shape_is_not_ours() {
        // A key that is not there.
        assert_eq!(replace_plist_value(TAURI_PLIST, "LSMinimumSystemVersion", "11.0"), TAURI_PLIST);
        // A key followed by something other than a string.
        let array = "<dict>\n\t<key>CFBundleVersion</key>\n\t<array/>\n</dict>";
        assert_eq!(replace_plist_value(array, "CFBundleVersion", "9"), array);
        // A string that never closes.
        let open = "<dict>\n\t<key>CFBundleVersion</key>\n\t<string>9\n</dict>";
        assert_eq!(replace_plist_value(open, "CFBundleVersion", "9"), open);
        // Not a plist.
        assert_eq!(replace_plist_value("bplist00", "CFBundleVersion", "9"), "bplist00");
    }

    #[test]
    fn a_bundle_gets_its_version_and_nothing_else_is_written() {
        let root = std::env::temp_dir().join(format!("belen-plist-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let bundle = root.join("BELEN.app");
        fs::create_dir_all(bundle.join("Contents")).unwrap();
        fs::write(bundle.join("Contents/Info.plist"), TAURI_PLIST).unwrap();

        set_bundle_version(&bundle, "0.9.0");
        let text = fs::read_to_string(bundle.join("Contents/Info.plist")).unwrap();
        assert!(text.contains("<string>0.9.0</string>"));
        assert!(!text.contains("0.8.0"));

        // No plist, nothing to write: not an error, and no bundle appears.
        set_bundle_version(&root.join("NotAn.app"), "0.9.0");
        assert!(!root.join("NotAn.app").exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn copy_permissions_copies_the_mode() {
        use std::os::unix::fs::PermissionsExt;

        let dir = std::env::temp_dir().join("belen-perm-test");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let running = dir.join("BELEN");
        let downloaded = dir.join("BELEN.new");
        fs::write(&running, b"old").unwrap();
        fs::write(&downloaded, b"new").unwrap();
        fs::set_permissions(&running, fs::Permissions::from_mode(0o755)).unwrap();
        fs::set_permissions(&downloaded, fs::Permissions::from_mode(0o644)).unwrap();

        copy_permissions(&running, &downloaded).expect("copy permissions");

        let mode = fs::metadata(&downloaded).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o755, "downloaded file must gain the exe mode");
        let _ = fs::remove_dir_all(&dir);
    }

    /// The feed carries a `pubDate` the app never reads; it must still parse.
    #[test]
    fn manifest_reads_the_feed_as_published() {
        let feed = r#"{
            "version": "0.10.0",
            "pubDate": "2026-12-05T17:26:55.545Z",
            "url": "https://github.com/mrlfarano/belen/releases/download/v0.10.0/BELEN.exe",
            "sha256": "cd930029a8cca9fb7f0ced36942dc13075f2fce7deec20d2afc9c2e16d991015",
            "notes": "one line for the update dialog",
            "signature": "c2lnbmF0dXJl"
        }"#;

        let m: Manifest = serde_json::from_str(feed).expect("the feed as published parses");

        assert_eq!(m.version, "0.10.0");
        assert_eq!(m.sha256, "cd930029a8cca9fb7f0ced36942dc13075f2fce7deec20d2afc9c2e16d991015");
        assert_eq!(m.notes.as_deref(), Some("one line for the update dialog"));
    }
}
