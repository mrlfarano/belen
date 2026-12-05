use std::{
    fs,
    io,
    path::{Path, PathBuf},
};

#[cfg(windows)]
use windows::Win32::Foundation::{HLOCAL, LocalFree};
#[cfg(windows)]
use windows::Win32::Security::Cryptography::{
    CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
};

/// Keychain service all BELEN keys live under (macOS).
#[cfg(target_os = "macos")]
const KEYCHAIN_SERVICE: &str = "dev.belen.desktop";

/// `errSecItemNotFound` — no keychain item under this service/account.
#[cfg(target_os = "macos")]
const ERR_SEC_ITEM_NOT_FOUND: i32 = -25300;

/// `data/` lives beside the app — for a bare executable, beside it; inside a
/// `BELEN.app`, beside the *bundle*, since inside one every reinstall would
/// start empty — unless `BELEN_DATA_DIR` overrides it. Where that folder
/// cannot hold a `data/` (the app sits in `/Applications`), the data goes to
/// `~/Library/Application Support/BELEN`.
pub fn data_root() -> Result<PathBuf, String> {
    if let Ok(p) = std::env::var("BELEN_DATA_DIR") {
        let p = PathBuf::from(p);
        fs::create_dir_all(&p).map_err(|e| e.to_string())?;
        return Ok(p);
    }

    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    resolve_data_root(&exe, crate::tools::home_dir())
}

/// Tests share one process and `BELEN_DATA_DIR` is one variable, so the tests
/// that point it somewhere take turns. The guard holds the turn and puts the
/// variable back when it drops — drop it before removing the folder, or a
/// reader that still sees the variable puts the folder back.
#[cfg(test)]
pub(crate) fn use_data_dir(dir: &Path) -> DataDirGuard {
    static TURN: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let turn = TURN.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let previous = std::env::var_os("BELEN_DATA_DIR");
    // SAFETY: every writer of the variable in the test process holds `TURN`.
    unsafe { std::env::set_var("BELEN_DATA_DIR", dir) };
    DataDirGuard { _turn: turn, previous }
}

/// A test's turn with `BELEN_DATA_DIR`, held until the test ends.
#[cfg(test)]
pub(crate) struct DataDirGuard {
    _turn: std::sync::MutexGuard<'static, ()>,
    previous: Option<std::ffi::OsString>,
}

#[cfg(test)]
impl Drop for DataDirGuard {
    fn drop(&mut self) {
        // SAFETY: the turn is held until this guard's fields drop, after this.
        unsafe {
            match &self.previous {
                Some(previous) => std::env::set_var("BELEN_DATA_DIR", previous),
                None => std::env::remove_var("BELEN_DATA_DIR"),
            }
        }
    }
}

/// The `data/` rule above, for an executable and a home folder the caller
/// names — so a test can pose as an app in a folder that cannot be written.
fn resolve_data_root(exe: &Path, home: Option<PathBuf>) -> Result<PathBuf, String> {
    let beside = data_beside(exe)?;
    match fs::create_dir_all(&beside) {
        Ok(()) => return Ok(beside),
        Err(e) if e.kind() == io::ErrorKind::PermissionDenied => {}
        Err(e) => return Err(e.to_string()),
    }

    let support = home
        .ok_or("the home folder is unknown")?
        .join("Library")
        .join("Application Support")
        .join("BELEN");
    fs::create_dir_all(&support).map_err(|e| e.to_string())?;
    Ok(support)
}

/// `data/` beside the executable — or beside the bundle it runs from.
fn data_beside(exe: &Path) -> Result<PathBuf, String> {
    match app_bundle_of(exe) {
        Some(bundle) => Ok(bundle
            .parent()
            .ok_or("the app bundle has no parent folder")?
            .join("data")),
        None => Ok(exe
            .parent()
            .ok_or("executable has no parent directory")?
            .join("data")),
    }
}

/// The bundle an executable runs from, when it is `…/X.app/Contents/MacOS/<exe>`.
pub fn app_bundle_of(exe: &Path) -> Option<PathBuf> {
    let macos = exe.parent()?;
    let contents = macos.parent()?;
    if macos.file_name()? != std::ffi::OsStr::new("MacOS")
        || contents.file_name()? != std::ffi::OsStr::new("Contents")
    {
        return None;
    }
    let bundle = contents.parent()?;
    (bundle.extension()? == std::ffi::OsStr::new("app")).then(|| bundle.to_path_buf())
}

