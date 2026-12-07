//! Project folders without touching any real folder of the user: every test works in its own
//! temporary folder, with repositories made by `git init` and remotes on `file://` paths. The
//! user's git configuration is ignored (`GIT_CONFIG_GLOBAL=/dev/null`), so signing or hooks set
//! there cannot change the results. Never any network: the API is the GET-only fake of mouli/tests.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Once;

use chrono::{TimeZone, Utc};
use serde_json::{json, Value};

use super::*;
use crate::mouli::tests::fake;
use crate::projects::RepoLinks;

/// A fresh folder under the system temp dir, removed at the end of the test.
struct Tmp(PathBuf);

impl Tmp {
    fn new(name: &str) -> Self {
        static ONCE: Once = Once::new();
        ONCE.call_once(|| {
            // Same values for every test: setting them from several threads is harmless.
            std::env::set_var("GIT_CONFIG_GLOBAL", if cfg!(windows) { "NUL" } else { "/dev/null" });
            std::env::set_var("GIT_CONFIG_NOSYSTEM", "1");
        });
        let dir = std::env::temp_dir().join(format!("planning-test-workspace-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        Tmp(dir.canonicalize().unwrap())
    }
    fn path(&self, rel: &str) -> PathBuf {
        self.0.join(rel)
    }
}

impl Drop for Tmp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn git(dir: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main"])
        .args(args)
        .output()
        .expect("git");
    assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

/// A fake repository for the scan: a `.git` folder with a config naming `origin`.
fn fake_repo(dir: &Path, remote: &str) {
    fs::create_dir_all(dir.join(".git")).unwrap();
    fs::write(dir.join(".git/config"), format!("[core]\n\tbare = false\n[remote \"origin\"]\n\turl = {remote}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n")).unwrap();
}

/// A bare "server" repository with one commit on main, and the `file://` URL to clone it.
fn server(t: &Tmp, name: &str) -> String {
    let bare = t.path(&format!("server/{name}.git"));
    fs::create_dir_all(&bare).unwrap();
    git(&bare, &["init", "--bare", "-q"]);
    let seed = t.path(&format!("seed-{name}"));
    fs::create_dir_all(&seed).unwrap();
    git(&seed, &["init", "-q"]);
    fs::write(seed.join("main.c"), "int main(void) { return 0; }\n").unwrap();
    git(&seed, &["add", "."]);
    git(&seed, &["commit", "-q", "-m", "init"]);
    git(&seed, &["push", "-q", &format!("file://{}", bare.display()), "HEAD:main"]);
    fs::remove_dir_all(&seed).unwrap();
    format!("file://{}", bare.display())
}

/// A working copy of `url` at `dest`, then `origin` renamed to the GitHub URL Epitech would give
/// (the tracking branch stays: status and rev-list never contact the remote).
fn checkout(url: &str, dest: &Path, github: &str) {
    run_clone(url, dest, Duration::from_secs(60)).unwrap();
    git(dest, &["remote", "set-url", "origin", github]);
}

// ---------- URLs ----------

#[test]
fn every_form_of_a_github_url_is_the_same_repository() {
    let forms = [
        "https://github.com/EpitechPGE1-2026/G-MUL-100-PAR-1-1-myhunter-moi",
        "https://github.com/EpitechPGE1-2026/G-MUL-100-PAR-1-1-myhunter-moi.git",
        "https://GitHub.com/epitechpge1-2026/g-mul-100-par-1-1-myhunter-moi/",
        "git@github.com:EpitechPGE1-2026/G-MUL-100-PAR-1-1-myhunter-moi.git",
        "ssh://git@github.com/EpitechPGE1-2026/G-MUL-100-PAR-1-1-myhunter-moi.git",
        "github.com/EpitechPGE1-2026/G-MUL-100-PAR-1-1-myhunter-moi",
    ];
    for f in forms {
        assert_eq!(repo_key(f).as_deref(), Some("epitechpge1-2026/g-mul-100-par-1-1-myhunter-moi"), "{f}");
    }
    let r = parse_github(forms[0]).unwrap();
    assert_eq!(r.ssh(), "git@github.com:EpitechPGE1-2026/G-MUL-100-PAR-1-1-myhunter-moi.git");
    assert_eq!(r.web(), forms[0]);
    assert_eq!(r.https(), forms[1]);
}

#[test]
fn odd_urls_are_refused_before_git_sees_them() {
    for bad in [
        "https://gitlab.com/org/repo",
        "https://github.com/org/repo/tree/main",
        "https://github.com/org",
        "git@github.com:-oops/repo.git",
        "git@github.com:org/--upload-pack=touch.git",
        "https://github.com/org/..",
        "https://github.com/org/re po",
        "https://github.com/org/repo;rm",
        "http://github.com/org/repo",
        "file:///tmp/repo",
        "-c core.sshCommand=x",
    ] {
        assert_eq!(parse_github(bad), None, "{bad}");
    }
}

#[test]
fn reads_origin_from_a_git_config() {
    let cfg = "[core]\n\tbare = false\n[remote \"upstream\"]\n\turl = https://github.com/a/up\n[remote \"origin\"]\n\turl = git@github.com:a/b.git\n";
    assert_eq!(parse_remote(cfg).as_deref(), Some("git@github.com:a/b.git"));
    assert_eq!(parse_remote("[remote \"fork\"]\n url = \"https://github.com/a/c\"\n").as_deref(), Some("https://github.com/a/c"));
    assert_eq!(parse_remote("[core]\n\tbare = false\n"), None);
}

// ---------- settings ----------

#[test]
fn the_root_accepts_a_tilde_and_must_exist() {
    let t = Tmp::new("config");
    let home = t.path("home");
    fs::create_dir_all(home.join("Documents/epitech")).unwrap();
    assert_eq!(expand("~/Documents/epitech", &home).unwrap(), home.join("Documents/epitech"));
    assert_eq!(expand("~", &home).unwrap(), home);
    assert!(expand("Documents", &home).is_err());

    let file = t.path("conf/workspace.json");
    assert_eq!(load_config_from(&file), WorkspaceConfig::default());
    let cfg = WorkspaceConfig { root: Some(" ~/Documents/epitech ".into()), archive: "archive".into(), auto_archive: false };
    let saved = save_config_to(&file, &cfg, &home).unwrap();
    assert_eq!(saved.root.as_deref(), Some("~/Documents/epitech"));
    assert_eq!(load_config_from(&file), saved);
    let missing = WorkspaceConfig { root: Some("~/nope".into()), ..cfg.clone() };
    assert!(save_config_to(&file, &missing, &home).unwrap_err().contains("not found"));
    for bad in ["", ".archive", "a/b", ".."] {
        assert!(save_config_to(&file, &WorkspaceConfig { archive: bad.into(), ..cfg.clone() }, &home).is_err(), "{bad}");
    }
    // Nothing else was written next to the file (atomic write, no temporary left).
    assert_eq!(fs::read_dir(t.path("conf")).unwrap().count(), 1);
}

// ---------- scan ----------

#[test]
fn finds_projects_in_sub_folders_without_following_links_or_hidden_folders() {
    let t = Tmp::new("scan");
    let root = t.path("epitech");
    fake_repo(&root.join("bsprintf"), "git@github.com:Org/bsprintf.git");
    fake_repo(&root.join("maths/110borwein"), "https://github.com/Org/110borwein");
    fake_repo(&root.join("maths/s1/notes/104intersection"), "https://github.com/Org/104intersection");
    fake_repo(&root.join("a/b/c/d/too-deep"), "https://github.com/Org/deep");
    fake_repo(&root.join(".hidden/secret"), "https://github.com/Org/secret");
    fake_repo(&root.join("node_modules/pkg"), "https://github.com/Org/pkg");
    fake_repo(&root.join("bsprintf/sub/inner"), "https://github.com/Org/inner");
    fake_repo(&root.join("archive/maths/101pong"), "https://github.com/Org/101pong");
    #[cfg(unix)]
    {
        fake_repo(&t.path("elsewhere/linked"), "https://github.com/Org/linked");
        std::os::unix::fs::symlink(t.path("elsewhere"), root.join("link")).unwrap();
    }

    let found: Vec<(String, bool)> = scan(&root, "archive").into_iter().map(|r| (r.rel, r.archived)).collect();
    assert_eq!(
        found,
        vec![
            ("bsprintf".into(), false),
            ("maths/110borwein".into(), false),
            ("maths/s1/notes/104intersection".into(), false),
            ("maths/101pong".into(), true),
        ]
    );
    let first = &scan(&root, "archive")[0];
    assert_eq!(first.remote.as_deref(), Some("git@github.com:Org/bsprintf.git"));

    let f = folders(&root, "archive");
    assert_eq!(f, vec!["", "a", "a/b", "a/b/c", "maths", "maths/s1", "maths/s1/notes"]);
}

// ---------- defense ----------

fn activity(name: &str, start: &str) -> ActivityView {
    ActivityView { name: name.into(), start: Some(start.into()), end: None, mandatory: true, status: None, event_id: None }
}

#[test]
fn the_defense_is_the_last_activity_named_so_and_frees_the_folder_at_18_in_paris() {
    let acts = [
        activity("Kick-off My Hunter", "2026-11-10T09:00+01:00"),
        activity("Défense My Hunter", "2026-12-10T09:00+01:00"),
        activity("Follow-up", "2026-12-20T09:00+01:00"),
        activity("SOUTENANCE finale", "2026-12-15T14:00+01:00"),
    ];
    let d = defense_start(&acts).unwrap();
    assert_eq!(local(d), "2026-12-15T14:00+01:00");
    assert_eq!(archivable_at(d), Utc.with_ymd_and_hms(2026, 12, 15, 17, 0, 0).unwrap());
    assert_eq!(defense_start(&acts[..1]), None);
    assert!(defense_start(&[activity("Defense", "2026-06-10T10:00+02:00")]).is_some());
    // Summer time: 18:00 in Paris is 16:00 UTC.
    let summer = defense_start(&[activity("defense", "2026-06-10T10:00+02:00")]).unwrap();
    assert_eq!(archivable_at(summer), Utc.with_ymd_and_hms(2026, 6, 10, 16, 0, 0).unwrap());
    // A defense late in the evening: still that day's 18:00 (already past when it ends).
    let late = defense_start(&[activity("Défense", "2026-12-10T19:30+01:00")]).unwrap();
    assert_eq!(archivable_at(late), Utc.with_ymd_and_hms(2026, 12, 10, 17, 0, 0).unwrap());
}

// ---------- archive ----------

#[test]
fn archiving_keeps_the_relative_path_and_never_overwrites() {
    let t = Tmp::new("archive");
    let root = t.path("epitech");
    let project = root.join("maths/110borwein");
    fake_repo(&project, "https://github.com/Org/110borwein");
    fs::write(project.join("main.py"), "print(1)").unwrap();

    assert_eq!(archive_destination(&root, "archive", &project).unwrap(), root.join("archive/maths/110borwein"));
    assert!(archive_destination(&root, "archive", &t.path("elsewhere/x")).is_err());
    assert!(archive_destination(&root, "archive", &root.join("archive/maths/x")).is_err());
    assert!(archive_destination(&root, "archive", &root).is_err());

    // Something already there: refused, nothing moves.
    fs::create_dir_all(root.join("archive/maths/110borwein")).unwrap();
    assert!(move_to_archive(&root, "archive", &project).unwrap_err().contains("already exists"));
    assert!(project.join("main.py").exists());
    fs::remove_dir_all(root.join("archive")).unwrap();

    let dest = move_to_archive(&root, "archive", &project).unwrap();
    assert_eq!(fs::read_to_string(dest.join("main.py")).unwrap(), "print(1)");
    assert!(!project.exists());
    assert!(root.join("maths").is_dir(), "the category folder stays");
}

// ---------- git ----------

#[test]
fn clones_from_a_local_remote_and_tells_what_is_not_pushed() {
    let t = Tmp::new("git");
    let url = server(&t, "proj");
    let dest = t.path("epitech/proj");
    fs::create_dir_all(t.path("epitech")).unwrap();
    run_clone(&url, &dest, Duration::from_secs(60)).unwrap();
    assert!(dest.join("main.c").exists());
    assert!(run_clone(&url, &dest, Duration::from_secs(60)).unwrap_err().contains("already exists"));

    let clean = git_state(&dest).unwrap();
    assert_eq!(clean, GitState { dirty: false, upstream: true, unpushed: Some(0) });
    assert!(clean.safe());

    fs::write(dest.join("new.c"), "").unwrap();
    assert!(git_state(&dest).unwrap().dirty);
    git(&dest, &["add", "."]);
    git(&dest, &["commit", "-q", "-m", "wip"]);
    let ahead = git_state(&dest).unwrap();
    assert_eq!((ahead.dirty, ahead.unpushed), (false, Some(1)));
    assert!(!ahead.safe());
    git(&dest, &["push", "-q"]);
    assert!(git_state(&dest).unwrap().safe());

    // A repository that never had a remote: nothing says it is saved anywhere.
    let alone = t.path("epitech/alone");
    fs::create_dir_all(&alone).unwrap();
    git(&alone, &["init", "-q"]);
    fs::write(alone.join("a"), "").unwrap();
    git(&alone, &["add", "."]);
    git(&alone, &["commit", "-q", "-m", "a"]);
    let s = git_state(&alone).unwrap();
    assert_eq!((s.upstream, s.safe()), (false, false));
}

#[test]
fn a_failed_clone_leaves_nothing_and_says_why() {
    let t = Tmp::new("clonefail");
    let dest = t.path("missing-clone");
    let err = run_clone(&format!("file://{}", t.path("nothing-here.git").display()), &dest, Duration::from_secs(60)).unwrap_err();
    assert!(err.starts_with("Repository not found") || err.starts_with("Clone failed"), "{err}");
    assert!(!dest.exists());
    assert_eq!(clone_error("git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository."), "SSH authentication failed: git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.");
    assert!(clone_error("Host key verification failed.").starts_with("SSH host key unknown"));
    assert!(clone_error("ssh: Could not resolve hostname github.com\nfatal: Could not read from remote repository.").starts_with("Network unreachable"));
}

#[test]
fn clones_only_go_to_an_existing_plain_folder_of_the_root() {
    let t = Tmp::new("clonedest");
    let root = t.path("epitech");
    fs::create_dir_all(root.join("maths")).unwrap();
    fake_repo(&root.join("bsprintf"), "https://github.com/Org/bsprintf");
    assert_eq!(clone_destination(&root, "archive", "maths", "110borwein").unwrap(), root.join("maths/110borwein"));
    assert_eq!(clone_destination(&root, "archive", "", "110borwein").unwrap(), root.join("110borwein"));
    for bad in ["../x", "/tmp", "bsprintf", "archive", "nope", "maths/../.."] {
        assert!(clone_destination(&root, "archive", bad, "x").is_err(), "{bad}");
    }
    assert!(clone_destination(&root, "archive", "", "bsprintf").unwrap_err().contains("already exists"));
}

// ---------- with the API (fake, GET only) ----------

const GH: &str = "git@github.com:EpitechPGE1-2026/G-MUL-100-PAR-1-1-myhunter-moi.git";

fn project(id: i64, defense: &str) -> (Value, Value) {
    let p = json!({
        "id": id, "name": format!("Projet {id}"),
        "startDate": "2026-11-01T08:00:00.000Z", "endDate": "2026-12-06T22:42:00.000Z",
        "unitInstance": { "unitCode": "G-MUL-100", "code": "PAR-1-1", "schoolYear": 2026 },
        "registrations": [{ "id": 700 + id, "members": [{ "login": "moi@epitech.eu" }] }],
    });
    let acts = json!([{ "name": "Défense", "startDate": defense, "endDate": defense }]);
    (p, acts)
}

fn api(defense: &'static str) -> crate::client::Client {
    fake(move |path, _| {
        let (p, acts) = project(1, defense);
        Some(match path {
            "/units/instances/projects" => json!([p]),
            "/students/test-results" => json!([]),
            "/units/2026/G-MUL-100/PAR-1-1/projects/1/registrations/me" => json!({
                "repoLink": "https://github.com/EpitechPGE1-2026/G-MUL-100-PAR-1-1-myhunter-moi",
                "members": [{ "login": "jane.doe@epitech.eu" }],
            }),
            "/units/instances/projects/1/my-activities" => acts,
            _ => return None,
        })
    })
    .0
}

fn audit_lines(path: &Path) -> Vec<Value> {
    fs::read_to_string(path).unwrap_or_default().lines().map(|l| serde_json::from_str(l).unwrap()).collect()
}

#[test]
fn the_repo_link_is_read_and_matched_to_the_local_folder() {
    let t = Tmp::new("overview");
    let root = t.path("epitech");
    fake_repo(&root.join("maths/myhunter"), GH);
    fake_repo(&root.join("other"), "https://github.com/Someone/else");
    let c = api("2026-12-10T08:00:00.000Z");
    let list = projects::projects(&c).unwrap();
    let repo = list[0].repo.clone().unwrap();
    assert_eq!(repo, RepoLinks {
        web: "https://github.com/EpitechPGE1-2026/G-MUL-100-PAR-1-1-myhunter-moi".into(),
        ssh: GH.into(),
        https: "https://github.com/EpitechPGE1-2026/G-MUL-100-PAR-1-1-myhunter-moi.git".into(),
        name: "G-MUL-100-PAR-1-1-myhunter-moi".into(),
    });
    assert!(!serde_json::to_string(&list).unwrap().contains("jane.doe"), "only repoLink is read from my group");
    let cfg = WorkspaceConfig { root: Some(root.to_string_lossy().into()), ..Default::default() };
    let o = overview(&c, &cfg, Some(&root)).unwrap();
    let linked: Vec<(Option<i64>, &str)> = o.local.iter().map(|l| (l.project_id, l.repo.rel.as_str())).collect();
    assert_eq!(linked, vec![(Some(1), "maths/myhunter"), (None, "other")]);
    assert_eq!(o.folders, vec!["", "maths"]);
}

#[test]
fn after_the_defense_a_clean_project_is_archived_and_an_unpushed_one_stays() {
    let t = Tmp::new("auto");
    let root = t.path("epitech");
    let url = server(&t, "myhunter");
    let folder = root.join("maths/myhunter");
    fs::create_dir_all(root.join("maths")).unwrap();
    checkout(&url, &folder, GH);
    let audit_to = t.path("audit.jsonl");
    let cfg = WorkspaceConfig { root: None, archive: "archive".into(), auto_archive: true };
    let c = api("2026-12-10T08:00:00.000Z"); // 09:00 in Paris: archivable from 18:00

    // Defense day, 17:59 in Paris: not yet.
    let before = Utc.with_ymd_and_hms(2026, 12, 10, 16, 59, 0).unwrap();
    assert!(check_archives(&c, &cfg, &root, false, before, &audit_to).unwrap().is_empty());
    assert!(archive_project(&c, &cfg, &root, 1, false, before, &audit_to).unwrap_err().contains("not over"));

    // Something not committed: left in place, reported.
    fs::write(folder.join("todo.txt"), "").unwrap();
    let next_day = Utc.with_ymd_and_hms(2026, 12, 11, 8, 0, 0).unwrap(); // the PC was off at 18:00
    let ev = check_archives(&c, &cfg, &root, false, next_day, &audit_to).unwrap();
    assert_eq!((ev.len(), ev[0].state.as_str()), (1, "blocked"));
    assert!(folder.exists());
    assert!(archive_project(&c, &cfg, &root, 1, false, next_day, &audit_to).unwrap_err().contains("Unpushed"));

    // Automatic archiving off: only said to be due.
    fs::remove_file(folder.join("todo.txt")).unwrap();
    let off = WorkspaceConfig { auto_archive: false, ..cfg.clone() };
    let ev = check_archives(&c, &off, &root, false, next_day, &audit_to).unwrap();
    assert_eq!(ev[0].state, "due");
    assert!(folder.exists());
    // Forced from the settings: archived even with automatic archiving off.
    let ev = check_archives(&c, &off, &root, true, next_day, &audit_to).unwrap();
    assert_eq!((ev[0].state.as_str(), ev[0].to.as_deref()), ("archived", Some("archive/maths/myhunter")));
    assert_eq!(audit_lines(&audit_to).last().unwrap()["how"].as_str(), Some("forced"));
    fs::rename(root.join("archive/maths/myhunter"), &folder).unwrap();

    // Clean and on: moved to archive/maths/myhunter, written to the audit log.
    let ev = check_archives(&c, &cfg, &root, false, next_day, &audit_to).unwrap();
    assert_eq!((ev[0].state.as_str(), ev[0].to.as_deref()), ("archived", Some("archive/maths/myhunter")));
    assert!(!folder.exists());
    assert!(root.join("archive/maths/myhunter/main.c").exists());
    let log = audit_lines(&audit_to);
    assert_eq!((log.last().unwrap()["action"].as_str(), log.last().unwrap()["ok"].as_bool()), (Some("archive_project"), Some(true)));
    // Archived: nothing more to do, it stays listed as archived.
    assert!(check_archives(&c, &cfg, &root, false, next_day, &audit_to).unwrap().is_empty());
    let o = overview(&c, &WorkspaceConfig { root: Some("x".into()), ..cfg.clone() }, Some(&root)).unwrap();
    assert_eq!((o.local[0].project_id, o.local[0].repo.archived, o.local[0].repo.rel.as_str()), (Some(1), true, "maths/myhunter"));
}

#[test]
fn the_button_can_archive_unpushed_work_once_confirmed() {
    let t = Tmp::new("manual");
    let root = t.path("epitech");
    let url = server(&t, "myhunter");
    let folder = root.join("myhunter");
    fs::create_dir_all(&root).unwrap();
    checkout(&url, &folder, GH);
    fs::write(folder.join("wip.c"), "").unwrap();
    let audit_to = t.path("audit.jsonl");
    let cfg = WorkspaceConfig { auto_archive: false, ..Default::default() };
    let c = api("2026-12-10T08:00:00.000Z");
    let now = Utc.with_ymd_and_hms(2026, 12, 10, 18, 0, 0).unwrap();
    assert!(archive_project(&c, &cfg, &root, 1, false, now, &audit_to).is_err());
    assert_eq!(archive_project(&c, &cfg, &root, 1, true, now, &audit_to).unwrap(), "archive/myhunter");
    assert!(root.join("archive/myhunter/wip.c").exists());
    assert_eq!(audit_lines(&audit_to).last().unwrap()["how"], "manual, unpushed accepted");
    assert!(archive_project(&c, &cfg, &root, 1, true, now, &audit_to).unwrap_err().contains("not found"));
}
