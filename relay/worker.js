import { connect } from "cloudflare:sockets";

const MAX_KEEP = 60;
const VERIFY_URL = "https://my.epitech.eu/api/auth/verify";
const VERIFY_CACHE_TTL = 300;
const RESULT_CACHE_TTL = 60;

function unauthorized(why) {
  return new Response(why ?? "unauthorized", { status: 401 });
}

function json(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomHex(bytes) {
  const buf = crypto.getRandomValues(new Uint8Array(bytes));
  return [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function bearer(request) {
  const auth = request.headers.get("Authorization") || "";
  return auth.startsWith("Bearer ") ? auth.slice(7) : null;
}

/// Who the caller is, as my.epitech.eu itself says: never an id the client sends.
async function verifyProfile(env, token) {
  if (!token) return null;
  const cacheKey = "verified:" + (await sha256Hex(token));
  const cached = await env.RELAY.get(cacheKey);
  if (cached && cached !== "1") return JSON.parse(cached);
  const r = await fetch(VERIFY_URL, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const p = await r.json();
  if (!p || !p.login) return null;
  const profile = {
    login: String(p.login).toLowerCase(),
    promotion: p.promotion ?? null,
    cityCodes: Array.isArray(p.cities) ? p.cities.map((c) => c && c.code).filter(Boolean) : [],
  };
  await env.RELAY.put(cacheKey, JSON.stringify(profile), { expirationTtl: VERIFY_CACHE_TTL });
  return profile;
}

function allowed(profile, env) {
  if (env.ALLOWED_PROMOTION && String(profile.promotion) !== String(env.ALLOWED_PROMOTION)) return false;
  if (env.ALLOWED_CITY && !profile.cityCodes.includes(env.ALLOWED_CITY)) return false;
  return true;
}

function forbidden(env) {
  const city = env.ALLOWED_CITY ? ` (${env.ALLOWED_CITY})` : "";
  return new Response(`relais réservé à la promo ${env.ALLOWED_PROMOTION ?? ""}${city}`.trim(), { status: 403 });
}

/// One key per student. Asking again rotates it: the old one stops working at once.
/// Only the key's hash is stored, so the KV alone never gives a working key.
async function register(request, env) {
  const profile = await verifyProfile(env, bearer(request));
  if (!profile) return unauthorized("not a signed-in Epitech student");
  if (!allowed(profile, env)) return forbidden(env);

  const userKey = "user:" + profile.login;
  const previous = await env.RELAY.get(userKey);
  if (previous) {
    try {
      await env.RELAY.delete("key:" + JSON.parse(previous).keyHash);
    } catch {}
  }
  const key = randomHex(24);
  const keyHash = await sha256Hex(key);
  await env.RELAY.put("key:" + keyHash, profile.login);
  await env.RELAY.put(userKey, JSON.stringify({ keyHash, created: new Date().toISOString() }));
  const origin = new URL(request.url).origin;
  return json({ url: `${origin}/messages?key=${key}` });
}

async function keyBelongsTo(env, key, profile) {
  if (!key) return false;
  if (env.READ_SECRET && key === env.READ_SECRET) return true;
  const owner = await env.RELAY.get("key:" + (await sha256Hex(key)));
  return owner === profile.login;
}

async function withPop3(env, fn) {
  const raw = connect({ hostname: "mail.lthb.fr", port: 995 }, { secureTransport: "starttls" });
  await raw.opened;
  const socket = raw.startTls();
  const writer = socket.writable.getWriter();
  const reader = socket.readable.getReader();
  const dec = new TextDecoder();
  let buf = "";
  const fill = async () => {
    const { value, done } = await reader.read();
    if (done) throw new Error("connexion POP3 fermée");
    buf += dec.decode(value, { stream: true });
  };
  const readLine = async () => {
    while (!buf.includes("\r\n")) await fill();
    const i = buf.indexOf("\r\n");
    const line = buf.slice(0, i);
    buf = buf.slice(i + 2);
    return line;
  };
  const readMulti = async () => {
    const lines = [];
    for (;;) {
      const line = await readLine();
      if (line === ".") break;
      lines.push(line.startsWith("..") ? line.slice(1) : line);
    }
    return lines;
  };
  const send = (cmd) => writer.write(new TextEncoder().encode(cmd + "\r\n"));
  const cmd1 = async (c) => {
    await send(c);
    const line = await readLine();
    if (!line.startsWith("+OK")) throw new Error("POP3 " + c.split(" ")[0] + ": " + line);
    return line;
  };
  try {
    const greeting = await readLine();
    if (!greeting.startsWith("+OK")) throw new Error("POP3 greeting: " + greeting);
    await cmd1("USER " + env.POP3_USER);
    await cmd1("PASS " + env.POP3_PASS);
    const result = await fn({ cmd1, readMulti, send, readLine });
    try {
      await cmd1("QUIT");
    } catch {}
    return result;
  } finally {
    try {
      await writer.close();
    } catch {}
  }
}

function splitHeaderBody(lines) {
  const blank = lines.findIndex((l) => l === "");
  if (blank === -1) return { headers: lines.join("\n"), body: "" };
  return { headers: lines.slice(0, blank).join("\n"), body: lines.slice(blank + 1).join("\n") };
}

function decodeQuotedPrintable(text) {
  const s = text.replace(/=\r?\n/g, "");
  const bytes = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "=" && /^[0-9A-Fa-f]{2}$/.test(s.slice(i + 1, i + 3))) {
      bytes.push(parseInt(s.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(s.charCodeAt(i) & 0xff);
    }
  }
  return new TextDecoder("utf-8").decode(new Uint8Array(bytes));
}

function splitOnce(s, sep) {
  const i = s.indexOf(sep);
  return i === -1 ? null : [s.slice(0, i), s.slice(i + sep.length)];
}

const BANNER_TITLE_MARK = '","bannerTitle":"';
const IMAGE_URL_MARK = '","imageUrl":"';

/// Our template is {"id":"…","author":"…","channel":"…","text":"…","created":"…","url":"…",
/// "bannerTitle":"…","bannerColor":"…","imageUrl":"…"}. The later fields are late additions:
/// older stray messages in the mailbox may lack any of them, read tolerantly (null) rather than
/// failing the whole message. "text" is raw Teams HTML and may itself contain unescaped quotes
/// (Power Automate does not JSON-escape dynamic content), which breaks JSON.parse — we slice on
/// our own fixed separators instead, so "text" can contain anything except the exact literal
/// "","created":"" — effectively never in practice.
function extractFields(headers, rawBody) {
  const text = /content-transfer-encoding:\s*quoted-printable/i.test(headers) ? decodeQuotedPrintable(rawBody) : rawBody;
  const idMark = text.indexOf('{"id":"');
  if (idMark === -1) return null;
  let rest = text.slice(idMark + 7);
  const idp = splitOnce(rest, '","author":"');
  if (!idp) return null;
  const [id, r1] = idp;

  let author, channel, r2;
  const cp0 = splitOnce(r1, '","channel":"');
  if (cp0) {
    [author, r2] = cp0;
    const cp1 = splitOnce(r2, '","text":"');
    if (!cp1) return null;
    [channel, r2] = cp1;
  } else {
    const ap = splitOnce(r1, '","text":"');
    if (!ap) return null;
    [author, r2] = ap;
    channel = null;
  }

  const tp = splitOnce(r2, '","created":"');
  if (!tp) return null;
  const [body, r3] = tp;
  const cp = splitOnce(r3, '","url":"');
  if (!cp) return null;
  const [created, r4] = cp;

  let url, bannerTitle, bannerColor, imageUrl;
  const btMark = r4.indexOf(BANNER_TITLE_MARK);
  if (btMark === -1) {
    url = r4;
    const end = url.lastIndexOf('"}');
    url = end === -1 ? url : url.slice(0, end);
  } else {
    url = r4.slice(0, btMark);
    const r5 = r4.slice(btMark + BANNER_TITLE_MARK.length);
    const bp = splitOnce(r5, '","bannerColor":"');
    if (bp) {
      bannerTitle = bp[0];
      const iuMark = bp[1].indexOf(IMAGE_URL_MARK);
      if (iuMark === -1) {
        const end = bp[1].lastIndexOf('"}');
        bannerColor = end === -1 ? bp[1] : bp[1].slice(0, end);
      } else {
        bannerColor = bp[1].slice(0, iuMark);
        const r6 = bp[1].slice(iuMark + IMAGE_URL_MARK.length);
        const end = r6.lastIndexOf('"}');
        imageUrl = end === -1 ? r6 : r6.slice(0, end);
      }
    }
  }
  return {
    id,
    author,
    channel,
    text: body,
    created,
    url: url || null,
    bannerTitle: bannerTitle || null,
    bannerColor: bannerColor || null,
    imageUrl: imageUrl || null,
  };
}

async function fetchMessages(env) {
  return withPop3(env, async ({ cmd1, readMulti }) => {
    const statLine = await cmd1("STAT");
    const count = parseInt(statLine.split(" ")[1] || "0", 10);
    const items = [];
    for (let n = 1; n <= count; n++) {
      await cmd1("RETR " + n);
      const { headers, body } = splitHeaderBody(await readMulti());
      const parsed = extractFields(headers, body);
      if (parsed && parsed.id) items.push({ n, parsed });
    }
    const sorted = [...items].sort((a, b) => (a.parsed.created < b.parsed.created ? 1 : -1));
    for (const extra of sorted.slice(MAX_KEEP)) {
      await cmd1("DELE " + extra.n);
    }
    return sorted.slice(0, MAX_KEEP).map(({ parsed }) => ({
      id: String(parsed.id),
      author: String(parsed.author ?? "Teams"),
      channel: parsed.channel || null,
      text: String(parsed.text ?? ""),
      created: String(parsed.created ?? new Date().toISOString()),
      url: parsed.url || null,
      bannerTitle: parsed.bannerTitle || null,
      bannerColor: parsed.bannerColor || null,
      imageUrl: parsed.imageUrl || null,
    }));
  });
}

async function messages(request, env) {
  const url = new URL(request.url);
  const profile = await verifyProfile(env, bearer(request));
  if (!profile) return unauthorized("not a signed-in Epitech student");
  if (!allowed(profile, env)) return forbidden(env);
  if (!(await keyBelongsTo(env, url.searchParams.get("key"), profile))) return unauthorized("bad key");

  const cached = await env.RELAY.get("cache");
  if (cached) return new Response(cached, { headers: { "content-type": "application/json" } });
  try {
    const body = JSON.stringify(await fetchMessages(env));
    await env.RELAY.put("cache", body, { expirationTtl: RESULT_CACHE_TTL });
    return new Response(body, { headers: { "content-type": "application/json" } });
  } catch (e) {
    return new Response("relais: " + (e && e.message ? e.message : String(e)), { status: 502 });
  }
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (request.method === "POST" && pathname === "/register") return register(request, env);
    if (request.method === "GET" && pathname === "/messages") return messages(request, env);
    return new Response("not found", { status: 404 });
  },
};
