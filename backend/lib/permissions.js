// 4WOS — roller ve yayın izinleri (geniş rol modelinden yalnız yayın motorunun ihtiyacı).
// User.role düz String. Bir kullanıcının tek rolü olur.
//  SUPER_ADMIN        : şirket sahibi — kullanıcı yönetimi dahil her şey
//  ADMIN              : turnuva/takım/kullanıcı yönetimi + tüm yayın işlemleri
//  BROADCAST_OPERATOR : yayın masası (sahne, skor, OBS) — kullanıcı yönetemez
//  SCORE_MANAGER      : skor girişi/düzeltme (yayın masası erişimi)
//  USER               : yalnız kendisine BroadcastPermission ile tek tek verilen izinler
const ROLES = {
  SUPER_ADMIN: "SUPER_ADMIN",
  ADMIN: "ADMIN",
  BROADCAST_OPERATOR: "BROADCAST_OPERATOR",
  SCORE_MANAGER: "SCORE_MANAGER",
  USER: "USER",
};

const ALL_ROLES = Object.values(ROLES);

// Yayın motoru tam erişim (BroadcastPermission tablosuna bakılmadan geçer).
const BROADCAST_MANAGE_ROLES = [ROLES.SUPER_ADMIN, ROLES.ADMIN, ROLES.BROADCAST_OPERATOR, ROLES.SCORE_MANAGER];
// Panele girebilen roller (socket/broadcast.js personel kontrolü bunu kullanır).
const ADMIN_PANEL_ROLES = BROADCAST_MANAGE_ROLES;
// Turnuva/takım/kullanıcı kayıtlarını yöneten roller.
const TOURNAMENT_MANAGE_ROLES = [ROLES.SUPER_ADMIN, ROLES.ADMIN];
const USER_MANAGE_ROLES = [ROLES.SUPER_ADMIN, ROLES.ADMIN];

// İnce taneli izinler — yalnız role=USER olan bir ekip üyesine dar yetki vermek için.
const BROADCAST_PERMISSIONS = [
  "broadcast.view",
  "broadcast.control_scene",
  "broadcast.edit_score",
  "broadcast.finalize_match",
  "broadcast.manage_assets",
  "broadcast.manage_sponsors",
  "broadcast.view_logs",
  "broadcast.obs_token_generate",
  "broadcast.manage_data_source",
  "broadcast.obs_bridge_manage",
  "broadcast.match_create",
  "broadcast.match_start",
  "broadcast.match_pause",
  "broadcast.match_end",
  "broadcast.lobby_manage",
  "broadcast.lock_manage",
  "broadcast.replay_manage",
  "broadcast.manage_notifications",
  "broadcast.device_manage",
];

module.exports = {
  ROLES,
  ALL_ROLES,
  ADMIN_PANEL_ROLES,
  BROADCAST_MANAGE_ROLES,
  BROADCAST_PERMISSIONS,
  TOURNAMENT_MANAGE_ROLES,
  USER_MANAGE_ROLES,
  // Önceki kodun beklediği adlar (aynı anlam): skor yöneten roller = yayın rolleri
  SCORE_MANAGE_ROLES: BROADCAST_MANAGE_ROLES,
};
