//! Microsoft Teams: the latest posts of one followed channel, through Microsoft Graph.
//!
//! Sign-in is the OAuth device code flow (a code to type at microsoft.com/devicelogin), with the
//! app's own registration in the school's tenant (client and tenant ids in the settings).
//! Everything lives in `~/.config/epiplan/teams.json` (0600): ids, tokens, followed channel.
//! Read only: the scopes asked for cannot post anything.

use std::fs;
use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::client::config_dir;
use crate::files::write_atomic;

const GRAPH: &str = "https://graph.microsoft.com/v1.0";
/// Only scopes a student can accept alone, so sign-in works before the admin's consent.
/// `ChannelMessage.Read.All` (admin consent) is not asked: once an admin grants it to the app,
/// Microsoft adds it to the tokens by itself, at the next renewal.
/// `Tasks.ReadWrite` only touches the user's own Microsoft To Do (never admin-gated): the relay
/// used while `ChannelMessage.Read.All` (admin-gated) has no consent. See `todo_posts`.
const SCOPES: &str = "offline_access User.Read Team.ReadBasic.All Channel.ReadBasic.All Tasks.ReadWrite";
/// Graph's answer while the admin has not granted `ChannelMessage.Read.All`.
pub const NEEDS_ADMIN: &str = "Les messages attendent l'accord d'un admin Epitech (permission ChannelMessage.Read.All). Tout le reste est prêt.";
/// The To Do list Epiplan writes to and reads from, created on first use. A list, not a shared
/// store: it only ever holds what Power Automate put there for this one Microsoft account.
const TODO_LIST: &str = "Teams (relais Epiplan)";
/// How many of the newest tasks are kept; older ones are deleted once there are more.
const TODO_MAX: usize = 60;
/// The shared relay that hands each student their own key (`relay/worker.js`).
const RELAY_BASE: &str = "https://epiplan-teams-relay.cloudflare-fh99u.workers.dev";

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Named {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Tokens {
    access: String,
    refresh: String,
    /// Unix seconds.
    expires_at: u64,
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamsConfig {
    pub client_id: String,
    pub tenant_id: String,
    pub account: Option<String>,
    pub team: Option<Named>,
    pub channel: Option<Named>,
    /// Full URL (with its own auth query string) of a relay that re-publishes the channel's
    /// messages, for when `ChannelMessage.Read.All` has no admin consent yet. The relay is run
    /// by the student, not Microsoft or Epitech: never set without the user pasting it in Settings.
    pub relay_url: Option<String>,
    /// Use the user's own Microsoft To Do list instead (see `todo_posts`): no server at all, just
    /// this Microsoft account talking to Graph with its own token.
    pub use_todo: bool,
    tokens: Option<Tokens>,
}

/// What the settings show (never the tokens).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub client_id: String,
    pub tenant_id: String,
    pub signed_in: bool,
    pub account: Option<String>,
    pub team: Option<Named>,
    pub channel: Option<Named>,
    pub relay_configured: bool,
    pub use_todo: bool,
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Post {
    pub id: String,
    pub author: String,
    /// Which followed channel this came from, when more than one is configured (relay only).
    pub channel: Option<String>,
    pub subject: Option<String>,
    /// Plain text (Teams sends HTML).
    pub text: String,
    pub created: String,
    pub url: Option<String>,
    pub replies: Option<u32>,
    /// An announcement post's banner, when it has one (relay only): the title and Teams' own
    /// named colour theme (e.g. "mulberryRed"), mapped to a real colour by the app. Never a
    /// photo: a custom uploaded image would need the same admin-gated Graph permission as the
    /// messages themselves.
    pub banner_title: Option<String>,
    pub banner_color: Option<String>,
    /// A real uploaded banner photo's URL (a Microsoft Graph `hostedContents` link): present only
    /// when the relay was able to capture it, never fetchable without `ChannelMessage.Read.All`
    /// (the app shows a placeholder, not the photo, until an admin grants that).
    pub banner_image_url: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCode {
    pub user_code: String,
    pub verification_uri: String,
    pub device_code: String,
    pub interval: u64,
    pub expires_in: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase", tag = "state")]
pub enum LoginPoll {
    Pending,
    Done { account: Option<String> },
    Failed { error: String },
}

fn path() -> PathBuf {
    config_dir().join("teams.json")
}

pub fn load() -> TeamsConfig {
    fs::read_to_string(path()).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn save(c: &TeamsConfig) -> Result<(), String> {
    fs::create_dir_all(config_dir()).map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(c).map_err(|e| e.to_string())?;
    write_atomic(&path(), json.as_bytes(), true)
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn http() -> Result<Client, String> {
    Client::builder().timeout(Duration::from_secs(20)).build().map_err(|e| e.to_string())
}

fn login_url(c: &TeamsConfig, what: &str) -> String {
    format!("https://login.microsoftonline.com/{}/oauth2/v2.0/{what}", c.tenant_id.trim())
}

pub fn status() -> Status {
    let c = load();
    Status {
        signed_in: c.tokens.is_some(),
        client_id: c.client_id,
        tenant_id: c.tenant_id,
        account: c.account,
        team: c.team,
        channel: c.channel,
        relay_configured: c.relay_url.is_some(),
        use_todo: c.use_todo,
    }
}

/// `None` removes the relay. The URL is trusted as-is (it is the user's own, pasted by hand):
/// Epiplan only ever sends a GET to it, never credentials beyond what is already in the URL.
pub fn set_relay(relay_url: Option<String>) -> Result<(), String> {
    let mut c = load();
    c.relay_url = relay_url.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    save(&c)
}

/// Asks the shared relay (`relay/` in this repo) for a key of our own and saves the URL it gives.
/// The relay learns who we are from my.epitech.eu's `/auth/verify` with this token, never from
/// anything we claim. Asking again replaces the previous key.
pub fn request_relay(epitech_token: Option<&str>) -> Result<(), String> {
    #[derive(Deserialize)]
    struct Registered {
        url: String,
    }
    let Some(token) = epitech_token else {
        return Err("non connecté à my.epitech.eu".into());
    };
    let r = http()?.post(format!("{RELAY_BASE}/register")).bearer_auth(token).send().map_err(|e| format!("relais : {e}"))?;
    let status = r.status().as_u16();
    match status {
        200 => {}
        401 => return Err("le relais n'a pas reconnu ta session my.epitech.eu".into()),
        403 => return Err(r.text().unwrap_or_else(|_| "relais réservé à une autre promo".into())),
        _ => return Err(format!("relais {status}")),
    }
    let reg: Registered = r.json().map_err(|e| format!("relais : {e}"))?;
    set_relay(Some(reg.url))
}

pub fn set_todo(enabled: bool) -> Result<(), String> {
    let mut c = load();
    c.use_todo = enabled;
    save(&c)
}

/// New ids sign out: tokens belong to one app registration.
pub fn set_app(client_id: &str, tenant_id: &str) -> Result<(), String> {
    let mut c = load();
    if c.client_id != client_id.trim() || c.tenant_id != tenant_id.trim() {
        c.tokens = None;
        c.account = None;
    }
    c.client_id = client_id.trim().into();
    c.tenant_id = tenant_id.trim().into();
    save(&c)
}

pub fn select(team: Option<Named>, channel: Option<Named>) -> Result<(), String> {
    let mut c = load();
    c.team = team;
    c.channel = channel;
    save(&c)
}

pub fn logout() -> Result<(), String> {
    let mut c = load();
    c.tokens = None;
    c.account = None;
    save(&c)
}

/// Microsoft's answer to a failed OAuth call, as one readable line.
fn oauth_error(v: &Value) -> String {
    v.get("error_description")
        .or_else(|| v.get("error"))
        .and_then(Value::as_str)
        .map(|s| s.lines().next().unwrap_or(s).to_string())
        .unwrap_or_else(|| "réponse inattendue de Microsoft".into())
}

pub fn start_login() -> Result<DeviceCode, String> {
    let c = load();
    if c.client_id.is_empty() || c.tenant_id.is_empty() {
        return Err("Renseigne d'abord l'ID d'application et l'ID d'annuaire.".into());
    }
    let v: Value = http()?
        .post(login_url(&c, "devicecode"))
        .form(&[("client_id", c.client_id.as_str()), ("scope", SCOPES)])
        .send()
        .map_err(|e| e.to_string())?
        .json()
        .map_err(|e| e.to_string())?;
    let s = |k: &str| v.get(k).and_then(Value::as_str).map(String::from);
    let n = |k: &str, d: u64| v.get(k).and_then(Value::as_u64).unwrap_or(d);
    match (s("user_code"), s("device_code"), s("verification_uri")) {
        (Some(user_code), Some(device_code), Some(verification_uri)) => Ok(DeviceCode {
            user_code,
            device_code,
            verification_uri,
            interval: n("interval", 5),
            expires_in: n("expires_in", 900),
        }),
        _ => Err(oauth_error(&v)),
    }
}

fn store_tokens(c: &mut TeamsConfig, v: &Value) -> Result<(), String> {
    let access = v.get("access_token").and_then(Value::as_str).ok_or_else(|| oauth_error(v))?;
    let refresh = v
        .get("refresh_token")
        .and_then(Value::as_str)
        .map(String::from)
        .or_else(|| c.tokens.as_ref().map(|t| t.refresh.clone()))
        .unwrap_or_default();
    let expires_in = v.get("expires_in").and_then(Value::as_u64).unwrap_or(3600);
    c.tokens = Some(Tokens { access: access.into(), refresh, expires_at: now() + expires_in });
    Ok(())
}

/// One poll of the device code sign-in (call it every `interval` seconds).
pub fn poll_login(device_code: &str) -> LoginPoll {
    let mut c = load();
    let answer = http().and_then(|h| {
        h.post(login_url(&c, "token"))
            .form(&[
                ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
                ("client_id", c.client_id.as_str()),
                ("device_code", device_code),
            ])
            .send()
            .map_err(|e| e.to_string())?
            .json::<Value>()
            .map_err(|e| e.to_string())
    });
    let v = match answer {
        Ok(v) => v,
        Err(e) => return LoginPoll::Failed { error: e },
    };
    match v.get("error").and_then(Value::as_str) {
        Some("authorization_pending") | Some("slow_down") => return LoginPoll::Pending,
        Some(_) => return LoginPoll::Failed { error: oauth_error(&v) },
        None => {}
    }
    if let Err(error) = store_tokens(&mut c, &v) {
        return LoginPoll::Failed { error };
    }
    c.account = graph_get(&c, "/me?$select=displayName,userPrincipalName")
        .ok()
        .and_then(|me| me.get("userPrincipalName").and_then(Value::as_str).map(String::from));
    match save(&c) {
        Ok(()) => LoginPoll::Done { account: c.account },
        Err(error) => LoginPoll::Failed { error },
    }
}

/// A valid access token, renewed with the refresh token a minute before it expires.
fn ensure_token(c: &mut TeamsConfig) -> Result<(), String> {
    let t = c.tokens.clone().ok_or("Pas connecté à Teams.")?;
    if t.expires_at > now() + 60 {
        return Ok(());
    }
    let v: Value = http()?
        .post(login_url(c, "token"))
        .form(&[
            ("grant_type", "refresh_token"),
            ("client_id", c.client_id.as_str()),
            ("refresh_token", t.refresh.as_str()),
            ("scope", SCOPES),
        ])
        .send()
        .map_err(|e| e.to_string())?
        .json()
        .map_err(|e| e.to_string())?;
    if v.get("access_token").is_none() {
        // Refresh token revoked or expired (90 days unused): sign in again.
        c.tokens = None;
        save(c)?;
        return Err(format!("Session Teams expirée, reconnecte-toi ({}).", oauth_error(&v)));
    }
    store_tokens(c, &v)?;
    save(c)
}

/// `body: None` is a GET, `Some(v)` a POST; `Method::DELETE` needs neither reading nor a body.
fn graph_call(c: &TeamsConfig, method: reqwest::Method, path: &str, body: Option<&Value>) -> Result<Value, String> {
    let token = c.tokens.as_ref().map(|t| t.access.as_str()).unwrap_or_default();
    let mut req = http()?.request(method, format!("{GRAPH}{path}")).bearer_auth(token);
    if let Some(b) = body {
        req = req.json(b);
    }
    let r = req.send().map_err(|e| e.to_string())?;
    let status = r.status();
    if status.as_u16() == 204 {
        return Ok(Value::Null); // DELETE and some POSTs answer with an empty body.
    }
    let v: Value = r.json().unwrap_or(Value::Null);
    if !status.is_success() {
        let msg = v.pointer("/error/message").and_then(Value::as_str).unwrap_or("erreur");
        return Err(format!("Microsoft Graph {}: {msg}", status.as_u16()));
    }
    Ok(v)
}

fn graph_get(c: &TeamsConfig, path: &str) -> Result<Value, String> {
    graph_call(c, reqwest::Method::GET, path, None)
}

fn get(path: &str) -> Result<Value, String> {
    let mut c = load();
    ensure_token(&mut c)?;
    graph_get(&c, path)
}

fn post(path: &str, body: &Value) -> Result<Value, String> {
    let mut c = load();
    ensure_token(&mut c)?;
    graph_call(&c, reqwest::Method::POST, path, Some(body))
}

fn delete(path: &str) -> Result<(), String> {
    let mut c = load();
    ensure_token(&mut c)?;
    graph_call(&c, reqwest::Method::DELETE, path, None).map(|_| ())
}

fn named_list(v: &Value) -> Vec<Named> {
    let mut out: Vec<Named> = v
        .get("value")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|x| {
            Some(Named {
                id: x.get("id")?.as_str()?.into(),
                name: x.get("displayName")?.as_str()?.into(),
            })
        })
        .collect();
    out.sort_by_key(|n| n.name.to_lowercase());
    out
}

pub fn teams() -> Result<Vec<Named>, String> {
    get("/me/joinedTeams?$select=id,displayName").map(|v| named_list(&v))
}

pub fn channels(team_id: &str) -> Result<Vec<Named>, String> {
    get(&format!("/teams/{team_id}/channels?$select=id,displayName")).map(|v| named_list(&v))
}

/// The "General" channel of a team (Graph calls it the primary channel).
pub fn primary_channel(team_id: &str) -> Result<Named, String> {
    let v = get(&format!("/teams/{team_id}/primaryChannel?$select=id,displayName"))?;
    let s = |k: &str| v.get(k).and_then(Value::as_str).map(String::from);
    match (s("id"), s("displayName")) {
        (Some(id), Some(name)) => Ok(Named { id, name }),
        _ => Err("Canal Général introuvable.".into()),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase", tag = "state")]
pub enum AutoPick {
    /// One team: it and its General channel are now followed.
    Picked { team: Named, channel: Named },
    /// Several teams: the user picks one (its General channel then comes by itself).
    Choose { teams: Vec<Named> },
}

/// Follows the General channel of the user's team, when there is only one.
pub fn auto_pick() -> Result<AutoPick, String> {
    let mut all = teams()?;
    match all.len() {
        0 => Err("Ton compte n'est membre d'aucune équipe Teams.".into()),
        1 => {
            let team = all.remove(0);
            let channel = primary_channel(&team.id)?;
            select(Some(team.clone()), Some(channel.clone()))?;
            Ok(AutoPick::Picked { team, channel })
        }
        _ => Ok(AutoPick::Choose { teams: all }),
    }
}

/// The latest posts of the followed channel, newest first (deleted and system messages left out).
pub fn posts(epitech_token: Option<&str>) -> Result<Vec<Post>, String> {
    let c = load();
    // Team/channel (and so Graph itself) need a Microsoft sign-in; the relay and To Do do not, so
    // a student without admin consent and without ever signing into Microsoft can still read
    // through either of them. Graph is only attempted when it can be (team/channel picked), and
    // wins when it works, in case the admin has since granted consent.
    let graph = match (&c.team, &c.channel) {
        (Some(team), Some(channel)) => Some(
            get(&format!("/teams/{}/channels/{}/messages?$top=30&$expand=replies($select=id)", team.id, channel.id))
                .map_err(|e| if e.starts_with("Microsoft Graph 403") { NEEDS_ADMIN.to_string() } else { e }),
        ),
        _ => None,
    };
    let v = match graph {
        Some(Ok(v)) => v,
        Some(Err(e)) if c.use_todo => return todo_posts().map_err(|re| format!("{e} ({re})")),
        Some(Err(e)) if c.relay_url.is_some() => {
            return relay_posts(c.relay_url.as_deref().unwrap(), epitech_token).map_err(|re| format!("{e} ({re})"))
        }
        Some(Err(e)) => return Err(e),
        None if c.use_todo => return todo_posts(),
        None if c.relay_url.is_some() => return relay_posts(c.relay_url.as_deref().unwrap(), epitech_token),
        None => return Ok(Vec::new()),
    };
    let mut out: Vec<Post> = v
        .get("value")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(parse_post)
        .collect();
    out.sort_by(|a, b| b.created.cmp(&a.created));
    Ok(out)
}

/// Fetches the General channel's posts from the student's own relay (e.g. a Power Automate flow
/// through a Cloudflare Worker) instead of Graph. The relay already returns our `Post` shape
/// minus `subject` and `replies`, newest first is not guaranteed so we sort again.
fn relay_posts(url: &str, epitech_token: Option<&str>) -> Result<Vec<Post>, String> {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct RelayPost {
        id: String,
        author: String,
        channel: Option<String>,
        text: String,
        created: String,
        url: Option<String>,
        #[serde(default)]
        banner_title: Option<String>,
        #[serde(default)]
        banner_color: Option<String>,
        #[serde(default)]
        image_url: Option<String>,
    }
    let Some(token) = epitech_token else {
        return Err("non connecté à my.epitech.eu".into());
    };
    let r = http()?.get(url).bearer_auth(token).send().map_err(|e| format!("relais : {e}"))?;
    let status = r.status();
    if !status.is_success() {
        return Err(format!("relais {}", status.as_u16()));
    }
    let items: Vec<RelayPost> = r.json().map_err(|e| format!("relais : {e}"))?;
    let mut out: Vec<Post> = items
        .into_iter()
        .map(|m| Post { id: m.id, author: m.author, channel: m.channel, subject: None, text: html_to_markdown(&m.text), created: m.created, url: m.url, replies: None, banner_title: m.banner_title, banner_color: m.banner_color, banner_image_url: m.image_url })
        .collect();
    out.sort_by(|a, b| b.created.cmp(&a.created));
    Ok(out)
}

/// The id of our To Do list, creating it on first use. One list, never shared: whatever Power
/// Automate puts there belongs only to this Microsoft account.
fn ensure_todo_list() -> Result<String, String> {
    let lists = get("/me/todo/lists?$select=id,displayName")?;
    let found = lists
        .get("value")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .find(|l| l.get("displayName").and_then(Value::as_str) == Some(TODO_LIST))
        .and_then(|l| l.get("id").and_then(Value::as_str).map(String::from));
    if let Some(id) = found {
        return Ok(id);
    }
    let created = post("/me/todo/lists", &json!({ "displayName": TODO_LIST }))?;
    created.get("id").and_then(Value::as_str).map(String::from).ok_or_else(|| "liste To Do introuvable".into())
}

/// Reads the followed channel's posts from the user's own "Teams (relais Epiplan)" To Do list:
/// one task per message, written there by the user's own Power Automate flow, each task's body
/// holding the same JSON a relay would answer with. No server anywhere in this path.
///
/// Also prunes the list down to `TODO_MAX` tasks (oldest first), so it never grows without end;
/// a task marked done by hand in To Do is treated as dismissed and left out of what is shown.
fn todo_posts() -> Result<Vec<Post>, String> {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct RelayPost {
        id: String,
        author: String,
        channel: Option<String>,
        text: String,
        created: String,
        url: Option<String>,
        #[serde(default)]
        banner_title: Option<String>,
        #[serde(default)]
        banner_color: Option<String>,
        #[serde(default)]
        image_url: Option<String>,
    }
    let list_id = ensure_todo_list()?;
    let v = get(&format!("/me/todo/lists/{list_id}/tasks?$top=200&$select=id,body,createdDateTime,status"))?;
    let tasks: Vec<&Value> = v.get("value").and_then(Value::as_array).into_iter().flatten().collect();

    // Oldest first, by Graph's own timestamp (reliable even for a task whose JSON body is junk).
    let mut by_age = tasks.clone();
    by_age.sort_by_key(|t| t.get("createdDateTime").and_then(Value::as_str).unwrap_or_default().to_string());
    if by_age.len() > TODO_MAX {
        for t in &by_age[..by_age.len() - TODO_MAX] {
            if let Some(id) = t.get("id").and_then(Value::as_str) {
                let _ = delete(&format!("/me/todo/lists/{list_id}/tasks/{id}")); // best-effort pruning
            }
        }
    }

    let mut out: Vec<Post> = tasks
        .into_iter()
        .filter(|t| t.get("status").and_then(Value::as_str) != Some("completed"))
        .filter_map(|t| t.pointer("/body/content").and_then(Value::as_str))
        .filter_map(|content| serde_json::from_str::<RelayPost>(content).ok())
        .map(|m| Post { id: m.id, author: m.author, channel: m.channel, subject: None, text: html_to_markdown(&m.text), created: m.created, url: m.url, replies: None, banner_title: m.banner_title, banner_color: m.banner_color, banner_image_url: m.image_url })
        .collect();
    out.sort_by(|a, b| b.created.cmp(&a.created));
    out.truncate(30);
    Ok(out)
}

fn parse_post(m: &Value) -> Option<Post> {
    if m.get("messageType").and_then(Value::as_str) != Some("message") || !m.get("deletedDateTime")?.is_null() {
        return None;
    }
    let author = m
        .pointer("/from/user/displayName")
        .or_else(|| m.pointer("/from/application/displayName"))
        .and_then(Value::as_str)
        .unwrap_or("Teams")
        .to_string();
    let body = m.pointer("/body/content").and_then(Value::as_str).unwrap_or_default();
    let html = m.pointer("/body/contentType").and_then(Value::as_str) == Some("html");
    Some(Post {
        id: m.get("id")?.as_str()?.into(),
        author,
        channel: None, // Graph always reads the one followed channel: no need to label it.
        subject: m.get("subject").and_then(Value::as_str).filter(|s| !s.trim().is_empty()).map(String::from),
        text: if html { html_to_markdown(body) } else { body.trim().to_string() },
        created: m.get("createdDateTime")?.as_str()?.into(),
        url: m.get("webUrl").and_then(Value::as_str).map(String::from),
        replies: m.get("replies").and_then(Value::as_array).map(|r| r.len() as u32),
        banner_title: None, // Graph path: fetchable the same way, not wired up yet.
        banner_color: None,
        banner_image_url: None,
    })
}

/// Teams HTML to a small Markdown subset: **bold**, *italic*, `[text](url)` links, bullet and
/// numbered lists, paragraph breaks. Unknown tags are dropped like in `html_to_text`, their text
/// content kept; the app renders this with its own tiny markdown renderer (never raw HTML).
pub fn html_to_markdown(html: &str) -> String {
    #[derive(Clone, Copy)]
    enum ListKind {
        Bullet,
        Number(u32),
    }
    let mut out = String::with_capacity(html.len());
    let mut rest = html;
    let mut lists: Vec<ListKind> = Vec::new();
    let mut link_stack: Vec<String> = Vec::new();
    while let Some(i) = rest.find('<') {
        out.push_str(&rest[..i]);
        let Some(j) = rest[i..].find('>') else {
            rest = &rest[i..];
            break;
        };
        let raw = &rest[i + 1..i + j];
        let closing = raw.starts_with('/');
        let body = raw.trim_start_matches('/');
        let name = body.split(|c: char| c.is_whitespace() || c == '/').next().unwrap_or("").to_ascii_lowercase();
        match name.as_str() {
            "br" => out.push('\n'),
            "p" | "div" | "tr" | "h1" | "h2" | "h3" if !closing => out.push_str("\n\n"),
            "p" | "div" | "tr" | "h1" | "h2" | "h3" => out.push('\n'),
            "strong" | "b" => out.push_str("**"),
            "em" | "i" => out.push('*'),
            "ul" if !closing => lists.push(ListKind::Bullet),
            "ol" if !closing => lists.push(ListKind::Number(0)),
            "ul" | "ol" => {
                lists.pop();
                out.push('\n');
            }
            "li" if !closing => {
                out.push('\n');
                match lists.last_mut() {
                    Some(ListKind::Number(n)) => {
                        *n += 1;
                        out.push_str(&format!("{n}. "));
                    }
                    _ => out.push_str("- "),
                }
            }
            "a" if !closing => {
                let href = body
                    .split_whitespace()
                    .find_map(|a| a.strip_prefix("href=\"").map(|v| v.trim_end_matches('"')))
                    .unwrap_or("");
                link_stack.push(href.to_string());
                out.push('[');
            }
            "a" => out.push_str(&format!("]({})", link_stack.pop().unwrap_or_default())),
            _ => {}
        }
        rest = &rest[i + j + 1..];
    }
    out.push_str(rest);
    collapse_blank_lines(&decode_entities(&out))
}

/// At most one blank line in a row, no trailing spaces, no leading/trailing blank lines.
fn collapse_blank_lines(text: &str) -> String {
    let mut lines: Vec<&str> = Vec::new();
    for line in text.lines().map(str::trim_end) {
        if line.trim().is_empty() && lines.last().is_none_or(|l| l.trim().is_empty()) {
            continue;
        }
        lines.push(line);
    }
    while lines.last().is_some_and(|l| l.trim().is_empty()) {
        lines.pop();
    }
    lines.join("\n")
}

/// Teams HTML to plain text: line breaks kept, tags dropped, common entities decoded.
pub fn html_to_text(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut rest = html;
    while let Some(i) = rest.find('<') {
        out.push_str(&rest[..i]);
        let Some(j) = rest[i..].find('>') else {
            rest = &rest[i..];
            break;
        };
        let tag = rest[i + 1..i + j].trim_start_matches('/').to_ascii_lowercase();
        let name = tag.split(|c: char| c.is_whitespace() || c == '/').next().unwrap_or("");
        if matches!(name, "br" | "p" | "div" | "li" | "tr" | "h1" | "h2" | "h3") {
            out.push('\n');
        }
        rest = &rest[i + j + 1..];
    }
    out.push_str(rest);
    let decoded = decode_entities(&out);
    // At most one blank line in a row, no trailing spaces.
    let mut lines: Vec<&str> = Vec::new();
    for line in decoded.lines().map(str::trim_end) {
        if line.trim().is_empty() && lines.last().is_none_or(|l| l.trim().is_empty()) {
            continue;
        }
        lines.push(line);
    }
    while lines.last().is_some_and(|l| l.trim().is_empty()) {
        lines.pop();
    }
    lines.join("\n")
}

/// `&eacute;`, `&#233;`, `&#xE9;`… Unknown names stay as they are. `&amp;` last, so `&amp;lt;` stays `&lt;`.
fn decode_entities(s: &str) -> String {
    const NAMED: &[(&str, &str)] = &[
        ("nbsp", " "), ("lt", "<"), ("gt", ">"), ("quot", "\""), ("apos", "'"), ("amp", "&"),
        ("eacute", "é"), ("egrave", "è"), ("ecirc", "ê"), ("euml", "ë"), ("agrave", "à"), ("acirc", "â"),
        ("ccedil", "ç"), ("icirc", "î"), ("iuml", "ï"), ("ocirc", "ô"), ("ugrave", "ù"), ("ucirc", "û"),
        ("Eacute", "É"), ("Agrave", "À"), ("Ccedil", "Ç"), ("rsquo", "’"), ("lsquo", "‘"), ("ldquo", "“"),
        ("rdquo", "”"), ("hellip", "…"), ("ndash", "–"), ("mdash", "—"), ("laquo", "«"), ("raquo", "»"),
    ];
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        let after = &rest[i + 1..];
        let end = after.find(';').filter(|&e| e > 0 && e <= 10);
        let decoded = end.and_then(|e| {
            let name = &after[..e];
            let num = name.strip_prefix('#').and_then(|n| match n.strip_prefix(['x', 'X']) {
                Some(hex) => u32::from_str_radix(hex, 16).ok(),
                None => n.parse().ok(),
            });
            match num {
                Some(code) => char::from_u32(code).map(String::from),
                None => NAMED.iter().find(|(k, _)| *k == name).map(|(_, v)| v.to_string()),
            }
        });
        match (decoded, end) {
            (Some(text), Some(e)) => {
                out.push_str(&text);
                rest = &after[e + 1..];
            }
            _ => {
                out.push('&');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn html_becomes_readable_text() {
        let html = "<p>Bonjour &agrave; tous,</p><p></p><p>Le <at id=\"0\">Kick-off</at> est d&eacute;plac&eacute; &amp; c&#39;est <b>demain</b>.<br>Salle&nbsp;B</p>";
        assert_eq!(
            html_to_text(html),
            "Bonjour à tous,\n\nLe Kick-off est déplacé & c'est demain.\nSalle B"
        );
    }

    #[test]
    fn html_becomes_markdown() {
        let html = "<p>Salut <strong>tous</strong>, <em>lisez</em> ceci :</p><ul><li>Un</li><li>Deux</li></ul><ol><li>Premier</li><li>Second</li></ol><p>Voir <a href=\"https://example.com\">le site</a>.</p>";
        assert_eq!(
            html_to_markdown(html),
            "Salut **tous**, *lisez* ceci :\n\n- Un\n- Deux\n\n1. Premier\n2. Second\n\nVoir [le site](https://example.com)."
        );
    }

    #[test]
    fn posts_skip_system_and_deleted_messages() {
        let base = json!({
            "id": "1", "messageType": "message", "deletedDateTime": null, "subject": "",
            "createdDateTime": "2026-12-03T10:00:00Z", "webUrl": "https://teams.microsoft.com/l/message/1",
            "from": { "user": { "displayName": "Pédago" } },
            "body": { "contentType": "html", "content": "<p>Salut</p>" },
            "replies": [{ "id": "2" }]
        });
        let post = parse_post(&base).unwrap();
        assert_eq!((post.author.as_str(), post.text.as_str(), post.subject, post.replies), ("Pédago", "Salut", None, Some(1)));

        let mut system = base.clone();
        system["messageType"] = json!("systemEventMessage");
        assert!(parse_post(&system).is_none());
        let mut deleted = base.clone();
        deleted["deletedDateTime"] = json!("2026-12-03T11:00:00Z");
        assert!(parse_post(&deleted).is_none());
    }
}
