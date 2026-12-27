// 4WOS — denetim kaydı (AdminLog). Her yönetim ve yayın işlemi buraya yazılır; kayıtlar silinmez.
const prisma = require("../lib/prisma");

// Kayıt yazılamaması asıl işlemi asla bozmaz.
const writeLog = async (adminId, action, entity, entityId, detail, ip = null, userAgent = null, before = null, after = null) => {
  try {
    await prisma.adminLog.create({
      data: {
        adminId, action, entity, entityId, detail, ip, userAgent,
        before: before ? JSON.stringify(before) : null,
        after: after ? JSON.stringify(after) : null,
      },
    });
  } catch (e) {
    console.error("AdminLog yazılamadı:", e.message);
  }
};

module.exports = { writeLog };
