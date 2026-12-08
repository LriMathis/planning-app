//! Advice: which activities and modules fit the rules. Port of `~/epiplan/planning/advice.py`.
//! Nothing here writes to my.epitech.eu.

use std::collections::{BTreeMap, HashSet};

use chrono::{DateTime, Duration, NaiveDate, Utc};
use serde::Serialize;

use crate::client::Client;
use crate::planning::{self, parse_any, EventView, ModuleView};
use crate::rules::{always_wanted, classify, Settings};

const HORIZON_DAYS: i64 = 28;
const MAX_PICKS: usize = 15;
const CLOSING_SOON_DAYS: i64 = 2;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Pick {
    pub ev: EventView,
    pub score: i64,
    pub reasons: Vec<String>,
    pub recommended: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkipCount {
    pub reason: String,
    pub count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModuleAdvice {
    pub module: ModuleView,
    pub days: i64,
    pub matches: usize,
    pub urgent: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Advice {
    pub picks: Vec<Pick>,
    pub skipped: Vec<SkipCount>,
    pub modules: Vec<ModuleAdvice>,
}

/// Dates come from `planning::slim` and are well formed; an unreadable one makes the activity
/// count as "doesn't match" instead of panicking (a panic would poison the app's client lock).
fn at(s: &str) -> Option<DateTime<chrono::FixedOffset>> {
    parse_any(s).ok()
}

fn day_key(s: &str) -> Option<NaiveDate> {
    at(s).map(|d| d.date_naive())
}

pub fn optional_on_day(day: NaiveDate, events: &[EventView], s: &Settings) -> usize {
    events
        .iter()
        .filter(|e| e.registered && day_key(&e.start) == Some(day))
        .filter(|e| at(&e.start).is_some_and(|t| !classify(&e.title, t, s).recommended))
        .count()
}

pub fn overlapping<'a>(ev: &EventView, others: &'a [EventView]) -> Vec<&'a EventView> {
    let (Some(start), Some(end)) = (at(&ev.start), at(&ev.end)) else {
        return vec![];
    };
    others
        .iter()
        .filter(|o| o.id != ev.id && matches!((at(&o.start), at(&o.end)), (Some(s), Some(e)) if s < end && e > start))
        .collect()
}

pub fn advise(events: &[EventView], modules: &[ModuleView], s: &Settings, now: DateTime<Utc>) -> (Vec<Pick>, Vec<SkipCount>) {
    let open_modules: HashSet<i64> = modules
        .iter()
        .filter(|m| m.registered)
        .map(|m| m.unit_instance_id)
        .collect();
    let mine: Vec<EventView> = events.iter().filter(|e| e.registered).cloned().collect();
    let mut skipped: BTreeMap<String, usize> = BTreeMap::new();
    let mut skip = |reason: &str| *skipped.entry(reason.to_string()).or_insert(0) += 1;
    let mut picks = vec![];

    for ev in events {
        if ev.registered {
            continue;
        }
        if ev.is_exam {
            skip("Examens (à faire à la main)");
            continue;
        }
        let (Some(start), Some(closes)) = (at(&ev.start), at(&ev.registration_closes_at)) else {
            skip("Date illisible");
            continue;
        };
        let info = classify(&ev.title, start, s);
        if info.hidden {
            skip(&info.reason);
            continue;
        }
        if !ev.registration_open {
            skip("Inscriptions fermées");
            continue;
        }
        if ev.seats.full {
            skip("Complet");
            continue;
        }
        if !open_modules.contains(&ev.module.unit_instance_id) {
            skip("Module non inscrit");
            continue;
        }
        if s.avoid_overlaps && !always_wanted(&ev.title, s) && !overlapping(ev, &mine).is_empty() {
            skip("Chevauche une inscription");
            continue;
        }
        if !info.recommended && optional_on_day(start.date_naive(), events, s) >= s.max_optional_per_day {
            skip("Limite d'optionnelles du jour");
            continue;
        }

        let mut score = 0;
        let mut reasons = vec![];
        if info.recommended {
            score += 100;
            reasons.push("Recommandé par tes règles".to_string());
        }
        if !info.people.is_empty() {
            reasons.push(format!("Avec {}", info.people.join(", ")));
        }
        if let Some(max) = ev.seats.max {
            reasons.push(format!("{} place(s) libre(s)", max - ev.seats.registered));
        }
        let closes_in = (closes.with_timezone(&Utc) - now).num_days();
        if closes_in <= CLOSING_SOON_DAYS {
            score += 10;
            reasons.push(format!("Inscriptions fermées dans {} j", closes_in.max(0)));
        }
        picks.push(Pick {
            ev: ev.clone(),
            score,
            reasons,
            recommended: info.recommended,
        });
    }

    picks.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.ev.start.cmp(&b.ev.start)));
    picks.truncate(MAX_PICKS);
    let mut skipped: Vec<SkipCount> = skipped
        .into_iter()
        .map(|(reason, count)| SkipCount { reason, count })
        .collect();
    skipped.sort_by_key(|s| std::cmp::Reverse(s.count));
    (picks, skipped)
}

