use super::*;
/// Resolve the internal vault directory for SQLite-ingested media:
/// `{app_data_dir}/vault`.
pub fn vault_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|p| p.join("vault"))
        .map_err(|e| e.to_string())
}

/// Load the 32-byte AES-256 key from `{app_data_dir}/.key`. Refuse to generate
/// a replacement if the vault already contains files.
///
/// The file stores the raw key without Windows DPAPI protection. Anyone who
/// can read both the key and the vault files can decrypt the originals.
/// A future Windows implementation could protect the key with DPAPI or store
/// it in Credential Manager. Migration would need to preserve the existing key.
pub fn get_or_create_vault_key(app: &tauri::AppHandle) -> Result<[u8; VAULT_KEY_LEN], String> {
    let app_data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&app_data).map_err(|e| e.to_string())?;
    let key_path = app_data.join(".key");

    if key_path.is_file() {
        let bytes = std::fs::read(&key_path).map_err(|e| e.to_string())?;
        if bytes.len() != VAULT_KEY_LEN {
            return Err(format!(
                "vault key at {} is {} bytes, expected {VAULT_KEY_LEN} — refusing to load so \
                 existing ciphertext is not decrypted under the wrong key",
                key_path.display(),
                bytes.len()
            ));
        }
        let mut key = [0u8; VAULT_KEY_LEN];
        key.copy_from_slice(&bytes);
        return Ok(key);
    }

    if let Ok(mut existing) = app_data.join("vault").read_dir() {
        if existing.next().is_some() {
            return Err("Missing key for existing vault".into());
        }
    }
    let mut key = [0u8; VAULT_KEY_LEN];
    OsRng.fill_bytes(&mut key);
    use std::io::Write;
    std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&key_path)
        .and_then(|mut f| f.write_all(&key))
        .map_err(|e| e.to_string())?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&key_path, std::fs::Permissions::from_mode(0o600));
    }

    Ok(key)
}

/// Generate a fresh nonce for each encryption, even for identical content.
pub fn encrypt_bytes(plaintext: &[u8], key: &[u8; VAULT_KEY_LEN]) -> Result<Vec<u8>, String> {
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|e| format!("invalid vault key: {e}"))?;
    let mut nonce_bytes = [0u8; VAULT_NONCE_LEN];
    OsRng.fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ciphertext = cipher
        .encrypt(nonce, plaintext)
        .map_err(|e| format!("AES-GCM encrypt failed: {e}"))?;

    let mut out = Vec::with_capacity(VAULT_MAGIC.len() + VAULT_NONCE_LEN + ciphertext.len());
    out.extend_from_slice(VAULT_MAGIC);
    out.extend_from_slice(&nonce_bytes);
    out.extend_from_slice(&ciphertext);
    Ok(out)
}

/// Decrypt only authenticated preview vault data.
pub fn decrypt_bytes(data: &[u8], key: &[u8; VAULT_KEY_LEN]) -> Result<Vec<u8>, String> {
    if !data.starts_with(VAULT_MAGIC) {
        return Err("Missing vault header".into());
    }

    let nonce_start = VAULT_MAGIC.len();
    let nonce_end = nonce_start + VAULT_NONCE_LEN;
    let min_len = nonce_end + VAULT_TAG_LEN;
    if data.len() < min_len {
        return Err(format!(
            "truncated vault blob ({} bytes, need at least {min_len})",
            data.len()
        ));
    }

    let cipher = Aes256Gcm::new_from_slice(key).map_err(|e| format!("invalid vault key: {e}"))?;
    let nonce = Nonce::from_slice(&data[nonce_start..nonce_end]);
    cipher
        .decrypt(nonce, &data[nonce_end..])
        .map_err(|_| "AES-GCM decrypt failed — wrong key or corrupt blob".to_string())
}

/// Authenticate and decrypt a file inside the vault. The URI handler,
/// wallpaper adapter and WD14 tagger all need plaintext media.
pub fn read_plaintext(app: &tauri::AppHandle, path: &Path) -> Result<Vec<u8>, String> {
    if !is_inside(&vault_dir(app)?, path) {
        return Err("Invalid vault path".into());
    }
    let data = std::fs::read(path).map_err(|e| e.to_string())?;
    let key = get_or_create_vault_key(app)?;
    decrypt_bytes(&data, &key)
}

/// Encrypt the imported file under its content hash.
pub fn copy_to_vault(
    app: &tauri::AppHandle,
    source_path: &Path,
    vault_dir: &Path,
    hash_id: &str,
) -> Result<PathBuf, String> {
    std::fs::create_dir_all(vault_dir).map_err(|e| e.to_string())?;

    let ext = source_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .filter(|e| !e.is_empty())
        .unwrap_or_else(|| "jpg".to_string());

    let dest = vault_dir.join(format!("{hash_id}.{ext}"));
    let plaintext = std::fs::read(source_path).map_err(|e| e.to_string())?;
    if format!("{:x}", Sha256::digest(&plaintext)) != hash_id {
        return Err("Source changed during import. Try again.".into());
    }
    let key = get_or_create_vault_key(app)?;
    let blob = encrypt_bytes(&plaintext, &key)?;
    crate::atomic_file::write(&dest, &blob).map_err(|e| e.to_string())?;
    Ok(dest)
}

/// Give each monitor its own plaintext copy so rotations cannot overwrite
/// another monitor's wallpaper.
pub fn materialize_active_wallpaper(
    app: &tauri::AppHandle,
    path: &Path,
    monitor_index: Option<usize>,
) -> Result<PathBuf, String> {
    let plaintext = read_plaintext(app, path)?;
    let dest = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("desktop")
        .join(active_wallpaper_temp_name(monitor_index));
    std::fs::create_dir_all(dest.parent().ok_or("Invalid desktop path")?)
        .map_err(|e| e.to_string())?;
    crate::atomic_file::write(&dest, &plaintext).map_err(|e| e.to_string())?;
    Ok(dest)
}
