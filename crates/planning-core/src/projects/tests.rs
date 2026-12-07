//! Projects without the network: fixtures shaped like docs/API.md (my-epitech-mcp), a fake
//! my.epitech.eu that fails on anything but GET (see mouli/tests.rs).

use serde_json::{json, Value};

use super::*;
use crate::mouli::tests::{assert_no_one_else, fake, summary_fixture};

const ID: i64 = 4321;

/// A project of `/units/instances/projects?registeredOnly=true`: my group of two only.
fn project_fixture(id: i64, name: &str, end: &str) -> Value {
    json!({
        "id": id,
        "name": name,
        "startDate": "2026-11-10T08:00:00.000Z",
        "endDate": end,
        "endRegistrationDate": "2026-11-17T22:59:00.000Z",
        "groupSizeMin": 1,
        "groupSizeMax": 2,
        "repoEnabled": true,
        "forceRegistration": false,
        "unitInstance": { "unitCode": "G-MUL-100", "code": "PAR-1-1", "name": "Multimedia", "schoolYear": 2026 },
        "registrations": [{
            "id": 777,
            "groupName": "jane.doe-group",
            "leaderLogin": "jane.doe@epitech.eu",
            "members": [
                { "login": "moi@epitech.eu" },
                { "login": "jane.doe@epitech.eu", "firstname": "Jane", "lastname": "Doe" },
            ],
        }],
    })
}

fn routes(path: &str, query: &[(&str, String)]) -> Option<Value> {
    let base = format!("/units/instances/projects/{ID}");
    Some(match path {
        "/units/instances/projects" => {
            assert!(query.contains(&("registeredOnly", "true".into())));
            assert!(query.contains(&("schoolYear", "2026".into())));
            assert!(query.contains(&("limit", "100".into())));
            let page = query.iter().find(|(k, _)| *k == "page").unwrap().1.clone();
            match page.as_str() {
                "1" => json!({ "data": [project_fixture(ID, "My Hunter", "2026-12-14T22:42:00.000Z")], "meta": { "pages": 2 } }),
                _ => json!({ "data": [project_fixture(99, "Bootstrap", "2026-12-01T22:42:00.000Z")], "meta": { "pages": 2 } }),
            }
        }
        "/students/test-results" => json!([
            summary_fixture(2, ID, "2026-11-27T13:05:00.000Z"),
            summary_fixture(1, 55, "2026-11-01T13:05:00.000Z"),
        ]),
        p if p == base => json!({
            "description": "<p>Make a <b>duck hunt</b> &amp; more.</p>",
            "projectTemplate": { "metadata": { "slug": "myhunter", "taQuota": 2 } },
            "registrations": [{ "members": [{ "login": "jane.doe@epitech.eu", "firstname": "Jane" }] }],
            "unitInstance": { "responsibles": [{ "firstname": "Bob", "lastname": "Staff" }] },
        }),
        p if p == format!("{base}/my-activities") => json!([
            { "name": "Kick-off My Hunter", "startDate": "2026-11-10T09:00:00.000Z", "endDate": "2026-11-10T10:00:00.000Z",
              "mandatory": true, "status": "present", "eventId": 31 },
        ]),
        p if p == format!("{base}/related-resources/files") => json!([
            { "name": "subject", "kind": "folder", "childrens": [
                { "name": "my_hunter.pdf", "kind": "file", "blob": { "mimeType": "application/pdf", "size": 120000 } },
                { "name": "assets", "kind": "folder", "childrens": [
                    { "name": "README.md", "kind": "file", "blob": { "mimeType": "text/markdown", "size": 30 } },
                ] },
            ] },
        ]),
        "/units/2026/G-MUL-100/PAR-1-1/projects/4321/registrations/777/ta" => json!({
            "quota": { "remaining": 1, "total": 2, "consumed": 1 },
            "runs": [{ "state": "done", "requestedBy": "jane.doe@epitech.eu" }],
            "lastDelivery": { "commit": "0123456789abcdef", "branch": "main", "pushedAt": "2026-11-26T20:00:00.000Z",
                              "author": "jane.doe@epitech.eu" },
        }),
        p if p == format!("{base}/related-resources/text") => {
            let file = query.iter().find(|(k, _)| *k == "path").unwrap().1.clone();
            match file.as_str() {
                "subject/my_hunter.pdf" => json!({ "mimeType": "application/pdf", "text": null,
                    "url": "https://bucket.s3.eu-west-3.amazonaws.com/s/my_hunter.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=abc" }),
                _ => json!({ "mimeType": "text/markdown", "text": "# Assets\nUse them.", "truncated": false }),
            }
        }
        _ => return None,
    })
}

