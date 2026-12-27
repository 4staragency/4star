// Teknik ara (2026-12-20). Canlı bilgi BroadcastLiveMatchState.incidentJson'da:
//   { type, startedAt, endsAt, from }  (from = aradan önceki sahne)
// Başka bir sahneye geçilince lib/prisma.js ara katmanı bu alanı siler.
const TYPES = ["SERVER_RESTART", "PLAYER_DISCONNECT", "OBS_FAILURE", "INTERNET_FAILURE", "API_FAILURE", "GAME_CRASH", "ADMIN_REVIEW", "OTHER"];
const MAX_REASON = 120;
const MAX_MINUTES = 120;
const SCENE_RE = /^[a-z0-9-]{2,30}$/;

const bad = (message) => Object.assign(new Error(message), { status: 400 });

function parse(json) {
  try {
    const v = json ? JSON.parse(json) : null;
    return v && typeof v === "object" ? v : null;
  } catch { return null; }
}

// Yeni arayı başlatır ya da süren arayı günceller (başlangıç anı ve dönülecek sahne korunur).
// minutes: sayı = şu andan itibaren, null = süre belirsiz, gönderilmezse değişmez.
function build(body, current, now = new Date()) {
  const reason = String(body?.reason ?? "").replace(/\s+/g, " ").trim();
  if (!reason) throw bad("Teknik ara sebebi zorunlu");
  if (reason.length > MAX_REASON) throw bad(`Sebep en fazla ${MAX_REASON} karakter olabilir`);
  const active = current?.activeScene === "incident";
  const old = active ? parse(current.incidentJson) : null;

  const type = body.type === undefined ? old?.type || "OTHER" : body.type;
  if (!TYPES.includes(type)) throw bad("Geçersiz ara türü");

  let endsAt = old?.endsAt || null;
  if (body.minutes === null) endsAt = null;
  else if (body.minutes !== undefined) {
    if (!Number.isInteger(body.minutes) || body.minutes < 1 || body.minutes > MAX_MINUTES) throw bad(`Süre 1-${MAX_MINUTES} dakika olmalı`);
    endsAt = new Date(now.getTime() + body.minutes * 60000).toISOString();
  }
  const from = active ? old?.from || null : current?.activeScene || null;
  return { reason, type, active, info: { type, startedAt: old?.startedAt || now.toISOString(), endsAt, from } };
}

// Aradan sonra dönülecek sahne: operatörün seçtiği, yoksa aradan önceki, o da yoksa canlı maç.
function resumeSceneOf(requested, current) {
  const ok = (s) => typeof s === "string" && SCENE_RE.test(s) && s !== "incident";
  if (requested && !ok(requested)) throw bad("Geçersiz sahne");
  if (requested) return requested;
  const from = parse(current?.incidentJson)?.from;
  return ok(from) ? from : "live";
}

module.exports = { TYPES, MAX_REASON, MAX_MINUTES, parse, build, resumeSceneOf };
