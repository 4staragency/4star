// 4STAR üyelik e-postalarının içerikleri (2026-12-29). Görünüm lib/mailer.js şablonundadır;
// burada yalnız konu, başlık, metin ve bilgi satırları tanımlanır.
const { BRAND_NAME } = require("./brand");

const site = () => require("./mailer").siteUrl();
const hi = (m) => `Merhaba ${m.displayName},`;

module.exports = {
  verify: (m, code, minutes) => ({
    to: m.email,
    subject: `${code} — ${BRAND_NAME} hesap doğrulama kodunuz`,
    preheader: `Doğrulama kodunuz: ${code}. Kod ${minutes} dakika geçerlidir.`,
    icon: "dogrulama",
    eyebrow: "Hesap doğrulama",
    title: "E-posta adresinizi doğrulayın",
    lead: `${BRAND_NAME} hesabınız hazır olmak üzere. Son adım olarak e-posta adresinizi doğrulayın.`,
    paragraphs: [hi(m), "Aşağıdaki 6 haneli kodu doğrulama ekranına yazın. Doğrulamadan sonra takımınızı kaydedebilir ve başvurunuzu hesabınızdan takip edebilirsiniz."],
    code, codeNote: `Kod ${minutes} dakika geçerlidir ve yalnız bir kez kullanılabilir.`,
    notice: `Bu kodu kimseyle paylaşmayın. ${BRAND_NAME} ekibi sizden hiçbir zaman e-posta, telefon ya da mesajla kod istemez. Bu hesabı siz açmadıysanız bu e-postayı yok sayın; doğrulanmayan hesap 48 saat içinde kendiliğinden silinir.`,
  }),

  loginCode: (m, code, minutes, device, time) => ({
    to: m.email,
    subject: `${code} — ${BRAND_NAME} giriş kodunuz`,
    preheader: `Giriş kodunuz: ${code}. Bu girişi siz yapmıyorsanız şifrenizi değiştirin.`,
    icon: "giris",
    eyebrow: "Güvenli giriş",
    title: "Giriş kodunuz",
    lead: "Hesabınıza yeni bir cihazdan giriş yapılıyor. Girişi tamamlamak için kodu giriş ekranına yazın.",
    paragraphs: [hi(m)],
    code, codeNote: `Kod ${minutes} dakika geçerlidir.`,
    details: [["Cihaz", device], ["Tarih", `${time} (TSİ)`]],
    after: ["Bu girişi siz yapmıyorsanız kodu kimseyle paylaşmayın ve şifrenizi hemen değiştirin. Kod olmadan hesabınıza giriş yapılamaz."],
    button: { label: "Şifremi değiştir", url: `${site()}/sifremi-unuttum` },
    notice: `${BRAND_NAME} ekibi sizden hiçbir zaman giriş kodunuzu istemez.`,
  }),

  welcome: (m) => ({
    to: m.email,
    subject: `${BRAND_NAME} ailesine hoş geldiniz`,
    preheader: "Hesabınız doğrulandı. Takımınızı kaydedip sahneye çıkmaya hazırsınız.",
    icon: "hosgeldin",
    eyebrow: "Hoş geldiniz",
    title: `${BRAND_NAME} ailesine hoş geldiniz`,
    lead: `E-posta adresiniz doğrulandı. ${BRAND_NAME} hesabınız artık tamamen hazır.`,
    paragraphs: [hi(m), "Hesabınızla neler yapabileceğinizi aşağıda bulabilirsiniz."],
    details: [["Takım kaydı", "Takımınızı kaydedin, başvurunuzu hesabınızdan takip edin"], ["Turnuvalar", "Yaklaşan turnuvaları, fikstürü ve sonuçları izleyin"], ["Takım sayfası", "Onaylanan takımınız sitede kendi sayfasıyla yayınlanır"], ["Duyurular", "Haberleri ve resmi açıklamaları ilk siz öğrenin"]],
    button: { label: "Hesabıma git", url: `${site()}/hesabim` },
  }),

  newDevice: (m, device, time) => ({
    to: m.email,
    subject: `${BRAND_NAME} hesabınıza yeni bir cihazdan giriş yapıldı`,
    preheader: `${device} ile ${time} tarihinde giriş yapıldı.`,
    icon: "cihaz",
    eyebrow: "Güvenlik bildirimi",
    title: "Yeni cihazdan giriş yapıldı",
    lead: "Hesabınıza daha önce kullanılmamış bir cihazdan giriş yapıldı.",
    paragraphs: [hi(m), "Giriş e-postanıza gönderilen kodla doğrulandı ve bu cihaz güvenilen cihazlarınıza eklendi."],
    details: [["Cihaz", device], ["Tarih", `${time} (TSİ)`]],
    after: ["Bu siz iseniz yapmanız gereken bir şey yok."],
    button: { label: "Şifremi sıfırla", url: `${site()}/sifremi-unuttum` },
    notice: "Bu girişi siz yapmadıysanız şifrenizi hemen sıfırlayın. Şifre değiştiğinde tüm cihazlardaki oturumlar kapanır ve hatırlanan cihazlar silinir.",
  }),

  reset: (m, url, minutes) => ({
    to: m.email,
    subject: `${BRAND_NAME} şifre sıfırlama bağlantınız`,
    preheader: `Yeni şifrenizi belirlemek için bağlantı ${minutes} dakika geçerlidir.`,
    icon: "sifirla",
    eyebrow: "Şifre sıfırlama",
    title: "Şifrenizi sıfırlayın",
    lead: "Hesabınız için şifre sıfırlama istendi. Yeni şifrenizi birkaç saniyede belirleyebilirsiniz.",
    paragraphs: [hi(m), `Aşağıdaki düğmeyle yeni şifrenizi belirleyin. Bağlantı ${minutes} dakika geçerlidir ve yalnız bir kez kullanılabilir.`],
    button: { label: "Yeni şifre belirle", url },
    notice: "Bu isteği siz yapmadıysanız bu e-postayı yok sayın; şifreniz değişmez. Bağlantıyı kimseyle paylaşmayın.",
  }),

  passwordChanged: (m, device, time, how) => ({
    to: m.email,
    subject: `${BRAND_NAME} hesap şifreniz değiştirildi`,
    preheader: "Hesap şifreniz değiştirildi. Bu siz değilseniz hemen işlem yapın.",
    icon: "sifre",
    eyebrow: "Güvenlik bildirimi",
    title: "Şifreniz değiştirildi",
    lead: how === "reset" ? "Hesabınızın şifresi, e-postanıza gönderilen sıfırlama bağlantısıyla yenilendi." : "Hesabınızın şifresi hesap ayarlarından değiştirildi.",
    paragraphs: [hi(m), "Güvenliğiniz için diğer cihazlardaki oturumlar kapatıldı ve hatırlanan cihazlar silindi."],
    details: [["İşlem", how === "reset" ? "Şifre sıfırlama" : "Şifre değişikliği"], ["Cihaz", device], ["Tarih", `${time} (TSİ)`]],
    button: { label: "Şifremi sıfırla", url: `${site()}/sifremi-unuttum` },
    notice: "Bu değişikliği siz yapmadıysanız hemen şifre sıfırlayın ve bu e-postayı yanıtlayarak bize haber verin.",
  }),

  deleted: (m) => ({
    to: m.email,
    subject: `${BRAND_NAME} hesabınız silindi`,
    preheader: "Hesabınız ve hesap bilgileriniz silindi.",
    icon: "silindi",
    eyebrow: "Hesap",
    title: "Hesabınız silindi",
    lead: `${BRAND_NAME} hesabınız isteğiniz üzerine kalıcı olarak silindi.`,
    paragraphs: [hi(m), "Hesabınızla ilgili yapılan işlemler aşağıda. Bizi tercih ettiğiniz için teşekkür ederiz; dilediğiniz zaman yeniden hesap açabilirsiniz."],
    details: [["Hesap bilgileri", "Silindi"], ["Bekleyen başvurular", "Kaldırıldı"], ["Yayındaki takım", "İletişim bilgileriniz takım kaydından çıkarıldı"]],
    notice: "Bu işlemi siz yapmadıysanız bu e-postayı yanıtlayarak bize hemen haber verin.",
  }),

  newsletterConfirm: (email, url) => ({
    to: email,
    subject: `${BRAND_NAME} bülten aboneliğinizi onaylayın`,
    preheader: "Tek tıkla aboneliğinizi onaylayın.",
    icon: "abonelik",
    eyebrow: "Bülten",
    title: "Aboneliğinizi onaylayın",
    paragraphs: [`${BRAND_NAME} turnuva duyuruları, sonuçlar ve haberler için bu adresle bülten aboneliği istendi.`, "Aboneliğinizi başlatmak için aşağıdaki düğmeye tıklayın."],
    button: { label: "Aboneliği onayla", url },
    notice: "Bu isteği siz yapmadıysanız e-postayı yok sayın; abone olmazsınız ve size başka e-posta gelmez.",
  }),

  newsletter: (email, subject, body, unsubscribeUrl) => ({
    to: email, subject,
    preheader: String(body).split(/\n/)[0].slice(0, 120),
    icon: "bulten",
    eyebrow: `${BRAND_NAME} Bülten`,
    title: subject,
    paragraphs: String(body).split(/\n{2,}/),
    unsubscribeUrl,
    footer: `Bu bülteni ${email} adresiyle abone olduğunuz için aldınız.`,
  }),

  teamDecision: (to, name, teamName, approved, url) => ({
    to,
    subject: approved ? `${teamName} başvurunuz onaylandı` : `${teamName} başvurunuz hakkında`,
    preheader: approved ? "Takımınız artık sitede yayında." : "Başvurunuz şu an için onaylanmadı.",
    icon: "takim",
    eyebrow: "Takım başvurusu",
    title: approved ? "Takımınız yayında" : "Başvurunuz onaylanmadı",
    paragraphs: approved
      ? [`Merhaba ${name || ""},`.replace(" ,", ","), `${teamName} takım başvurunuz incelendi ve onaylandı. Takımınız artık ${BRAND_NAME} sitesinde yayında.`, "Turnuva duyuruları ve kayıt tarihleri için hesabınızı ve duyurularımızı takip edin."]
      : [`Merhaba ${name || ""},`.replace(" ,", ","), `${teamName} takım başvurunuz incelendi ve şu an için onaylanmadı.`, "Bilgilerinizi güncelleyip yeniden başvurabilir, sorularınız için bize bu adresten yazabilirsiniz."],
    details: [["Takım", teamName], ["Durum", approved ? "Onaylandı" : "Onaylanmadı"]],
    button: { label: approved ? "Takım sayfasını gör" : "Hesabıma git", url },
  }),
};
