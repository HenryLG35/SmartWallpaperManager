//! Never enumerate recognized application storage. The same checks apply to a
//! selected file, the starting directory and every recursively visited entry.
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use tauri::Manager;

pub(super) struct ImportPolicy {
    roots: Vec<PathBuf>,
}

fn is_link(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return true;
        }
    }
    meta.is_symlink()
}

fn managed_dir(dir: &Path) -> io::Result<bool> {
    let name = dir.file_name().unwrap_or_default();
    if name.eq_ignore_ascii_case(".thumbnails") || name.eq_ignore_ascii_case(".temp_keyframes") {
        return Ok(true);
    }
    // Only probe marker names. Never open the database, keys or originals.
    Ok(dir.join("wallpapers.sqlite3").try_exists()?
        || dir.join(".rules.json").try_exists()?
        || (dir.join(".key").try_exists()? && dir.join("vault").try_exists()?))
}

impl ImportPolicy {
    pub(super) fn for_app(app: &tauri::AppHandle) -> Result<Self, String> {
        let paths = app.path();
        #[cfg(windows)]
        let roots = [paths.data_dir(), paths.local_data_dir()];
        #[cfg(not(windows))]
        let roots = [
            paths.app_data_dir(),
            paths.app_local_data_dir(),
            paths.app_cache_dir(),
        ];
        let mut canonical = Vec::new();
        for root in roots {
            let dir = root.map_err(super::err)?;
            if dir.try_exists().map_err(super::err)? {
                canonical.push(dir.canonicalize().map_err(super::err)?);
            }
        }
        Ok(Self { roots: canonical })
    }

    fn protected(&self, path: &Path) -> bool {
        self.roots.iter().any(|root| {
            path.ancestors().any(|p| {
                p == root || (cfg!(windows) && p.as_os_str().eq_ignore_ascii_case(root.as_os_str()))
            })
        })
    }

    /// Returns the number of blocked entries, counting a pruned subtree once.
    pub(super) fn visit(
        &self,
        selected: &Path,
        ingest: &mut impl FnMut(&Path),
    ) -> io::Result<usize> {
        if !selected.is_absolute() {
            return Err(io::Error::other("Select an absolute media path"));
        }
        // Canonicalization alone would erase evidence of a link in an ancestor.
        for p in selected.ancestors() {
            if is_link(&p.symlink_metadata()?) {
                return Ok(1);
            }
        }
        let path = selected.canonicalize()?;
        if self.protected(&path) {
            return Ok(1);
        }
        for parent in path.ancestors().skip(1) {
            if managed_dir(parent)? {
                return Ok(1);
            }
        }
        self.walk(&path, ingest, 0)
    }

    fn walk(&self, path: &Path, ingest: &mut impl FnMut(&Path), depth: usize) -> io::Result<usize> {
        if depth > 32 {
            return Err(io::Error::other("Folder nesting exceeds 32 levels"));
        }
        let meta = path.symlink_metadata()?;
        if is_link(&meta) {
            return Ok(1);
        }
        let path = path.canonicalize()?;
        if self.protected(&path) {
            return Ok(1);
        }
        let mut skipped = 0;
        if meta.is_dir() {
            if managed_dir(&path)? {
                return Ok(1);
            }
            for entry in path.read_dir()? {
                skipped += self.walk(&entry?.path(), ingest, depth + 1)?;
            }
        } else if meta.is_file() && crate::media::is_supported_media(&path) {
            let name = path
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .to_ascii_lowercase();
            if name.starts_with("swm_active") || name.starts_with("swm_preview_active") {
                return Ok(1);
            }
            ingest(&path);
        }
        Ok(skipped)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn direct_and_recursive_paths_share_the_storage_boundary() -> io::Result<()> {
        let root = std::env::temp_dir().join(format!("swm_import_{:016x}", rand::random::<u64>()));
        fs::create_dir(&root)?;
        let root = root.canonicalize()?;
        let files = [
            "local/example/desktop/active.jpg",
            "roaming/other/data/cache.png",
            "copy/.ThUmBnAiLs/sub/file.png",
            "frames/.temp_keyframes/frame.jpg",
            "library/vault/sub/file.jpg",
            "library/wallpapers.sqlite3",
            "keyed/vault/sample.jpg",
            "keyed/.key",
            "settings/.rules.json",
            "settings/desktop/any.jpg",
            "desktop/swm_preview_active_1.jpg",
            "desktop/swm_active.jpg",
            "local-photos/good.jpg",
        ];
        for file in files {
            let path = root.join(file);
            fs::create_dir_all(path.parent().unwrap())?;
            fs::write(path, b"synthetic")?;
        }
        let policy = ImportPolicy {
            roots: vec![root.join("local"), root.join("roaming")],
        };
        let mut seen = Vec::new();
        let mut collect = |p: &Path| seen.push(p.to_owned());
        assert_eq!(policy.visit(&root, &mut collect)?, 9);
        for file in &files[..12] {
            assert_eq!(policy.visit(&root.join(file), &mut collect)?, 1);
        }
        // Use a standard Windows path for .. normalization, not a verbatim prefix.
        let ordinary = std::env::temp_dir().join(root.file_name().unwrap());
        assert_eq!(
            policy.visit(
                &ordinary.join("local-photos/../library/vault/sub/file.jpg"),
                &mut collect
            )?,
            1
        );
        assert_eq!(policy.visit(&root.join(files[12]), &mut collect)?, 0);
        assert_eq!(seen, vec![root.join(files[12]); 2]);
        fs::remove_dir_all(root)
    }
}
