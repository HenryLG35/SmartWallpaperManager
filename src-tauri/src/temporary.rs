//! Cleanup ownership is acquired before writing any plaintext, including partial outputs.
use std::fs::OpenOptions;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

#[derive(Default)]
pub struct TempFiles {
    paths: Vec<PathBuf>,
}

impl TempFiles {
    pub fn paths(&self) -> &[PathBuf] {
        &self.paths
    }

    pub fn reserve(&mut self, dir: &Path, prefix: &str, ext: &str) -> io::Result<&Path> {
        std::fs::create_dir_all(dir)?;
        loop {
            let path = dir.join(format!(
                "{prefix}_{}_{:016x}.{ext}",
                std::process::id(),
                rand::random::<u64>()
            ));
            match OpenOptions::new().write(true).create_new(true).open(&path) {
                Ok(_) => {
                    self.paths.push(path);
                    return Ok(self.paths.last().unwrap());
                }
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(e),
            }
        }
    }
}

impl Drop for TempFiles {
    fn drop(&mut self) {
        for path in &self.paths {
            if let Err(e) = std::fs::remove_file(path) {
                if e.kind() != io::ErrorKind::NotFound {
                    eprintln!("Temporary file cleanup failed: {}: {e}", path.display());
                }
            }
        }
    }
}

pub struct InferenceInput {
    path: PathBuf,
    _owned: TempFiles,
}

impl InferenceInput {
    pub fn open(app: &tauri::AppHandle, path: &Path) -> Result<Self, String> {
        if !path.is_file() {
            return Err(format!("Media not found: {}", path.display()));
        }
        let bytes = crate::media::read_plaintext(app, path)?;
        Self::decrypted(
            &bytes,
            path.extension().and_then(|e| e.to_str()).unwrap_or("jpg"),
        )
        .map_err(|e| e.to_string())
    }

    fn decrypted(bytes: &[u8], ext: &str) -> io::Result<Self> {
        let mut owned = TempFiles::default();
        let path = owned
            .reserve(&std::env::temp_dir(), "swm_infer", ext)?
            .to_path_buf();
        std::fs::File::create(&path)?.write_all(bytes)?;
        Ok(Self {
            path,
            _owned: owned,
        })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn decrypted_input_is_removed_on_success_and_early_error() {
        let path = {
            let input = InferenceInput::decrypted(b"private", "jpg").unwrap();
            assert_eq!(std::fs::read(input.path()).unwrap(), b"private");
            input.path().to_path_buf()
        };
        assert!(!path.exists());
        let mut failed_path = PathBuf::new();
        let failure = (|| -> io::Result<()> {
            let input = InferenceInput::decrypted(b"private", "jpg")?;
            failed_path = input.path().to_path_buf();
            Err(io::Error::other("inference failed"))
        })();
        assert!(failure.is_err());
        assert!(!failed_path.exists());
    }
    #[test]
    fn partial_frame_outputs_are_owned_before_extraction() {
        let mut paths = Vec::new();
        let failure = (|| -> io::Result<()> {
            let mut files = TempFiles::default();
            for _ in 0..2 {
                let p = files.reserve(&std::env::temp_dir(), "swm_frame_test", "jpg")?;
                std::fs::write(p, b"partial frame")?;
                paths.push(p.to_path_buf());
            }
            Err(io::Error::other("ffmpeg failed"))
        })();
        assert!(failure.is_err());
        assert!(paths.iter().all(|p| !p.exists()));
    }
}
