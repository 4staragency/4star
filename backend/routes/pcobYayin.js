// 2026-12-31 — 4STAR yayın ekranları (OBS tarayıcı kaynağı). Giriş gerektirmez; adresteki gizli anahtar
// bilinmeden açılamaz. Panelde Sistem > PCOB > Yayın ekranları bölümünden bağlantılar alınır ve yenilenir.
// Site paneli /yayin/... adresini buraya (/api/yayin/...) iletir.
const express = require("express");
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const yayin = require("../lib/pcobYayin");
const { page, EKRANLAR } = require("../lib/pcobYayinSayfa");

const router = express.Router();
// Her ekran saniyede bir okur; birkaç OBS kaynağı aynı bilgisayardan açılabilir
router.use(rateLimit({ windowMs: 60 * 1000, max: 900, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => ipKeyGenerator(req.ip), message: { success: false, message: "Çok sık istek" } }));

const notFound = (res) => res.status(404).json({ success: false, message: "Uç bulunamadı" });

router.get("/:token/veri", async (req, res, next) => {
  try {
    if (!(await yayin.tokenOk(req.params.token))) return notFound(res);
    res.set("Cache-Control", "no-store");
    res.json(await yayin.buildState());
  } catch (e) { next(e); }
});

router.get("/:token/:ekran", async (req, res, next) => {
  try {
    if (!EKRANLAR.includes(req.params.ekran) || !(await yayin.tokenOk(req.params.token))) return notFound(res);
    res.set({ "Cache-Control": "no-store", "Content-Type": "text/html; charset=utf-8", "X-Robots-Tag": "noindex, nofollow",
      "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' https: data:; base-uri 'none'; form-action 'none'" });
    res.send(page(req.params.ekran));
  } catch (e) { next(e); }
});

module.exports = router;
