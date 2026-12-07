//! Reductions of the moulinette answers, without the network: fixtures shaped like the notes of
//! docs/API.md (my-epitech-mcp), and a fake my.epitech.eu that only accepts GET.

use std::sync::{Arc, Mutex};

use reqwest::Method;
use serde_json::{json, Value};

use super::*;
use crate::client::{ApiError, Client};

/// Logins and names of other people in the fixtures: none may reach a view.
pub(crate) const OTHERS: [&str; 4] = ["jane.doe@epitech.eu", "Jane", "grader.x@epitech.eu", "Bob"];

pub(crate) fn assert_no_one_else(view: &impl serde::Serialize) {
    let out = serde_json::to_string(view).unwrap();
    for who in OTHERS {
        assert!(!out.contains(who), "{who} leaked: {out}");
    }
}

/// A latest-run entry of `/students/test-results`, as observed: two skills, my group of two.
pub(crate) fn summary_fixture(id: i64, pid: i64, date: &str) -> Value {
    json!({
        "id": id,
        "projectInstanceId": pid,
        "context": { "title": "My Hunter", "projectCode": "myhunter", "unitCode": "G-MUL-100", "year": 2026 },
        "properties": {
            "date": date,
            "type": "git",
            "commit": "a1b2c3d4e5f6a7b8c9d0",
            "group": { "members": [
                { "login": "moi@epitech.eu", "firstname": "Moi" },
                { "login": "jane.doe@epitech.eu", "firstname": "Jane", "lastname": "Doe" },
            ] },
        },
        "skillBreakdowns": {
            "Basics": { "count": 10, "passed": 8, "crashed": 1, "mandatoryFailed": 0 },
            "Error handling": { "count": 5, "passed": 2, "crashed": 0, "mandatoryFailed": 1 },
        },
        "prerequisitesMark": 2,
        "failureFlags": ["crash"],
        "codingStyle": { "value": { "Major": 1, "Minor": 3, "Info": 0 }, "penalty": { "Penalty": { "value": 0.5 } } },
        "coverage": { "Default": { "linePercentage": 72.5, "branchPercentage": 40.0 } },
        "grader": { "login": "grader.x@epitech.eu", "firstname": "Bob" },
    })
}

/// `/students/test-results/{pid}/{run}`: every test, style errors by rule, traces.
fn detail_fixture() -> Value {
    json!({
        "id": 912345,
        "context": { "title": "My Hunter", "projectCode": "myhunter", "unitCode": "G-MUL-100", "year": 2026 },
        "properties": { "date": "2026-11-27T13:05:00.000Z", "type": "delivery", "commit": "a1b2c3d4e5f6",
            "group": { "members": ["moi@epitech.eu", "jane.doe@epitech.eu"] } },
        "failureFlags": ["make-error", "coding-style-fail"],
        "skills": [
            { "FullSkillReport": { "name": "Basics", "tests": [
                { "name": "simple run", "passed": true, "crashed": false, "skipped": false, "mandatory": true, "comment": "ok" },
                { "name": "bad args", "passed": false, "crashed": false, "skipped": false, "mandatory": true,
                  "comment": "Expected exit status 84, got 2." },
                { "name": "segv", "passed": false, "crashed": true, "skipped": false, "mandatory": false, "comment": "Segmentation fault" },
            ] } },
            { "BreakdownSkillReport": { "name": "Bonus", "count": 4, "passed": 1, "crashed": 0, "mandatoryFailed": 0 } },
        ],
        "codingStyle": { "Counts": {
            "minor": { "C-L2": 1, "C-G1": 4 },
            "major": { "C-O3": 2, "C-F4": 0 },
            "info": { "C-G10": 1 },
        }, "penalty": { "TooManyErrors": {} } },
        "deliveryError": null,
        "bannedFunctions": [{ "name": "printf" }, "memcpy"],
        "coverage": { "Default": { "coveredLines": 50, "totalLines": 80, "coveredBranches": 3, "totalBranches": 12 } },
        "poolTrace": "x".repeat(TRACE_CHARS + 10),
        "staticTrace": { "errors": 3 },
        "evaluator": { "login": "grader.x@epitech.eu" },
    })
}

/// A fake my.epitech.eu: GET only (anything else fails the test), logs every call.
pub(crate) fn fake(routes: impl Fn(&str, &[(&str, String)]) -> Option<Value> + Send + Sync + 'static) -> (Client, Arc<Mutex<Vec<String>>>) {
    let calls = Arc::new(Mutex::new(vec![]));
    let log = calls.clone();
    let c = Client::fake(Box::new(move |method, path, query, body, _token| {
        assert_eq!(*method, Method::GET, "{method} {path}: only GET is allowed");
        assert!(body.is_none());
        log.lock().unwrap().push(format!("{path}{query:?}"));
        if path == "/auth/verify" {
            return Ok(json!({ "login": "moi@epitech.eu", "cursusSchoolYear": 2026, "cursus": "bachelor", "semester": 1 }));
        }
        routes(path, query).ok_or_else(|| ApiError::Status(404, format!("no route {path}")))
    }));
    (c, calls)
}

