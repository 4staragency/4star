// 4STAR panel rolleri. (2026-12-28: yayın motoru 4STAR'da yok — R7 Partner API; rol adları
// mevcut hesaplar için aynen korundu.)
// User.role düz String. Bir kullanıcının tek rolü olur.
//  SUPER_ADMIN        : şirket sahibi — kullanıcı yönetimi dahil her şey
//  ADMIN              : turnuva/takım/kullanıcı yönetimi
//  BROADCAST_OPERATOR : ekip üyesi (takım kayıtları, görsel yükleme) — kullanıcı yönetemez
//  SCORE_MANAGER      : ekip üyesi (BROADCAST_OPERATOR ile aynı)
//  USER               : panel yetkisi yok
const ROLES = {
  SUPER_ADMIN: "SUPER_ADMIN",
  ADMIN: "ADMIN",
  BROADCAST_OPERATOR: "BROADCAST_OPERATOR",
  SCORE_MANAGER: "SCORE_MANAGER",
  USER: "USER",
};

const ALL_ROLES = Object.values(ROLES);

// Ekip rolleri (panele girer, takım/görsel işlemleri).
const BROADCAST_MANAGE_ROLES = [ROLES.SUPER_ADMIN, ROLES.ADMIN, ROLES.BROADCAST_OPERATOR, ROLES.SCORE_MANAGER];
// Panele girebilen roller.
const ADMIN_PANEL_ROLES = BROADCAST_MANAGE_ROLES;
// Turnuva/takım/kullanıcı kayıtlarını yöneten roller.
const TOURNAMENT_MANAGE_ROLES = [ROLES.SUPER_ADMIN, ROLES.ADMIN];
const USER_MANAGE_ROLES = [ROLES.SUPER_ADMIN, ROLES.ADMIN];

module.exports = {
  ROLES,
  ALL_ROLES,
  ADMIN_PANEL_ROLES,
  BROADCAST_MANAGE_ROLES,
  TOURNAMENT_MANAGE_ROLES,
  USER_MANAGE_ROLES,
  SCORE_MANAGE_ROLES: BROADCAST_MANAGE_ROLES,
};