pub fn module_advice(events: &[EventView], modules: &[ModuleView], s: &Settings, now: DateTime<Utc>) -> Vec<ModuleAdvice> {
    let mut out: Vec<ModuleAdvice> = modules
        .iter()
        .filter(|m| !m.registered && m.registration_open)
        .filter_map(|m| {
            let days = (at(&m.registration_closes_at)?.with_timezone(&Utc) - now).num_days();
            let matches = events
                .iter()
                .filter(|e| {
                    e.module.unit_instance_id == m.unit_instance_id
                        && !e.registered
                        && at(&e.start).is_some_and(|t| !classify(&e.title, t, s).hidden)
                })
                .count();
            Some(ModuleAdvice {
                module: m.clone(),
                days,
                matches,
                urgent: days <= s.alert_days,
            })
        })
        .collect();
    out.sort_by_key(|m| (!m.urgent, m.days));
    out
}

/// Fetch the next weeks and compute the advice.
pub fn gather(c: &Client, start: NaiveDate, s: &Settings) -> Result<Advice, String> {
    let end = start + Duration::days(HORIZON_DAYS);
    let now = Utc::now();
    let events = planning::list_events(c, start, end)?;
    let modules = planning::modules(c)?;
    let (picks, skipped) = advise(&events, &modules, s, now);
    let modules = module_advice(&events, &modules, s, now);
    Ok(Advice { picks, skipped, modules })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::planning::{ModuleRef, Seats};

    fn ev(id: i64, start: &str, end: &str, registered: bool) -> EventView {
        EventView {
            id,
            title: "Workshop".into(),
            module: ModuleRef { unit_instance_id: 1, code: "B-INN".into(), name: "Innovation".into() },
            start: start.into(),
            end: end.into(),
            registered,
            registration_closes_at: start.into(),
            registration_open: true,
            seats: Seats { registered: 0, max: Some(20), full: false },
            uses_slots: false,
            slots_count: 0,
            is_exam: false,
        }
    }

    fn module() -> ModuleView {
        ModuleView {
            unit_instance_id: 1,
            unit_code: "B-INN".into(),
            name: "Innovation".into(),
            registered: true,
            registration_closes_at: "pas une date".into(),
            registration_open: true,
        }
    }

    #[test]
    fn unreadable_dates_are_skipped_without_panicking() {
        let now = Utc::now();
        let events = vec![
            ev(1, "pas une date", "2026-11-10T12:00+01:00", false),
            ev(2, "2026-11-10T10:00+01:00", "2026-11-10T12:00+01:00", false),
            ev(3, "2026-11-10T11:00+01:00", "n'importe quoi", true),
        ];
        let (picks, skipped) = advise(&events, &[module()], &Settings::default(), now);
        assert!(skipped.iter().any(|s| s.reason == "Date illisible" && s.count == 1));
        // Event 3 has no readable end: it cannot be proved to overlap event 2, which stays proposed.
        assert_eq!(picks.iter().map(|p| p.ev.id).collect::<Vec<_>>(), vec![2]);
        // A module whose closing date is unreadable is left out of the module advice.
        assert!(module_advice(&events, &[ModuleView { registered: false, ..module() }], &Settings::default(), now).is_empty());
    }

    #[test]
    fn always_keywords_are_proposed_despite_an_overlap() {
        let s = Settings { always: vec!["kick-off".into(), "bootstrap".into()], ..Default::default() };
        let titled = |e: EventView, title: &str| EventView { title: title.into(), ..e };
        let events = vec![
            titled(ev(1, "2026-11-10T10:00:00+01:00", "2026-11-10T12:00:00+01:00", true), "Bootstrap"),
            titled(ev(2, "2026-11-10T11:00:00+01:00", "2026-11-10T12:00:00+01:00", false), "Kick-off Project"),
            ev(3, "2026-11-10T11:00:00+01:00", "2026-11-10T13:00:00+01:00", false),
        ];
        let (picks, skipped) = advise(&events, &[module()], &s, Utc::now());
        assert_eq!(picks.iter().map(|p| p.ev.id).collect::<Vec<_>>(), vec![2]);
        assert!(skipped.iter().any(|k| k.reason == "Chevauche une inscription" && k.count == 1));
    }
}
