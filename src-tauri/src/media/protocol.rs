use super::*;
fn cors_response(
    status: StatusCode,
    content_type: &str,
    body: Vec<u8>,
) -> tauri::http::Response<Vec<u8>> {
    tauri::http::Response::builder()
        .status(status)
        .header("Access-Control-Allow-Origin", "*")
        .header("Access-Control-Allow-Methods", "GET, OPTIONS")
        .header("Access-Control-Allow-Headers", "*")
        .header("Access-Control-Max-Age", "86400")
        .header(CONTENT_TYPE, content_type)
        .body(body)
        .unwrap_or_else(|_| tauri::http::Response::new(Vec::new()))
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(v) = u8::from_str_radix(hex, 16) {
                    out.push(v);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn is_safe_vault_filename(name: &str) -> bool {
    !name.is_empty()
        && name != "."
        && name != ".."
        && !name.contains('/')
        && !name.contains('\\')
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
}

fn mime_for_filename(name: &str) -> &'static str {
    match Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .as_deref()
    {
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        Some("bmp") => "image/bmp",
        Some("mp4") => "video/mp4",
        Some("webm") => "video/webm",
        Some("mov") => "video/quicktime",
        _ => "application/octet-stream",
    }
}

/// Canonicalize both paths so Windows extended path prefixes match.
pub(super) fn is_inside(parent: &Path, child: &Path) -> bool {
    let Ok(parent) = parent.canonicalize() else {
        return false;
    };
    let Ok(child) = child.canonicalize() else {
        return false;
    };
    child.starts_with(&parent)
}

/// Resolve only the filename under the vault root. Reject paths that
/// resolve outside the vault after canonicalization.
pub fn handle_vault_img(
    app: &tauri::AppHandle,
    request: tauri::http::Request<Vec<u8>>,
) -> tauri::http::Response<Vec<u8>> {
    if request.method() == Method::OPTIONS {
        return cors_response(StatusCode::NO_CONTENT, "text/plain", Vec::new());
    }
    if request.method() != Method::GET {
        return cors_response(
            StatusCode::METHOD_NOT_ALLOWED,
            "text/plain",
            b"method not allowed".to_vec(),
        );
    }

    let decoded = percent_decode(request.uri().path());
    let requested = decoded.trim_start_matches('/');
    let Some(name) = Path::new(requested).file_name().and_then(|n| n.to_str()) else {
        return cors_response(
            StatusCode::BAD_REQUEST,
            "text/plain",
            b"missing filename".to_vec(),
        );
    };
    if !is_safe_vault_filename(name) {
        return cors_response(
            StatusCode::FORBIDDEN,
            "text/plain",
            b"illegal vault filename".to_vec(),
        );
    }

    let Ok(vault) = vault_dir(app) else {
        return cors_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            "text/plain",
            b"vault dir unavailable".to_vec(),
        );
    };
    if !vault.is_dir() {
        return cors_response(StatusCode::NOT_FOUND, "text/plain", b"vault empty".to_vec());
    }

    let candidate = vault.join(name);
    if !candidate.is_file() {
        return cors_response(StatusCode::NOT_FOUND, "text/plain", b"not found".to_vec());
    }
    // `canonicalize` only after the existence check: a missing file would
    // otherwise fail that call and get reported as 403 (escaped) instead of 404.
    if !is_inside(&vault, &candidate) {
        return cors_response(
            StatusCode::FORBIDDEN,
            "text/plain",
            b"path escapes vault".to_vec(),
        );
    }

    match read_plaintext(app, &candidate) {
        Ok(bytes) => cors_response(StatusCode::OK, mime_for_filename(name), bytes),
        Err(err) => cors_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            "text/plain",
            err.into_bytes(),
        ),
    }
}