#[test]
fn projects_read_every_page_keep_the_group_size_and_join_the_last_run() {
    let (c, _) = fake(routes);
    let list = projects(&c).unwrap();
    // Closest deadline first.
    assert_eq!(list.iter().map(|p| p.id).collect::<Vec<_>>(), vec![99, ID]);
    let hunter = &list[1];
    assert_eq!(hunter.group, GroupSize { size: Some(2), min: Some(1), max: Some(2) });
    assert_eq!(hunter.end.as_deref(), Some("2026-12-14T23:42+01:00"));
    assert_eq!(hunter.last_run.as_ref().map(|r| r.run_id), Some(2));
    assert_eq!(list[0].last_run, None);
    assert_no_one_else(&list);
    assert!(!serde_json::to_string(&list).unwrap().contains("jane.doe"));
}

#[test]
fn a_project_page_has_its_subject_activities_and_runs_left_but_no_one_else() {
    let (c, calls) = fake(routes);
    let d = project(&c, ID).unwrap();
    assert_eq!(d.slug.as_deref(), Some("myhunter"));
    assert_eq!(d.year, Some(2026));
    assert_eq!(d.description.as_deref(), Some("Make a duck hunt & more."));
    assert_eq!(d.i_am_leader, Some(false));
    assert_eq!(d.activities.len(), 1);
    assert_eq!((d.activities[0].status.as_deref(), d.activities[0].event_id), (Some("present"), Some(31)));
    let paths: Vec<&str> = d.files.iter().map(|f| f.path.as_str()).collect();
    assert_eq!(paths, vec!["subject/my_hunter.pdf", "subject/assets/README.md"]);
    let q = d.quota.as_ref().unwrap();
    assert_eq!((q.remaining, q.total, q.consumed), (Some(1), Some(2), Some(1)));
    assert_eq!(q.last_delivery.as_ref().unwrap().commit.as_deref(), Some("01234567"));
    assert_no_one_else(&d);
    assert!(!serde_json::to_string(&d).unwrap().contains("jane.doe"));
    assert!(!serde_json::to_string(&d).unwrap().contains("Staff"));
    // Only GETs went out (the fake fails on anything else), the `ta` one among them.
    assert!(calls.lock().unwrap().iter().any(|c| c.ends_with("/ta[]")));
}

#[test]
fn another_students_project_is_refused() {
    let (c, _) = fake(routes);
    assert!(project(&c, 5).unwrap_err().contains("not one of my projects"));
    assert!(project_file(&c, 5, "subject/my_hunter.pdf").is_err());
}

#[test]
fn subject_files_give_their_text_or_a_pdf_to_open() {
    let (c, _) = fake(routes);
    let md = project_file(&c, ID, "subject/assets/README.md").unwrap();
    assert_eq!(md.text.as_deref(), Some("# Assets\nUse them."));
    assert!(!md.openable);
    let pdf = project_file(&c, ID, "subject/my_hunter.pdf").unwrap();
    assert_eq!(pdf.text, None);
    assert!(pdf.openable);
    assert!(!serde_json::to_string(&pdf).unwrap().contains("amazonaws"), "the link stays in Rust");
    assert!(open_url(&c, ID, "subject/my_hunter.pdf").unwrap().starts_with("https://bucket.s3."));
    assert!(open_url(&c, ID, "subject/assets/README.md").is_err());
    assert!(project_file(&c, ID, "bad\npath").is_err());
}

#[test]
fn only_signed_https_links_are_opened() {
    let ok = |u: &str| subject_url(&json!({ "url": u })).is_some();
    assert!(ok("https://b.s3.amazonaws.com/x.pdf?X-Amz-Signature=1"));
    assert!(ok("https://objects.example.net/x.pdf?AWSAccessKeyId=a&Signature=1"));
    assert!(!ok("http://b.s3.amazonaws.com/x.pdf?X-Amz-Signature=1"));
    assert!(!ok("https://b.s3.amazonaws.com/x.pdf"));
    assert!(!ok("file:///etc/passwd?X-Amz-Signature=1"));
    assert!(!ok("javascript:alert(1)//?X-Amz-Signature=1"));
    assert!(!ok("https://user@evil.example/?X-Amz-Signature=1"));
    assert!(!ok("https://b.example/x y?X-Amz-Signature=1"));
    assert!(!ok("https:///x?X-Amz-Signature=1"));
    assert!(subject_url(&json!({ "url": null })).is_none());
}
