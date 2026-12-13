use std::io::{self, Write};
use std::path::Path;

/// Same-directory replacement: never truncate/delete the old destination first.
pub fn write(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let parent = path
        .parent()
        .ok_or_else(|| io::Error::other("Missing parent directory"))?;
    let mut owned = crate::temporary::TempFiles::default();
    let temp = owned.reserve(parent, "swm_write", "tmp")?;
    let mut file = std::fs::File::create(temp)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    drop(file);
    std::fs::rename(temp, path)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn replaces_existing_file_and_keeps_it_on_failure() {
        let mut owned = crate::temporary::TempFiles::default();
        let path = owned
            .reserve(&std::env::temp_dir(), "swm_atomic_test", "json")
            .unwrap()
            .to_path_buf();
        std::fs::write(&path, b"old").unwrap();
        write(&path, b"new").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"new");
        // A Windows reader denying delete/rename must leave the original intact.
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            let _reader = std::fs::OpenOptions::new()
                .read(true)
                .share_mode(1)
                .open(&path)
                .unwrap();
            assert!(write(&path, b"replacement").is_err());
            assert_eq!(std::fs::read(&path).unwrap(), b"new");
        }
    }
}