/// Key ids historically used `provider:<id>`; `:` is illegal in Windows file
/// names, which made every API-key save fail. Normalise to `-`.
fn normalize_key_name(name: &str) -> Result<String, String> {
    let normalized = name.replace(':', "-");

    if normalized.is_empty()
        || !normalized
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
    {
        return Err(format!("invalid key name: {name}"));
    }

    Ok(normalized)
}

#[cfg(windows)]
pub fn set(name: &str, value: &[u8]) -> Result<(), String> {
    let blob = protect(value)?;
    fs::write(key_path(name)?, blob).map_err(|e| e.to_string())
}

#[cfg(windows)]
pub fn get(name: &str) -> Result<Option<Vec<u8>>, String> {
    let path = key_path(name)?;
    if !path.exists() {
        return Ok(None);
    }
    let blob = fs::read(path).map_err(|e| e.to_string())?;
    Ok(Some(unprotect(&blob)?))
}

#[cfg(target_os = "macos")]
pub fn set(name: &str, value: &[u8]) -> Result<(), String> {
    let account = normalize_key_name(name)?;
    // The Keychain silently ignores an update that writes an empty password
    // (clearOAuth saves ""), so replace the item instead of updating it.
    if value.is_empty() {
        let _ = security_framework::passwords::delete_generic_password(KEYCHAIN_SERVICE, &account);
    }
    security_framework::passwords::set_generic_password(KEYCHAIN_SERVICE, &account, value)
        .map_err(|e| e.to_string())
}

#[cfg(target_os = "macos")]
pub fn get(name: &str) -> Result<Option<Vec<u8>>, String> {
    let account = normalize_key_name(name)?;
    match security_framework::passwords::generic_password(
        security_framework::passwords::PasswordOptions::new_generic_password(
            KEYCHAIN_SERVICE,
            &account,
        ),
    ) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.code() == ERR_SEC_ITEM_NOT_FOUND => Ok(None),
        // Anything else — including a denied Keychain prompt — is a real
        // error; the UI must be able to show the cause, not "not connected".
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(windows)]
fn key_path(name: &str) -> Result<PathBuf, String> {
    let normalized = normalize_key_name(name)?;

    let root = data_root()?;
    let dir = root.join("keys");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(format!("{normalized}.dpapi")))
}

#[cfg(windows)]
fn protect(data: &[u8]) -> Result<Vec<u8>, String> {
    let input = CRYPT_INTEGER_BLOB {
        cbData: data.len() as u32,
        pbData: data.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };

    unsafe {
        CryptProtectData(&input, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut output)
            .map_err(|e| e.to_string())?;
        let bytes = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        let _ = LocalFree(Some(HLOCAL(output.pbData as *mut _)));
        Ok(bytes)
    }
}

