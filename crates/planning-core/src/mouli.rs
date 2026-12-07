//! Moulinette (Hermes) results: the latest run of each project, one run in detail, and every run
//! of a project. Field names come from the reverse-engineered notes of daniilsys/my-epitech-mcp
//! (docs/API.md there), so each one is read defensively: a missing field is `None`, never a panic.
//!
//! Read only, GET and nothing else. The same API launches runs (a POST on the project's
//! `.../registrations/{id}/ta` path): nothing in this crate sends it, and the tests fail on any
//! method other than GET.
//!
//! Privacy, as in the MCP server: views are built from explicit fields. A run lists my group's
//! members by login (`properties.group.members`): only their number is kept. Graders never appear.

use std::collections::BTreeMap;

use chrono::{DateTime, FixedOffset};
use serde::Serialize;
use serde_json::Value;

use crate::client::Client;
use crate::planning::{local, parse_any};

// ---------- small readers shared with projects.rs ----------

/// A string field, or a number written as text (`cursusSchoolYear` comes both ways).
pub(crate) fn text(v: &Value) -> Option<String> {
    match v {
        Value::String(s) if !s.trim().is_empty() => Some(s.trim().to_string()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

pub(crate) fn int(v: &Value) -> Option<i64> {
    v.as_i64().or_else(|| v.as_f64().map(|f| f.round() as i64))
}

/// At most `max` characters, with "…" when cut. Strings as they are, anything else as compact JSON.
pub(crate) fn clip(v: &Value, max: usize) -> Option<String> {
    let s = match v {
        Value::Null => return None,
        Value::String(s) => s.trim().to_string(),
        other => other.to_string(),
    };
    if s.is_empty() {
        return None;
    }
    if s.chars().count() <= max {
        return Some(s);
    }
    Some(s.chars().take(max).collect::<String>() + "…")
}

/// API instant ("…Z") as local Paris time ("2026-11-27T14:05+01:00"), like every date of the app.
pub(crate) fn local_date(v: &Value) -> Option<String> {
    v.as_str().and_then(|s| parse_any(s).ok()).map(local)
}

/// Lists come as a bare array or as `{ data: [...] }` depending on the endpoint.
pub(crate) fn items(v: Value) -> Vec<Value> {
    match v {
        Value::Array(a) => a,
        Value::Object(mut o) => match o.remove("data") {
            Some(Value::Array(a)) => a,
            _ => vec![],
        },
        _ => vec![],
    }
}

/// A path segment taken from the UI (unit code, project slug): letters, digits, `-`, `_`, `.`
/// only, so it can never climb to another endpoint (`..`, `/`, `?`).
pub(crate) fn segment_ok(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 120
        && s != "."
        && s != ".."
        && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

/// The school year the intranet files my results under: `cursusSchoolYear` of the profile
/// (2026 for 2026-2027), the same value the module list is read with.
pub(crate) fn school_year(c: &Client) -> Result<String, String> {
    text(&c.profile()?["cursusSchoolYear"]).ok_or_else(|| "No school year in the profile".to_string())
}

// ---------- views sent to the UI ----------

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TestCounts {
    pub passed: i64,
    pub total: i64,
    /// One decimal, `None` when the run has no test at all (delivery error…).
    pub percent: Option<f64>,
    pub crashed: i64,
    pub mandatory_failed: i64,
}

impl TestCounts {
    fn new(passed: i64, total: i64, crashed: i64, mandatory_failed: i64) -> Self {
        let percent = (total > 0).then(|| (passed as f64 * 1000.0 / total as f64).round() / 10.0);
        TestCounts { passed, total, percent, crashed, mandatory_failed }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CodingStyle {
    /// Errors by severity as the API names them, lowercased (`major`, `minor`, `info`).
    pub counts: BTreeMap<String, i64>,
    /// Mark taken off (`penalty.Penalty.value`).
    pub penalty: Option<f64>,
    /// `penalty.TooManyErrors`: past the threshold, the mark is not just lowered.
    pub too_many_errors: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Coverage {
    pub lines_percent: Option<f64>,
    pub branches_percent: Option<f64>,
    pub lines_covered: Option<i64>,
    pub lines_total: Option<i64>,
    pub branches_covered: Option<i64>,
    pub branches_total: Option<i64>,
}

/// One run, as listed (latest per project, or a project's history).
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RunSummary {
    pub run_id: i64,
    pub project_instance_id: Option<i64>,
    pub project: String,
    /// Project code (`context.projectCode`), the slug of the history endpoint.
    pub slug: String,
    pub unit: String,
    pub year: Option<i64>,
    pub date: Option<String>,
    /// `delivery`, `git` or `bttf`.
    pub kind: Option<String>,
    pub commit: Option<String>,
    /// How many people in my group: never who.
    pub group_size: Option<usize>,
    pub tests: TestCounts,
    /// 2 when the prerequisites are met, 0.5 or 1 otherwise.
    pub prerequisites_mark: Option<f64>,
    /// `delivery-error`, `make-error`, `no-test-passed`, `coding-style-fail`, `crash`…
    pub failure_flags: Vec<String>,
    pub coding_style: Option<CodingStyle>,
    pub coverage: Option<Coverage>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TestView {
    pub name: String,
    pub passed: bool,
    pub crashed: bool,
    pub skipped: bool,
    pub mandatory: bool,
    /// Why it failed (`Expected exit status 84, got 2.`); not kept for passed tests.
    pub comment: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SkillView {
    pub name: String,
    pub passed: i64,
    pub total: i64,
    pub crashed: i64,
    pub mandatory_failed: i64,
    /// Empty when the API only gives the counts (`BreakdownSkillReport`).
    pub tests: Vec<TestView>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StyleRule {
    pub severity: String,
    /// Rule code, e.g. `C-O3`.
    pub rule: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RunDetail {
    pub run: RunSummary,
    pub skills: Vec<SkillView>,
    pub style_rules: Vec<StyleRule>,
    pub delivery_error: Option<String>,
    pub banned_functions: Vec<String>,
    /// Build trace and static analysis trace, cut to `TRACE_CHARS`. Shown folded.
    pub pool_trace: Option<String>,
    pub static_trace: Option<String>,
}

const COMMENT_CHARS: usize = 2_000;
const TRACE_CHARS: usize = 20_000;

// ---------- reduction of the API answers ----------

fn coding_style(cs: &Value) -> Option<CodingStyle> {
    if !cs.is_object() {
        return None;
    }
    let counts: BTreeMap<String, i64> = cs["value"]
        .as_object()
        .into_iter()
        .flatten()
        .filter_map(|(k, v)| int(v).map(|n| (k.to_lowercase(), n)))
        .collect();
    let penalty = cs["penalty"]["Penalty"]["value"].as_f64();
    let too_many_errors = cs["penalty"].get("TooManyErrors").is_some();
    (!counts.is_empty() || penalty.is_some() || too_many_errors).then_some(CodingStyle { counts, penalty, too_many_errors })
}

fn coverage(cov: &Value) -> Option<Coverage> {
    let d = cov.get("Default").unwrap_or(cov);
    if !d.is_object() {
        return None;
    }
    let pct = |covered: Option<i64>, total: Option<i64>| match (covered, total) {
        (Some(c), Some(t)) if t > 0 => Some((c as f64 * 1000.0 / t as f64).round() / 10.0),
        _ => None,
    };
    let (lc, lt) = (int(&d["coveredLines"]), int(&d["totalLines"]));
    let (bc, bt) = (int(&d["coveredBranches"]), int(&d["totalBranches"]));
    let c = Coverage {
        lines_percent: d["linePercentage"].as_f64().or_else(|| pct(lc, lt)),
        branches_percent: d["branchPercentage"].as_f64().or_else(|| pct(bc, bt)),
        lines_covered: lc,
        lines_total: lt,
        branches_covered: bc,
        branches_total: bt,
    };
    (c.lines_percent.is_some() || c.branches_percent.is_some()).then_some(c)
}

/// A run from `/students/test-results` or the history. `skillBreakdowns` maps each skill to
/// `{count, passed, crashed, mandatoryFailed}`; the totals add them up.
pub fn summary(r: &Value) -> RunSummary {
    let skills: Vec<&Value> = r["skillBreakdowns"].as_object().into_iter().flat_map(|o| o.values()).collect();
    let sum = |key: &str| skills.iter().filter_map(|s| int(&s[key])).sum::<i64>();
    let ctx = &r["context"];
    let props = &r["properties"];
    RunSummary {
        run_id: int(&r["id"]).unwrap_or_default(),
        project_instance_id: int(&r["projectInstanceId"]).or_else(|| int(&ctx["projectInstanceId"])),
        project: text(&ctx["title"]).or_else(|| text(&ctx["projectCode"])).unwrap_or_default(),
        slug: text(&ctx["projectCode"]).unwrap_or_default(),
        unit: text(&ctx["unitCode"]).unwrap_or_default(),
        year: int(&ctx["year"]),
        date: local_date(&props["date"]),
        kind: text(&props["type"]),
        commit: props["commit"].as_str().map(|c| c.chars().take(8).collect()),
        group_size: props["group"]["members"].as_array().map(Vec::len),
        tests: TestCounts::new(sum("passed"), sum("count"), sum("crashed"), sum("mandatoryFailed")),
        prerequisites_mark: r["prerequisitesMark"].as_f64(),
        failure_flags: r["failureFlags"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|f| f.as_str().map(str::to_string))
            .collect(),
        coding_style: coding_style(&r["codingStyle"]),
        coverage: coverage(&r["coverage"]),
    }
}

fn skill(s: &Value) -> SkillView {
    // `{FullSkillReport: {...}}` (every test) or `{BreakdownSkillReport: {...}}` (counts only).
    let rep = s.get("FullSkillReport").or_else(|| s.get("BreakdownSkillReport")).unwrap_or(s);
    let tests: Vec<TestView> = rep["tests"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|t| {
            let passed = t["passed"].as_bool().unwrap_or(false);
            TestView {
                name: text(&t["name"]).unwrap_or_default(),
                passed,
                crashed: t["crashed"].as_bool().unwrap_or(false),
                skipped: t["skipped"].as_bool().unwrap_or(false),
                mandatory: t["mandatory"].as_bool().unwrap_or(false),
                comment: if passed { None } else { clip(&t["comment"], COMMENT_CHARS) },
            }
        })
        .collect();
    let count = |f: fn(&TestView) -> bool| tests.iter().filter(|t| f(t)).count() as i64;
    let (passed, total, crashed, mandatory_failed) = if tests.is_empty() {
        (
            int(&rep["passed"]).unwrap_or_default(),
            int(&rep["count"]).unwrap_or_default(),
            int(&rep["crashed"]).unwrap_or_default(),
            int(&rep["mandatoryFailed"]).unwrap_or_default(),
        )
    } else {
        (count(|t| t.passed), tests.len() as i64, count(|t| t.crashed), count(|t| t.mandatory && !t.passed))
    };
    SkillView { name: text(&rep["name"]).unwrap_or_default(), passed, total, crashed, mandatory_failed, tests }
}

const SEVERITY_ORDER: [&str; 3] = ["major", "minor", "info"];

/// `codingStyle.Counts`: `{major: {"C-O3": 2}, minor: {...}, info: {...}}`. Most serious first.
fn style_rules(counts: &Value) -> Vec<StyleRule> {
    let mut out: Vec<StyleRule> = counts
        .as_object()
        .into_iter()
        .flatten()
        .flat_map(|(severity, rules)| {
            let severity = severity.to_lowercase();
            rules.as_object().into_iter().flatten().filter_map(move |(rule, n)| {
                int(n).filter(|n| *n > 0).map(|count| StyleRule { severity: severity.clone(), rule: rule.clone(), count })
            })
        })
        .collect();
    let rank = |s: &str| SEVERITY_ORDER.iter().position(|x| *x == s).unwrap_or(SEVERITY_ORDER.len());
    out.sort_by(|a, b| (rank(&a.severity), -a.count, &a.rule).cmp(&(rank(&b.severity), -b.count, &b.rule)));
    out
}

/// Names of the banned functions used, whatever the shape (strings, objects or a map).
fn banned(v: &Value) -> Vec<String> {
    let mut out: Vec<String> = match v {
        Value::Array(a) => a
            .iter()
            .filter_map(|x| text(x).or_else(|| ["name", "function", "symbol"].iter().find_map(|k| text(&x[*k]))))
            .collect(),
        Value::Object(o) => o.keys().cloned().collect(),
        _ => vec![],
    };
    out.truncate(50);
    out
}

/// A run from `/students/test-results/{projectInstanceId}/{runId}`.
pub fn detail(r: &Value, project_instance_id: i64, run_id: i64) -> RunDetail {
    let mut run = summary(r);
    run.run_id = if run.run_id == 0 { run_id } else { run.run_id };
    run.project_instance_id = run.project_instance_id.or(Some(project_instance_id));
    let skills: Vec<SkillView> = r["skills"].as_array().into_iter().flatten().map(skill).collect();
    // The detail may come without `skillBreakdowns`: count from the skills instead.
    if run.tests.total == 0 && !skills.is_empty() {
        let sum = |f: fn(&SkillView) -> i64| skills.iter().map(f).sum::<i64>();
        run.tests = TestCounts::new(sum(|s| s.passed), sum(|s| s.total), sum(|s| s.crashed), sum(|s| s.mandatory_failed));
    }
    RunDetail {
        run,
        skills,
        style_rules: style_rules(&r["codingStyle"]["Counts"]),
        delivery_error: clip(&r["deliveryError"], 1_500),
        banned_functions: banned(&r["bannedFunctions"]),
        pool_trace: clip(&r["poolTrace"], TRACE_CHARS),
        static_trace: clip(&r["staticTrace"], TRACE_CHARS),
    }
}

fn instant(run: &RunSummary) -> Option<DateTime<FixedOffset>> {
    run.date.as_deref().and_then(|d| parse_any(d).ok())
}

// ---------- reads ----------

/// The latest run of each project this school year, newest first.
pub fn results(c: &Client) -> Result<Vec<RunSummary>, String> {
    let year = school_year(c)?;
    let raw = c.get_cached("/students/test-results", &[("year", year)]).map_err(|e| e.to_string())?;
    let mut runs: Vec<RunSummary> = items(raw).iter().map(summary).collect();
    runs.sort_by_key(|r| std::cmp::Reverse(instant(r)));
    Ok(runs)
}

/// One run in detail. Never cached by the client: a run does not change, the UI keeps it.
pub fn run(c: &Client, project_instance_id: i64, run_id: i64) -> Result<RunDetail, String> {
    let raw = c
        .get(&format!("/students/test-results/{project_instance_id}/{run_id}"), &[])
        .map_err(|e| e.to_string())?;
    Ok(detail(&raw, project_instance_id, run_id))
}

/// Every run of a project, oldest first (the order of the progress chart).
pub fn history(c: &Client, year: i64, unit: &str, slug: &str) -> Result<Vec<RunSummary>, String> {
    if !segment_ok(unit) || !segment_ok(slug) {
        return Err(format!("Bad project reference {unit}/{slug}"));
    }
    let raw = c
        .get_cached(&format!("/students/test-results/history/{year}/{unit}/{slug}"), &[])
        .map_err(|e| e.to_string())?;
    let mut runs: Vec<RunSummary> = items(raw).iter().map(summary).collect();
    runs.sort_by_key(instant);
    Ok(runs)
}

#[cfg(test)]
pub(crate) mod tests;
