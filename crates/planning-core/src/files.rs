//! Writing the files of `~/.config/epiplan` without ever leaving one half written.
//!
//! `tokens.json` is shared with the Python tools, which may rewrite it at the same moment, and a
//! crash in the middle of a write used to leave an empty or truncated file (lost tokens, lost
//! rules). Here the new content goes to a temporary file of the same folder, then replaces the old
//! one in a single rename: readers see the old file or the new one, never a mix.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

/// Replaces `path` with `contents` atomically. `private`: readable by the user only (0600 on
/// Unix), from the creation of the temporary file on, so the secret is never readable by others,
/// even for an instant. On Windows the file inherits the ACL of the user's profile folder, which is
/// already private.
pub fn write_atomic(path: &Path, contents: &[u8], private: bool) -> Result<(), String> {
    // Through a symlink (dotfiles managed by stow…): replace its target, not the link.
    let path = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let tmp = temp_path(&path)?;
    let mut options = OpenOptions::new();
    // `create_new`: never reuse (nor follow a link at) a leftover temporary file.
    options.write(true).create_new(true);
    #[cfg(unix)]
    if private {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    #[cfg(not(unix))]
    let _ = private;
    let written = options.open(&tmp).and_then(|mut file| {
        file.write_all(contents)?;
        // On disk before the rename, or a crash right after it could still leave an empty file.
        file.sync_all()
    });
    let replaced = written.and_then(|()| fs::rename(&tmp, &path));
    if let Err(e) = replaced {
        let _ = fs::remove_file(&tmp);
        return Err(format!("{}: {e}", path.display()));
    }
    // Make the rename itself durable (best effort: not possible on every system).
    #[cfg(unix)]
    if let Some(dir) = path.parent() {
        let _ = fs::File::open(dir).and_then(|d| d.sync_all());
    }
    Ok(())
}

/// `.tokens.json.<pid>.<n>.tmp` next to the file: same folder, hence same file system, which the
/// rename needs; unique, so two writers (threads or processes) never share one.
fn temp_path(path: &Path) -> Result<PathBuf, String> {
    static N: AtomicU32 = AtomicU32::new(0);
    let name = path
        .file_name()
        .ok_or_else(|| format!("{}: not a file path", path.display()))?
        .to_string_lossy();
    let n = N.fetch_add(1, Ordering::Relaxed);
    Ok(path.with_file_name(format!(".{name}.{}.{n}.tmp", std::process::id())))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    /// A fresh folder under the system temp dir, removed at the end of the test.
    struct TempDir(PathBuf);

    impl TempDir {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("planning-test-files-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            TempDir(dir)
        }

        /// Everything in the folder, to check no temporary file is left behind.
        fn names(&self) -> Vec<String> {
            let mut names: Vec<String> =
                fs::read_dir(&self.0).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
            names.sort();
            names
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn creates_then_replaces_the_file_and_leaves_no_temporary_file() {
        let dir = TempDir::new("replace");
        let path = dir.0.join("planning_app.json");
        write_atomic(&path, b"{\"first\": true, \"long\": \"xxxxxxxxxxxxxxxx\"}", false).unwrap();
        write_atomic(&path, b"{}", false).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "{}");
        assert_eq!(dir.names(), ["planning_app.json"]);
    }

    #[test]
    fn a_failed_write_leaves_what_was_there_and_no_temporary_file() {
        let dir = TempDir::new("failed");
        // Renaming over a folder that is not empty fails, after the temporary file was written.
        let folder = dir.0.join("rules.md");
        fs::create_dir(&folder).unwrap();
        fs::write(folder.join("inside"), "mine").unwrap();
        assert!(write_atomic(&folder, b"new", false).is_err());
        assert_eq!(fs::read_to_string(folder.join("inside")).unwrap(), "mine");
        assert_eq!(dir.names(), ["rules.md"]);
    }

    #[cfg(unix)]
    #[test]
    fn secrets_are_private_even_over_a_readable_file() {
        use std::os::unix::fs::PermissionsExt;
        let dir = TempDir::new("private");
        let path = dir.0.join("tokens.json");
        fs::write(&path, "{}").unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).unwrap();
        write_atomic(&path, b"{\"access_token\": \"secret\"}", true).unwrap();
        // The file is the temporary one renamed, never chmod-ed: it was 0600 from its creation.
        assert_eq!(fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
    }

    #[cfg(unix)]
    #[test]
    fn writes_through_a_symlink_to_its_target() {
        let dir = TempDir::new("symlink");
        let target = dir.0.join("real-rules.md");
        let link = dir.0.join("rules.md");
        fs::write(&target, "old").unwrap();
        std::os::unix::fs::symlink(&target, &link).unwrap();
        write_atomic(&link, b"new", false).unwrap();
        assert!(fs::symlink_metadata(&link).unwrap().file_type().is_symlink());
        assert_eq!(fs::read_to_string(&target).unwrap(), "new");
    }

    /// Writers racing on the same file while it is read: always one whole version, never empty.
    #[test]
    fn concurrent_writers_never_leave_a_partial_file() {
        let dir = TempDir::new("race");
        let path = Arc::new(dir.0.join("tokens.json"));
        let versions: Arc<Vec<String>> = Arc::new((0..4).map(|i| format!("{i}").repeat(64 * 1024)).collect());
        write_atomic(&path, versions[0].as_bytes(), true).unwrap();
        let writers: Vec<_> = (0..4)
            .map(|i| {
                let (path, versions) = (path.clone(), versions.clone());
                std::thread::spawn(move || {
                    for _ in 0..25 {
                        write_atomic(&path, versions[i].as_bytes(), true).unwrap();
                    }
                })
            })
            .collect();
        for _ in 0..200 {
            let text = fs::read_to_string(&*path).unwrap();
            assert!(versions.contains(&text), "partial file of {} bytes", text.len());
        }
        for w in writers {
            w.join().unwrap();
        }
        assert_eq!(dir.names(), ["tokens.json"]);
    }
}
