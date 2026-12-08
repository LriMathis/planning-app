//! Rules: what to propose, what to hide. Mirrors `planning/settings.py` and `logic.classify`.

use chrono::{DateTime, Datelike, FixedOffset, Timelike};
use serde::{Deserialize, Serialize};
use unicode_normalization::char::is_combining_mark;
use unicode_normalization::UnicodeNormalization;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub always: Vec<String>,
    pub people: Vec<String>,
    pub never: Vec<String>,
    pub no_weekends: bool,
    pub earliest_hour: u32,
    pub latest_hour: u32,
    pub max_optional_per_day: usize,
    pub avoid_overlaps: bool,
    pub alert_days: i64,
    /// Followed people whose schedule can be shown in Semaine. Desktop app only: never written
    /// to rules.md, so the /planning agent does not get it.
    #[serde(default)]
    pub schedules: Vec<String>,
    /// Promotions whose planning can be shown in Semaine, as "cursusCode:promotion".
    #[serde(default)]
    pub promotions: Vec<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            always: vec!["kick-off".into(), "bootcamp".into()],
            people: vec![],
            never: vec!["soutien".into()],
            no_weekends: true,
            earliest_hour: 9,
            latest_hour: 24,
            max_optional_per_day: 2,
            avoid_overlaps: true,
            alert_days: 7,
            schedules: vec![],
            promotions: vec![],
        }
    }
}

