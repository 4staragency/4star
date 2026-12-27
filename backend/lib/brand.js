// 4WOS — marka adı tek yerden. Sunucunun ürettiği metinlerde (PDF yazarı, OBS koleksiyonu adı,
// Discord deneme mesajı, uyarılar) bu kullanılır. Logo/renk panelden (Görünüm → Marka) verilir.
const BRAND_NAME = process.env.COMPANY_NAME || "4STAR";
const BRAND_FILE = BRAND_NAME.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "4STAR";
// Discord gömme rengi (marka rengi henüz verilmedi → nötr koyu gri)
const BRAND_EMBED_COLOR = Number.parseInt(String(process.env.BRAND_COLOR_HEX || "64748B").replace("#", ""), 16) || 0x64748b;

module.exports = { BRAND_NAME, BRAND_FILE, BRAND_EMBED_COLOR };
