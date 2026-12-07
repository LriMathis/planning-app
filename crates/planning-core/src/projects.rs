//! My projects of the year: deadlines, group size, last moulinette run, and a project's page
//! (description, my activities, subject files, runs left). Read only, GET and nothing else.
//!
//! Privacy: the project list only carries my own group, and only its size is kept. The project
//! page (`/units/instances/projects/{id}`) lists every group of the project: only the description
//! and the slug are read from it. From my group (`registrations/me`) only `repoLink` is read; the
//! repository name may hold the login of whoever created it, so the UI never saves it to disk.

use chrono::{Duration, Utc};
use serde::Serialize;
use serde_json::Value;

use crate::client::Client;
use crate::mouli::{self, clip, int, items, local_date, school_year, segment_ok, text, RunSummary};
use crate::parallel::{both, parallel, MAX_PARALLEL};
use crate::planning::{local, parse_any};
use crate::workspace;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GroupSize {
    /// Members of my group: a number, never who.
    pub size: Option<usize>,
    pub min: Option<i64>,
    pub max: Option<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectView {
    pub id: i64,
    pub name: String,
    pub unit_code: String,
    pub unit_name: Option<String>,
    pub start: Option<String>,
    pub end: Option<String>,
    pub registration_closes: Option<String>,
    pub group: GroupSize,
    pub repo_enabled: bool,
    /// Latest moulinette run of this project, if any.
    pub last_run: Option<RunSummary>,
    /// My group's GitHub repository, read for the projects not over for long (`REPO_DAYS`).
    pub repo: Option<RepoLinks>,
}

/// The ways to reach my group's repository, all derived from its `repoLink`.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RepoLinks {
    /// `https://github.com/Org/repo`: the page, opened in the browser.
    pub web: String,
    /// `git@github.com:Org/repo.git`: what Epitech repositories are cloned with.
    pub ssh: String,
    pub https: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ActivityView {
    pub name: String,
    pub start: Option<String>,
    pub end: Option<String>,
    pub mandatory: bool,
    /// `registered`, `present`, `absent`…
    pub status: Option<String>,
    pub event_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    /// `folder/file.pdf`, the `path` the text endpoint expects.
    pub path: String,
    pub mime: Option<String>,
    pub size: Option<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Delivery {
    pub commit: Option<String>,
    pub branch: Option<String>,
    pub pushed: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Quota {
    pub remaining: Option<i64>,
    pub total: Option<i64>,
    pub consumed: Option<i64>,
    pub last_delivery: Option<Delivery>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDetail {
    pub project: ProjectView,
    pub slug: Option<String>,
    pub year: Option<i64>,
    pub description: Option<String>,
    /// Whether I lead my group (compared with my login; no login is sent).
    pub i_am_leader: Option<bool>,
    pub activities: Vec<ActivityView>,
    pub files: Vec<FileEntry>,
    /// Runs left, read with the GET of the `ta` path; `None` when it cannot be read.
    pub quota: Option<Quota>,
    /// Start of the defense (last activity named "Défense" or "Soutenance"), if any.
    pub defense: Option<String>,
    /// From when the project folder can go to the archive: 18:00 (Paris) the day of the defense.
    pub archivable_at: Option<String>,
}

/// A subject file. Text files come with their text; a PDF only says it can be opened in the
/// browser (`open_url` re-reads its short-lived link when asked).
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFile {
    pub path: String,
    pub text: Option<String>,
    pub truncated: bool,
    pub mime: Option<String>,
    pub openable: bool,
    pub reason: Option<String>,
}

const MAX_PAGES: i64 = 20;
const FILE_CHARS: usize = 60_000;

/// `/units/instances/projects?registeredOnly=true`, every page (`limit` is at most 100).
fn raw_projects(c: &Client) -> Result<Vec<Value>, String> {
    let year = school_year(c)?;
    let mut out = vec![];
    for page in 1..=MAX_PAGES {
        let resp = c
            .get_cached(
                "/units/instances/projects",
                &[
                    ("registeredOnly", "true".into()),
                    ("schoolYear", year.clone()),
                    ("limit", "100".into()),
                    ("page", page.to_string()),
                ],
            )
            .map_err(|e| e.to_string())?;
        if resp.is_array() {
            return Ok(items(resp));
        }
        let pages = int(&resp["meta"]["pages"]).unwrap_or(1);
        out.extend(items(resp));
        if page >= pages {
            break;
        }
    }
    Ok(out)
}

fn view(p: &Value, last_run: Option<RunSummary>, repo: Option<RepoLinks>) -> ProjectView {
    let ui = &p["unitInstance"];
    ProjectView {
        id: int(&p["id"]).unwrap_or_default(),
        name: text(&p["name"]).unwrap_or_default(),
        unit_code: text(&ui["unitCode"]).unwrap_or_default(),
        unit_name: text(&ui["name"]),
        start: local_date(&p["startDate"]),
        end: local_date(&p["endDate"]),
        registration_closes: local_date(&p["endRegistrationDate"]),
        group: GroupSize {
            size: p["registrations"][0]["members"].as_array().map(Vec::len),
            min: int(&p["groupSizeMin"]),
            max: int(&p["groupSizeMax"]),
        },
        repo_enabled: p["repoEnabled"].as_bool().unwrap_or(false),
        last_run,
        repo,
    }
}

/// `/units/{year}/{unit}/{instance}/projects/{id}/registrations`, the path of my group's pages.
fn registrations_path(p: &Value) -> Option<String> {
    let ui = &p["unitInstance"];
    let year = text(&ui["schoolYear"]).or_else(|| text(&p["schoolYear"]))?;
    let (unit, instance, id) = (text(&ui["unitCode"])?, text(&ui["code"])?, int(&p["id"])?);
    [&year, &unit, &instance]
        .iter()
        .all(|s| segment_ok(s))
        .then(|| format!("/units/{year}/{unit}/{instance}/projects/{id}/registrations"))
}

/// My group's repository (`registrations/me` → `repoLink`). Nothing else of the answer is read:
/// it lists the members.
fn my_repo(c: &Client, p: &Value) -> Option<RepoLinks> {
    let me = c.get_cached(&format!("{}/me", registrations_path(p)?), &[]).ok()?;
    let me = if me.is_array() { me[0].clone() } else { me };
    let link = me["repoLink"].as_str().or_else(|| me["registration"]["repoLink"].as_str())?;
    let r = workspace::parse_github(link)?;
    Some(RepoLinks { web: r.web(), ssh: r.ssh(), https: r.https(), name: r.name })
}

/// Repositories are read for the projects not over, or over for less than this: the defense
/// (and so the archiving of the folder) comes some weeks after the end.
const REPO_DAYS: i64 = 90;

fn wants_repo(p: &Value) -> bool {
    let recent = Utc::now() - Duration::days(REPO_DAYS);
    p["endDate"].as_str().and_then(|d| parse_any(d).ok()).is_none_or(|end| end > recent)
}

/// My projects of the year with their last run, the closest deadline first.
pub fn projects(c: &Client) -> Result<Vec<ProjectView>, String> {
    // The results are optional here: a project still shows without them.
    let (raw, runs) = both(|| raw_projects(c), || mouli::results(c).unwrap_or_default());
    let raw = raw?;
    // One request per project for its repository, a few at a time.
    let repos = parallel(&raw, MAX_PARALLEL, |p| if wants_repo(p) { my_repo(c, p) } else { None });
    let mut out: Vec<ProjectView> = raw
        .iter()
        .zip(repos)
        .map(|(p, repo)| {
            let id = int(&p["id"]);
            // `runs` is newest first: the first match is the last run.
            let last = runs.iter().find(|r| r.project_instance_id.is_some() && r.project_instance_id == id).cloned();
            view(p, last, repo)
        })
        .collect();
    out.sort_by(|a, b| a.end.cmp(&b.end));
    Ok(out)
}

fn find(c: &Client, id: i64) -> Result<Value, String> {
    raw_projects(c)?
        .into_iter()
        .find(|p| int(&p["id"]) == Some(id))
        .ok_or_else(|| format!("Project {id} is not one of my projects this year"))
}

pub(crate) fn activities(v: Value) -> Vec<ActivityView> {
    items(v)
        .iter()
        .map(|a| ActivityView {
            name: text(&a["name"]).or_else(|| text(&a["title"])).unwrap_or_default(),
            start: local_date(&a["startDate"]),
            end: local_date(&a["endDate"]),
            mandatory: a["mandatory"].as_bool().unwrap_or(false),
            status: text(&a["status"]),
            event_id: int(&a["eventId"]),
        })
        .collect()
}

/// The subject tree (`childrens` in the API, `children` just in case) as a flat list of files.
fn files(tree: &Value) -> Vec<FileEntry> {
    fn walk(nodes: &Value, prefix: &str, out: &mut Vec<FileEntry>) {
        for n in nodes.as_array().into_iter().flatten() {
            let Some(name) = text(&n["name"]) else { continue };
            let path = if prefix.is_empty() { name } else { format!("{prefix}/{name}") };
            if n["kind"].as_str() == Some("file") {
                out.push(FileEntry { path: path.clone(), mime: text(&n["blob"]["mimeType"]), size: int(&n["blob"]["size"]) });
            }
            walk(n.get("childrens").unwrap_or(&n["children"]), &path, out);
        }
    }
    let mut out = vec![];
    walk(tree, "", &mut out);
    out
}

/// GET of `/units/{year}/{unit}/{instance}/projects/{id}/registrations/{reg}/ta`. A POST on this
/// same path launches a moulinette run: this app never sends it.
fn quota(c: &Client, p: &Value) -> Option<Quota> {
    let reg = int(&p["registrations"][0]["id"])?;
    let t = c.get(&format!("{}/{reg}/ta", registrations_path(p)?), &[]).ok()?;
    let d = &t["lastDelivery"];
    Some(Quota {
        remaining: int(&t["quota"]["remaining"]),
        total: int(&t["quota"]["total"]),
        consumed: int(&t["quota"]["consumed"]),
        last_delivery: d.is_object().then(|| Delivery {
            commit: d["commit"].as_str().map(|c| c.chars().take(8).collect()),
            branch: text(&d["branch"]),
            pushed: local_date(&d["pushedAt"]),
        }),
    })
}

/// One of my projects in full. Each part that cannot be read is left empty rather than failing
/// the whole page (the subject may be unpublished, the quota unknown).
pub fn project(c: &Client, id: i64) -> Result<ProjectDetail, String> {
    let p = find(c, id)?;
    let me = c.profile()?["login"].as_str().unwrap_or_default().to_string();
    let base = format!("/units/instances/projects/{id}");
    let ((detail, acts), (tree, quota)) = both(
        || both(|| c.get(&base, &[]).ok(), || c.get_cached(&format!("{base}/my-activities"), &[]).ok()),
        || both(|| c.get(&format!("{base}/related-resources/files"), &[]).ok(), || both(|| quota(c, &p), || my_repo(c, &p))),
    );
    let (quota, repo) = quota;
    let activities = acts.map(activities).unwrap_or_default();
    let defense = workspace::defense_start(&activities);
    let detail = detail.unwrap_or(Value::Null);
    let leader = p["registrations"][0]["leaderLogin"].as_str();
    let last_run = mouli::results(c).ok().and_then(|runs| runs.into_iter().find(|r| r.project_instance_id == Some(id)));
    Ok(ProjectDetail {
        project: view(&p, last_run, repo),
        slug: text(&detail["projectTemplate"]["metadata"]["slug"]),
        year: int(&p["unitInstance"]["schoolYear"]).or_else(|| int(&p["schoolYear"])),
        description: description(&detail).or_else(|| description(&p)),
        i_am_leader: leader.filter(|_| !me.is_empty()).map(|l| l == me),
        activities,
        files: tree.as_ref().map(files).unwrap_or_default(),
        quota,
        defense: defense.map(local),
        archivable_at: defense.map(|d| local(workspace::archivable_at(d).fixed_offset())),
    })
}

/// The description as plain text: it may be written in HTML on the intranet.
fn description(v: &Value) -> Option<String> {
    let raw = v["description"].as_str()?;
    let plain = if raw.contains('<') { crate::teams::html_to_text(raw) } else { raw.to_string() };
    clip(&Value::String(plain), 6_000)
}

fn path_ok(path: &str) -> bool {
    !path.is_empty() && path.len() <= 500 && !path.chars().any(char::is_control)
}

fn read_file(c: &Client, id: i64, path: &str) -> Result<Value, String> {
    if !path_ok(path) {
        return Err("Bad file path".into());
    }
    find(c, id)?; // only my own projects
    c.get(&format!("/units/instances/projects/{id}/related-resources/text"), &[("path", path.to_string())])
        .map_err(|e| e.to_string())
}

/// A presigned link of the subject PDF, as the API gives it: https, signed (S3 `X-Amz-Signature`
/// or the older `Signature=`), no space or control character. Anything else is not opened.
pub fn subject_url(t: &Value) -> Option<String> {
    let url = t["url"].as_str()?.trim();
    let host = url.strip_prefix("https://")?.split(['/', '?', '#']).next()?;
    let signed = url.contains("X-Amz-Signature=") || url.contains("Signature=");
    let clean = !url.chars().any(|c| c.is_whitespace() || c.is_control());
    (!host.is_empty() && !host.contains('@') && signed && clean).then(|| url.to_string())
}

/// The text of a subject file, or whether it can be opened in the browser (PDF).
pub fn project_file(c: &Client, id: i64, path: &str) -> Result<ProjectFile, String> {
    let t = read_file(c, id, path)?;
    let mut f = ProjectFile {
        path: path.to_string(),
        text: None,
        truncated: false,
        mime: text(&t["mimeType"]),
        openable: subject_url(&t).is_some(),
        reason: text(&t["unreadableReason"]),
    };
    let body = if t.is_string() { &t } else { &t["text"] };
    if let Some(s) = body.as_str() {
        f.truncated = t["truncated"].as_bool().unwrap_or(false) || s.chars().count() > FILE_CHARS;
        f.text = clip(body, FILE_CHARS);
    }
    Ok(f)
}

/// The link to open a subject PDF with, read fresh (presigned links expire). It comes from
/// my.epitech.eu's answer only, never from the page.
pub fn open_url(c: &Client, id: i64, path: &str) -> Result<String, String> {
    subject_url(&read_file(c, id, path)?).ok_or_else(|| "No subject link to open".to_string())
}

#[cfg(test)]
mod tests;