/// Lowercase, no accents, single spaces: 'Potapova' matches 'POTAPOVA' and 'Anastásija'.
pub fn fold(text: &str) -> String {
    let plain: String = text.nfkd().filter(|c| !is_combining_mark(*c)).collect();
    plain.to_lowercase().split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Same person whatever the order of the words, the case or the accents.
pub fn same_name(a: &str, b: &str) -> bool {
    let words = |s: &str| {
        let mut w: Vec<String> = fold(s).split(' ').map(str::to_owned).collect();
        w.sort();
        w
    };
    !fold(a).is_empty() && words(a) == words(b)
}

/// The schedule of `name` may be rebuilt only for someone both followed and ticked in the rules.
pub fn schedule_allowed(s: &Settings, name: &str) -> bool {
    s.people.iter().any(|p| same_name(p, name)) && s.schedules.iter().any(|p| same_name(p, name))
}

/// "cursusCode:promotion", e.g. "PGE:2029": what the `promotions` filter of `/events` takes.
pub fn valid_promotion(p: &str) -> bool {
    match p.split_once(':') {
        Some((cursus, year)) => {
            !cursus.is_empty()
                && cursus.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
                && year.len() == 4
                && year.chars().all(|c| c.is_ascii_digit())
        }
        None => false,
    }
}

/// A promotion's planning may be read only when it is listed in the rules.
pub fn promotion_allowed(s: &Settings, p: &str) -> bool {
    valid_promotion(p) && s.promotions.iter().any(|x| x == p)
}

fn found(title: &str, words: &[String]) -> Vec<String> {
    let title = fold(title);
    words
        .iter()
        .filter(|w| !w.trim().is_empty() && title.contains(&fold(w)))
        .cloned()
        .collect()
}

/// The title holds one of the "always" keywords (kick-off, bootstrap…): such activities are
/// proposed even when they overlap a registration, since they often overlap each other.
pub fn always_wanted(title: &str, s: &Settings) -> bool {
    !found(title, &s.always).is_empty()
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Classification {
    pub hidden: bool,
    pub reason: String,
    pub recommended: bool,
    pub people: Vec<String>,
}

pub fn classify(title: &str, start: DateTime<FixedOffset>, s: &Settings) -> Classification {
    let hidden = |reason: &str| Classification {
        hidden: true,
        reason: reason.into(),
        recommended: false,
        people: vec![],
    };
    if !found(title, &s.never).is_empty() {
        return hidden("Mot-clé exclu");
    }
    if s.no_weekends && start.weekday().num_days_from_monday() >= 5 {
        return hidden("Week-end");
    }
    let hour = start.hour();
    if hour < s.earliest_hour || hour >= s.latest_hour {
        return hidden("Hors plage horaire");
    }
    let people = found(title, &s.people);
    let recommended = always_wanted(title, s) || !people.is_empty();
    Classification {
        hidden: false,
        reason: String::new(),
        recommended,
        people,
    }
}

/// The rules file the /planning agent reads, generated from the settings.
pub const GENERATED_MARK: &str = "<!-- Généré par l'app Planning : modifie les règles depuis l'app. -->";

fn keywords(words: &[String]) -> String {
    if words.is_empty() {
        "aucun".into()
    } else {
        words.join(", ")
    }
}

pub fn render_rules_md(s: &Settings) -> String {
    let mut lines: Vec<String> = vec![
        "# Mes règles d'inscription".into(),
        "".into(),
        GENERATED_MARK.into(),
        "".into(),
        "Écris en langage clair ce que l'agent doit faire. Il lit ce fichier à chaque /planning.".into(),
        "".into(),
        "## Toujours proposer".into(),
        format!("- Les activités dont le titre contient : {}.", keywords(&s.always)),
    ];
    if !s.people.is_empty() {
        lines.push(format!(
            "- Les activités où apparaît le nom d'une de ces personnes : {}.",
            keywords(&s.people)
        ));
    }
    lines.push("".into());
    lines.push("## Ne jamais proposer".into());
    lines.push(format!("- Les activités dont le titre contient : {}.", keywords(&s.never)));
    if s.no_weekends {
        lines.push("- Tout ce qui a lieu le week-end.".into());
    }
    let mut hours = vec![];
    if s.earliest_hour > 0 {
        hours.push(format!("avant {:02}h00", s.earliest_hour));
    }
    if s.latest_hour < 24 {
        hours.push(format!("après {:02}h00", s.latest_hour));
    }
    if !hours.is_empty() {
        lines.push(format!("- Tout ce qui commence {}.", hours.join(" ou ")));
    }
    lines.push("".into());
    lines.push("## Préférences".into());
    lines.push(format!(
        "- Au maximum {} activités optionnelles par jour.",
        s.max_optional_per_day
    ));
    if s.avoid_overlaps {
        lines.push(
            "- Ne jamais chevaucher une de mes activités déjà inscrites, sauf pour les activités « Toujours proposer » par mot-clé."
                .into(),
        );
    }
    lines.push("".into());
    lines.push("## Modules".into());
    lines.push(format!(
        "- Me prévenir quand un module n'est pas inscrit et que sa fenêtre se ferme dans moins de {} jours.",
        s.alert_days
    ));
    lines.push("- Modules auxquels l'agent peut m'inscrire : aucun.".into());
    lines.push("".into());
    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(iso: &str) -> DateTime<FixedOffset> {
        DateTime::parse_from_rfc3339(iso).unwrap()
    }

    #[test]
    fn fold_ignores_case_and_accents() {
        assert_eq!(fold("Anastásija  POTAPOVA"), "anastasija potapova");
    }

    #[test]
    fn people_are_found_and_recommended() {
        let s = Settings { people: vec!["Sovann DUFRESNE".into(), "Efe Can Basaran".into()], ..Default::default() };
        let c = classify("Atelier avec sovann dufresne", at("2026-11-03T10:00:00+01:00"), &s);
        assert!(c.recommended);
        assert_eq!(c.people, vec!["Sovann DUFRESNE".to_string()]);
    }

    #[test]
    fn never_keyword_hides() {
        let s = Settings::default();
        let c = classify("English - Soutien", at("2026-11-03T10:00:00+01:00"), &s);
        assert!(c.hidden);
        assert_eq!(c.reason, "Mot-clé exclu");
    }

    #[test]
    fn weekend_and_early_are_hidden() {
        let s = Settings::default();
        assert_eq!(classify("X", at("2026-11-01T10:00:00+01:00"), &s).reason, "Week-end");
        assert_eq!(classify("X", at("2026-11-03T08:30:00+01:00"), &s).reason, "Hors plage horaire");
    }

    #[test]
    fn rules_md_matches_python_layout() {
        let md = render_rules_md(&Settings::default());
        assert!(md.starts_with("# Mes règles d'inscription"));
        assert!(md.contains("## Toujours proposer\n- Les activités dont le titre contient : kick-off, bootcamp."));
        assert!(md.contains("- Tout ce qui commence avant 09h00."));
    }

    #[test]
    fn names_match_whatever_the_order_case_or_accents() {
        assert!(same_name("Sovann DUFRESNE", "dufresne sovann"));
        assert!(same_name("Anastásija Potapova", "POTAPOVA Anastasija"));
        assert!(!same_name("Sovann Dufresne", "Sovann Martin"));
        assert!(!same_name("", ""));
    }

    #[test]
    fn a_schedule_needs_a_followed_and_ticked_person() {
        let s = Settings {
            people: vec!["Efe Can Basaran".into(), "Sovann DUFRESNE".into()],
            schedules: vec!["Efe Can Basaran".into(), "Someone Unfollowed".into()],
            ..Default::default()
        };
        assert!(schedule_allowed(&s, "basaran efe can"));
        assert!(!schedule_allowed(&s, "Sovann Dufresne"), "followed but not ticked");
        assert!(!schedule_allowed(&s, "Someone Unfollowed"), "ticked but no longer followed");
    }

    #[test]
    fn rules_md_never_mentions_the_shown_schedules() {
        let mut s = Settings { people: vec!["Efe Can Basaran".into()], ..Default::default() };
        let before = render_rules_md(&s);
        s.schedules = vec!["Efe Can Basaran".into()];
        assert_eq!(render_rules_md(&s), before);
    }

    #[test]
    fn older_settings_files_without_schedules_still_load() {
        let s: Settings = serde_json::from_value(serde_json::json!({
            "always": [], "people": [], "never": [], "noWeekends": true, "earliestHour": 9,
            "latestHour": 24, "maxOptionalPerDay": 2, "avoidOverlaps": true, "alertDays": 7
        }))
        .unwrap();
        assert!(s.schedules.is_empty());
    }

    #[test]
    fn promotions_are_cursus_and_year() {
        assert!(valid_promotion("PGE:2029"));
        assert!(valid_promotion("msc-pro:2027"));
        assert!(!valid_promotion("PGE"));
        assert!(!valid_promotion("PGE:29"));
        assert!(!valid_promotion("PGE:2029&student=x"));
        assert!(!valid_promotion(":2029"));
        let s = Settings { promotions: vec!["PGE:2029".into()], ..Default::default() };
        assert!(promotion_allowed(&s, "PGE:2029"));
        assert!(!promotion_allowed(&s, "PGE:2030"), "not listed in the rules");
    }
}
