// 2026-12-22 — yayın motorunun paketli ek ayarları. Hepsi BroadcastTheme üzerinde JSON
// (brandJson, tickerJson, stingerJson, autoDirectorJson, chatJson, autoPostJson). Her tür için
// tek temizleyici: istemciden gelen her şey burada süzülür, bilinmeyen alan saklanmaz.
// Overlay'e giden hâli `forOverlay` üretir (paket yetkisi yoksa o özellik hiç gönderilmez).
const prisma = require("./prisma");
const { encryptField, decryptField } = require("./crypto");
const plans = require("./broadcastPlans");

const E = (status, message, code) => Object.assign(new Error(message), { status, code });
const HEX = /^#[0-9a-fA-F]{6}$/;
const hex = (v, def = null) => (typeof v === "string" && HEX.test(v.trim()) ? v.trim().toUpperCase() : def);
const bool = (v, def = false) => (typeof v === "boolean" ? v : def);
const int = (v, min, max, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
const text = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const oneOf = (v, list, def) => (list.includes(v) ? v : def);
// yalnız kendi yüklememiz (/uploads/...) ya da https görsel
const mediaUrl = (v) => {
  const s = String(v || "").trim();
  if (!s) return null;
  if (/^\/uploads\/[A-Za-z0-9/_.-]{1,200}$/.test(s) && !s.includes("..")) return s;
  if (/^https:\/\/[^\s"'<>]{1,400}$/.test(s)) return s;
  return null;
};

// Overlay'de gerçekten yüklü yazı tipleri (public/fonts + wos-theme.css)
const FONTS = ["Brand Display", "Rajdhani", "Inter", "Bebas Neue", "Russo One", "Chakra Petch", "Exo 2", "Black Ops One", "Audiowide"];
const SCENES_AFTER = ["wwcd", "match-ranking", "overall-ranking", "top-eliminator", "mvp", "highlight", "eleme-grafigi", "gun-ozeti", "karsilastir", "asamalar", "lig"];
const IDLE_SCENES = ["ara", "starting", "leaderboard", "kapanis", "live"];

const KINDS = {
  brand: {
    column: "brandJson", feature: "brand",
    clean(b = {}) {
      return {
        primary: hex(b.primary, "#E0102A"),
        dark: hex(b.dark, "#7A000B"),
        accent: hex(b.accent, "#F6C400"),
        panel: hex(b.panel, "#0A0A0A"),
        font: oneOf(b.font, FONTS, "Brand Display"),
        bodyFont: oneOf(b.bodyFont, FONTS, "Inter"),
      };
    },
  },
  ticker: {
    column: "tickerJson", feature: "ticker",
    clean(b = {}) {
      const items = (Array.isArray(b.items) ? b.items : []).map((x) => text(x, 140)).filter(Boolean).slice(0, 20);
      return {
        enabled: bool(b.enabled),
        items,
        label: text(b.label, 24) || "SON DAKİKA",
        speed: int(b.speed, 30, 240, 90), // px/sn
        position: oneOf(b.position, ["bottom", "top"], "bottom"),
        autoStandings: bool(b.autoStandings, true), // genel sıralamadan ilk 5'i şeride ekle
        autoNext: bool(b.autoNext, true), // sıradaki maç (harita, saat)
      };
    },
  },
  stinger: {
    column: "stingerJson", feature: "stinger",
    clean(b = {}) {
      return {
        enabled: bool(b.enabled),
        style: oneOf(b.style, ["slash", "wipe", "zoom"], "slash"),
        color1: hex(b.color1, "#7A000B"),
        color2: hex(b.color2, "#E0102A"),
        logoUrl: mediaUrl(b.logoUrl),
        text: text(b.text, 24),
        durationMs: int(b.durationMs, 400, 1500, 800),
      };
    },
  },
  autoDirector: {
    column: "autoDirectorJson", feature: "autoDirector",
    clean(b = {}) {
      const steps = (Array.isArray(b.steps) ? b.steps : [])
        .map((s) => ({ scene: oneOf(s?.scene, SCENES_AFTER, null), holdSec: int(s?.holdSec, 5, 180, 20) }))
        .filter((s) => s.scene).slice(0, 6);
      return {
        enabled: bool(b.enabled),
        // maç kesinleşince sırayla oynatılacak sahneler (operatör sahne seçerse durur)
        steps: steps.length ? steps : [{ scene: "wwcd", holdSec: 15 }, { scene: "match-ranking", holdSec: 25 }, { scene: "overall-ranking", holdSec: 25 }],
        thenScene: oneOf(b.thenScene, IDLE_SCENES, "ara"),
        replayOnStreak: bool(b.replayOnStreak), // C2: seri öldürmede OBS tekrar
        streakMin: int(b.streakMin, 3, 10, 3),
      };
    },
  },
  chat: {
    column: "chatJson", feature: "chat",
    clean(b = {}) {
      const tw = String(b.twitchChannel || "").trim().toLowerCase().replace(/^#/, "");
      const yt = String(b.youtubeVideoId || "").trim();
      return {
        enabled: bool(b.enabled),
        twitchChannel: /^[a-z0-9_]{3,25}$/.test(tw) ? tw : null,
        youtubeVideoId: /^[A-Za-z0-9_-]{11}$/.test(yt) ? yt : null,
        command: /^![a-z0-9ğüşıöç]{1,12}$/i.test(String(b.command || "").trim()) ? String(b.command).trim().toLowerCase() : "!oy",
      };
    },
  },
  autoPost: {
    column: "autoPostJson", feature: "autoPost",
    // webhook ayrı tutulur (şifreli, geri dönmez) — bkz. setAutoPostWebhook
    clean(b = {}, prev = {}) {
      return {
        enabled: bool(b.enabled),
        onMatchFinalized: bool(b.onMatchFinalized, true),
        onChampion: bool(b.onChampion, true),
        includeOverall: bool(b.includeOverall, true),
        webhookEnc: prev.webhookEnc || null,
      };
    },
  },
};

function parse(json) { try { const v = json ? JSON.parse(json) : null; return v && typeof v === "object" ? v : null; } catch { return null; } }

async function orgOf(tournamentId) {
  const t = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { id: true, organizationId: true } });
  if (!t) throw E(404, "Turnuva bulunamadı");
  return t.organizationId || null;
}

function publicView(kind, value) {
  if (!value) return null;
  if (kind === "autoPost") { const { webhookEnc, ...rest } = value; return { ...rest, hasWebhook: !!webhookEnc }; }
  return value;
}

async function get(tournamentId, kind) {
  const k = KINDS[kind]; if (!k) throw E(400, "Bilinmeyen ayar");
  const theme = await prisma.broadcastTheme.findUnique({ where: { tournamentId } });
  const raw = parse(theme?.[k.column]);
  const value = k.clean(raw || {}, raw || {});
  const extra = kind === "brand" ? { enabled: !!theme?.brandEnabled } : {};
  return { ...publicView(kind, value), ...extra };
}

async function save(tournamentId, kind, body = {}) {
  const k = KINDS[kind]; if (!k) throw E(400, "Bilinmeyen ayar");
  await orgOf(tournamentId);
  const theme = await prisma.broadcastTheme.findUnique({ where: { tournamentId } });
  const prev = parse(theme?.[k.column]) || {};
  const value = k.clean(body, prev);
  const data = { [k.column]: JSON.stringify(value) };
  if (kind === "brand" && typeof body.enabled === "boolean") data.brandEnabled = body.enabled;
  await prisma.broadcastTheme.upsert({ where: { tournamentId }, update: data, create: { tournamentId, ...data } });
  return get(tournamentId, kind);
}

async function setAutoPostWebhook(tournamentId, url) {
  const { WEBHOOK_RE } = require("./broadcastSlots");
  const s = String(url || "").trim().slice(0, 400);
  if (s && !WEBHOOK_RE.test(s)) throw E(400, "Bu bir Discord webhook adresi değil. Adres https://discord.com/api/webhooks/ ile başlamalı.", "WEBHOOK_INVALID");
  const theme = await prisma.broadcastTheme.findUnique({ where: { tournamentId } });
  const prev = parse(theme?.autoPostJson) || {};
  const value = { ...KINDS.autoPost.clean(prev, prev), webhookEnc: s ? encryptField(s) : null };
  await prisma.broadcastTheme.upsert({ where: { tournamentId }, update: { autoPostJson: JSON.stringify(value) }, create: { tournamentId, autoPostJson: JSON.stringify(value) } });
  return get(tournamentId, "autoPost");
}

async function rawAutoPost(tournamentId) {
  const theme = await prisma.broadcastTheme.findUnique({ where: { tournamentId } });
  const v = parse(theme?.autoPostJson);
  if (!v?.webhookEnc) return v ? { ...v, webhook: null } : null;
  let webhook = null; try { webhook = decryptField(v.webhookEnc); } catch { webhook = null; }
  return { ...v, webhook };
}

// Overlay payload'ına girecek ayarlar — paket özelliği yoksa ilgili anahtar null.
async function forOverlay(theme, organizationId, { tournamentId, groupId } = {}) {
  const ent = await plans.getEntitlement(organizationId).catch(() => ({ plan: null }));
  const can = (f) => plans.hasFeature(ent.plan, f);
  const out = { brand: null, ticker: null, stinger: null };
  if (theme?.brandEnabled && can("brand")) out.brand = KINDS.brand.clean(parse(theme.brandJson) || {});
  const tk = parse(theme?.tickerJson);
  if (tk?.enabled && can("ticker")) {
    out.ticker = KINDS.ticker.clean(tk);
    if (out.ticker.autoStandings && tournamentId) {
      const ranking = await require("./broadcastScoreEngine").calculateOverallRanking(tournamentId, groupId || null).catch(() => []);
      out.ticker.standings = ranking.slice(0, 5).map((r) => ({ rank: r.rank, name: r.teamName, tag: r.tag || null, points: r.totalPoints }));
    }
  }
  const ch = parse(theme?.chatJson);
  if (ch?.enabled && can("chat")) out.chatCommand = KINDS.chat.clean(ch).command;
  const st = parse(theme?.stingerJson);
  if (st?.enabled && can("stinger")) out.stinger = KINDS.stinger.clean(st);
  return out;
}

module.exports = { KINDS, FONTS, SCENES_AFTER, IDLE_SCENES, get, save, setAutoPostWebhook, rawAutoPost, forOverlay, parse };
