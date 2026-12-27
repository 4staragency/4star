const fs = require("fs");
const path = require("path");
const { scanForMalware } = require("./malwareScanner"); // AŞAMA 24

// Dosyanın gerçek türünü magic bytes ile doğrula (uzantı kandırmacasına karşı)
function checkMimeType(filePath, allowed) {
  try {
    const fd = fs.openSync(filePath, "r");
    const buf = Buffer.alloc(12);
    fs.readSync(fd, buf, 0, 12, 0);
    fs.closeSync(fd);

    for (const type of allowed) {
      if (type === "jpg"  && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return true;
      if (type === "png"  && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return true;
      if (type === "pdf"  && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return true;
      if (type === "webp" && buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46
                          && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) return true;
      // WebM/Matroska (EBML) — Organizasyon Bazlı Ekran Kaydı Faz 1 video segmentleri (tarayıcı)
      if (type === "webm" && buf[0] === 0x1A && buf[1] === 0x45 && buf[2] === 0xDF && buf[3] === 0xA3) return true;
      // MP4/ISO Base Media (ör. "ftyp" kutusu, offset 4) — mobil (Android MediaRecorder) video segmentleri
      if (type === "mp4" && buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) return true;
      // GIF: GIF87a veya GIF89a
      if (type === "gif" && buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46
                          && buf[3] === 0x38 && (buf[4] === 0x37 || buf[4] === 0x39) && buf[5] === 0x61) return true;
    }
    return false;
  } catch {
    return false;
  }
}

// Dosyayı sessizce sil (hata fırlama)
function safeDelete(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {}
}

module.exports = { checkMimeType, safeDelete, scanForMalware };