#[test]
fn summary_adds_up_the_skills_and_keeps_only_the_group_size() {
    let r = summary(&summary_fixture(912345, 4321, "2026-11-27T13:05:00.000Z"));
    assert_eq!(r.run_id, 912345);
    assert_eq!(r.project_instance_id, Some(4321));
    assert_eq!((r.project.as_str(), r.slug.as_str(), r.unit.as_str(), r.year), ("My Hunter", "myhunter", "G-MUL-100", Some(2026)));
    assert_eq!(r.date.as_deref(), Some("2026-11-27T14:05+01:00"));
    assert_eq!(r.commit.as_deref(), Some("a1b2c3d4"));
    assert_eq!(r.group_size, Some(2));
    assert_eq!(r.tests, TestCounts { passed: 10, total: 15, percent: Some(66.7), crashed: 1, mandatory_failed: 1 });
    assert_eq!(r.failure_flags, vec!["crash"]);
    let cs = r.coding_style.clone().unwrap();
    assert_eq!(cs.counts.get("major"), Some(&1));
    assert_eq!(cs.counts.get("minor"), Some(&3));
    assert_eq!((cs.penalty, cs.too_many_errors), (Some(0.5), false));
    let cov = r.coverage.clone().unwrap();
    assert_eq!((cov.lines_percent, cov.branches_percent), (Some(72.5), Some(40.0)));
    assert_no_one_else(&r);
}

#[test]
fn a_run_without_tests_has_no_percentage() {
    let r = summary(&json!({ "id": 1, "failureFlags": ["delivery-error"], "codingStyle": { "penalty": { "TooManyErrors": {} } } }));
    assert_eq!(r.tests.percent, None);
    assert_eq!(r.tests.total, 0);
    assert!(r.coding_style.unwrap().too_many_errors);
    assert_eq!(r.coverage, None);
    assert_eq!(r.group_size, None);
}

#[test]
fn detail_lists_tests_by_skill_style_rules_and_folds_traces() {
    let d = detail(&detail_fixture(), 4321, 912345);
    assert_eq!(d.run.project_instance_id, Some(4321));
    // No skillBreakdowns in the detail: counted from the skills (3 tests + 4 counted).
    assert_eq!(d.run.tests, TestCounts { passed: 2, total: 7, percent: Some(28.6), crashed: 1, mandatory_failed: 1 });
    let basics = &d.skills[0];
    assert_eq!((basics.name.as_str(), basics.passed, basics.total, basics.crashed, basics.mandatory_failed), ("Basics", 1, 3, 1, 1));
    assert_eq!(basics.tests[0].comment, None, "passed tests keep no comment");
    assert_eq!(basics.tests[1].comment.as_deref(), Some("Expected exit status 84, got 2."));
    assert!(basics.tests[2].crashed);
    let bonus = &d.skills[1];
    assert_eq!((bonus.passed, bonus.total, bonus.tests.len()), (1, 4, 0));
    let rules: Vec<(&str, &str, i64)> = d.style_rules.iter().map(|r| (r.severity.as_str(), r.rule.as_str(), r.count)).collect();
    assert_eq!(rules, vec![("major", "C-O3", 2), ("minor", "C-G1", 4), ("minor", "C-L2", 1), ("info", "C-G10", 1)]);
    assert!(d.run.coding_style.as_ref().unwrap().too_many_errors);
    let cov = d.run.coverage.as_ref().unwrap();
    assert_eq!((cov.lines_covered, cov.lines_total, cov.lines_percent), (Some(50), Some(80), Some(62.5)));
    assert_eq!(cov.branches_percent, Some(25.0));
    assert_eq!(d.delivery_error, None);
    assert_eq!(d.banned_functions, vec!["printf", "memcpy"]);
    assert_eq!(d.pool_trace.as_ref().unwrap().chars().count(), TRACE_CHARS + 1);
    assert_eq!(d.static_trace.as_deref(), Some(r#"{"errors":3}"#));
    assert_no_one_else(&d);
}

#[test]
fn results_use_the_school_year_of_the_profile_and_come_newest_first() {
    let (c, calls) = fake(|path, query| {
        (path == "/students/test-results" && query == [("year", "2026".to_string())]).then(|| {
            json!([
                summary_fixture(1, 10, "2026-10-01T08:00:00.000Z"),
                summary_fixture(2, 11, "2026-11-20T08:00:00.000Z"),
                summary_fixture(3, 12, "2026-11-02T08:00:00.000Z"),
            ])
        })
    });
    let runs = results(&c).unwrap();
    assert_eq!(runs.iter().map(|r| r.run_id).collect::<Vec<_>>(), vec![2, 3, 1]);
    assert_no_one_else(&runs);
    assert!(calls.lock().unwrap().iter().any(|c| c.starts_with("/students/test-results[")));
}

#[test]
fn history_comes_oldest_first_and_refuses_odd_references() {
    let (c, calls) = fake(|path, _| {
        (path == "/students/test-results/history/2026/G-MUL-100/myhunter").then(|| {
            json!({ "data": [
                summary_fixture(2, 10, "2026-11-20T08:00:00.000Z"),
                summary_fixture(1, 10, "2026-11-01T08:00:00.000Z"),
            ] })
        })
    });
    let runs = history(&c, 2026, "G-MUL-100", "myhunter").unwrap();
    assert_eq!(runs.iter().map(|r| r.run_id).collect::<Vec<_>>(), vec![1, 2]);
    for (unit, slug) in [("..", "x"), ("G-MUL-100", "a/b"), ("G-MUL-100", "x?y=1"), ("", "x")] {
        assert!(history(&c, 2026, unit, slug).is_err(), "{unit}/{slug}");
    }
    assert_eq!(calls.lock().unwrap().len(), 1, "a refused reference sends nothing");
}

#[test]
fn run_reads_one_run_with_a_get() {
    let (c, _) = fake(|path, _| (path == "/students/test-results/4321/912345").then(detail_fixture));
    let d = run(&c, 4321, 912345).unwrap();
    assert_eq!(d.run.run_id, 912345);
    assert_eq!(d.skills.len(), 2);
}
