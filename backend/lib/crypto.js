const crypto = require("crypto");

// Alan-bazlı şifreleme (AES-256-GCM) — TOTP secret, IBAN/TCKN/SWIFT/adres gibi
// hassas kolonları DB'de düz metin tutmamak için kullanılır.
// Anahtar: FIELD_ENCRYPTION_KEY (32 byte, hex veya base64).

const getKey = () => {
  const raw = process.env.FIELD_ENCRYPTION_KEY;
  if (!raw) throw new Error("FIELD_ENCRYPTION_KEY tanımlı değil");
  const key = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("FIELD_ENCRYPTION_KEY 32 byte olmalı (64 hex karakter veya base64)");
  return key;
};

// Format: "<iv-hex>:<authTag-hex>:<ciphertext-hex>"
function encryptField(plaintext) {
  if (plaintext === null || plaintext === undefined) return plaintext;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(String(plaintext), "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${authTag.toString("hex")}:${ciphertext.toString("hex")}`;
}

// Zaten şifrelenmiş formatta mı? (migration script'lerin idempotent çalışması için)
function isEncrypted(value) {
  return typeof value === "string" && /^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/i.test(value);
}

function decryptField(value) {
  if (value === null || value === undefined) return value;
  if (!isEncrypted(value)) return value; // migrate edilmemiş eski kayıt — olduğu gibi dön
  const [ivHex, authTagHex, dataHex] = value.split(":");
  const decipher = crypto.createDecipheriv("aes-256-gcm", getKey(), Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(authTagHex, "hex"));
  const plaintext = Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]);
  return plaintext.toString("utf8");
}

// 6 haneli giriş kodları / TOTP challenge token'ları için HMAC hash — DB sızıntısında
// plain-text kod görülmez. auth.js'te tanımlıydı, AŞAMA 4'te totp.js ile paylaşılmak
// üzere buraya taşındı (tek kaynak).
const hashCode = (code) =>
  crypto.createHmac("sha256", process.env.JWT_SECRET).update(String(code)).digest("hex");

// R1-6 (denetim bulgusu): önceki format "TR3300 **** 7841326" (6+****+4) idi —
// spesifikasyondaki gruplu gösterimle ("TR12 **** **** **** 3456") eşleşmiyordu.
// Bu fonksiyon IBAN'ı 4'lü gruplara ayırır, ilk grubu (ülke kodu + kontrol
// rakamları) ve son 4 haneyi açık bırakır, aradaki grupları **** ile maskeler.
function maskIban(iban) {
  if (!iban) return null;
  const clean = String(iban).replace(/\s+/g, "").toUpperCase();
  if (clean.length <= 8) return clean; // çok kısa — maskelemek bilgi vermez
  const first = clean.slice(0, 4);
  const last = clean.slice(-4);
  const middleLength = clean.length - 8;
  const maskedGroups = Math.ceil(middleLength / 4);
  return [first, ...Array(maskedGroups).fill("****"), last].join(" ");
}

module.exports = { encryptField, decryptField, isEncrypted, hashCode, maskIban };