#[cfg(windows)]
fn unprotect(data: &[u8]) -> Result<Vec<u8>, String> {
    let input = CRYPT_INTEGER_BLOB {
        cbData: data.len() as u32,
        pbData: data.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };

    unsafe {
        CryptUnprotectData(&input, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut output)
            .map_err(|e| e.to_string())?;
        let bytes = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        let _ = LocalFree(Some(HLOCAL(output.pbData as *mut _)));
        Ok(bytes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_bundle_of_recognises_the_bundle_shape() {
        let bundle = Path::new("/Apps/BELEN.app");
        let exe = bundle.join("Contents").join("MacOS").join("belen");
        assert_eq!(app_bundle_of(&exe), Some(bundle.to_path_buf()));

        // A bare executable, a Windows path and look-alike folders are no bundle.
        assert_eq!(app_bundle_of(Path::new("/Apps/BELEN")), None);
        assert_eq!(app_bundle_of(Path::new(r"C:\Apps\BELEN.exe")), None);
        assert_eq!(
            app_bundle_of(Path::new("/Apps/BELEN.app/Contents/Resources/belen")),
            None
        );
        assert_eq!(
            app_bundle_of(Path::new("/Apps/BELEN.apps/Contents/MacOS/belen")),
            None
        );
    }

    #[test]
    fn data_sits_beside_the_app() {
        // Inside a bundle, beside the bundle — never inside it.
        let exe = Path::new("/Apps/BELEN.app/Contents/MacOS/belen");
        assert_eq!(data_beside(exe).unwrap(), Path::new("/Apps/data"));
        assert_eq!(data_beside(Path::new("/Apps/BELEN")).unwrap(), Path::new("/Apps/data"));
    }

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("belen-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn data_goes_beside_the_app_when_the_folder_takes_it() {
        let root = scratch("data-beside-test");
        let bundle = root.join("Apps/BELEN.app");
        fs::create_dir_all(bundle.join("Contents/MacOS")).unwrap();
        let exe = bundle.join("Contents/MacOS/belen");
        fs::write(&exe, b"not really an executable").unwrap();

        let resolved = resolve_data_root(&exe, None).expect("beside the app");

        assert_eq!(resolved, root.join("Apps/data"));
        assert!(resolved.is_dir());
        let _ = fs::remove_dir_all(&root);
    }

    /// A folder that will not take a new directory, as `/Applications` will not
    /// for whoever did not install there.
    #[cfg(unix)]
    #[test]
    fn data_falls_back_to_application_support_when_the_folder_refuses_it() {
        use std::os::unix::fs::PermissionsExt;

        let root = scratch("data-fallback-test");
        let apps = root.join("Apps");
        let home = root.join("home");
        fs::create_dir_all(apps.join("BELEN.app/Contents/MacOS")).unwrap();
        fs::create_dir_all(&home).unwrap();
        fs::set_permissions(&apps, fs::Permissions::from_mode(0o555)).unwrap();

        let exe = apps.join("BELEN.app/Contents/MacOS/belen");
        let resolved = resolve_data_root(&exe, Some(home.clone()));

        fs::set_permissions(&apps, fs::Permissions::from_mode(0o755)).unwrap();
        let resolved = resolved.expect("the fallback keeps the app usable");
        assert_eq!(resolved, home.join("Library/Application Support/BELEN"));
        assert!(resolved.is_dir());
        assert!(!apps.join("data").exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(windows)]
    #[test]
    fn dpapi_roundtrip() {
        let dir = std::env::temp_dir().join("belen-keytest");
        let _data_dir = use_data_dir(&dir);

        set("test.key", b"sk-secret-123").expect("protect + write");
        let got = get("test.key").expect("read + unprotect").expect("value");

        assert_eq!(got, b"sk-secret-123");
        drop(_data_dir);
        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(windows)]
    #[test]
    fn colon_names_normalize() {
        let path = key_path("provider:zai:oauth").expect("normalise");
        assert!(
            path.to_string_lossy().ends_with("provider-zai-oauth.dpapi"),
            "unexpected path: {}",
            path.display()
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn keychain_roundtrip() {
        // Unique per run so reruns never collide with a leftover item.
        let account = format!(
            "belen-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        );

        // Deletes the item even if an assertion below panics.
        struct Cleanup(String);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                let _ =
                    security_framework::passwords::delete_generic_password(KEYCHAIN_SERVICE, &self.0);
            }
        }
        let _cleanup = Cleanup(account.clone());

        set(&account, b"sk-secret-123").expect("set");
        let got = get(&account).expect("get").expect("value");
        assert_eq!(got, b"sk-secret-123");

        // Overwrite: clearOAuth writes "", and an empty value must come back
        // as empty, not absent.
        set(&account, b"").expect("set empty");
        let empty = get(&account).expect("get empty").expect("value");
        assert!(empty.is_empty(), "empty value must round-trip, got {empty:?}");

        security_framework::passwords::delete_generic_password(KEYCHAIN_SERVICE, &account)
            .expect("delete");
        assert!(get(&account).expect("get after delete").is_none());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn keychain_names_normalize() {
        set("provider:zai:oauth", b"token").expect("set via colon name");
        let got = get("provider-zai-oauth")
            .expect("get via normalised name")
            .expect("value");
        assert_eq!(got, b"token");
        let _ = security_framework::passwords::delete_generic_password(
            KEYCHAIN_SERVICE,
            "provider-zai-oauth",
        );
        assert!(normalize_key_name("bad name!").is_err());
    }

    #[test]
    fn missing_key_is_none() {
        let dir = std::env::temp_dir().join("belen-keytest-missing");
        let _data_dir = use_data_dir(&dir);

        let got = get("absent.key").expect("read");
        assert!(got.is_none());
        drop(_data_dir);
        let _ = fs::remove_dir_all(&dir);
    }
}
