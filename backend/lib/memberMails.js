// 4STAR üyelik e-postalarının içerikleri (2026-12-29). Görünüm lib/mailer.js şablonundadır;
// burada yalnız konu, başlık, metin ve bilgi satırları tanımlanır.
const { BRAND_NAME } = require("./brand");

const site = () => require("./mailer").siteUrl();
const hi = (m) => `Merhaba ${m.displayName},`;

module.exports = {
  verify: (m, code, minutes) => ({
    to: m.email,
    subject: `${code} — ${BRAND_NAME} hesap doğrulama kodunuz`,
    preheader: `Hesabınızı doğrulamak için kodunuz: ${code}. Kod ${minutes} dakika geçerlidir.`,
    eyebrow: "Hesap doğrulama",
    title: "E-posta adresinizi doğrulayın",
    paragraphs: [hi(m), `${BRAND_NAME} hesabınızı açtığınız için teşekkür ederiz. Hesabınızı kullanmaya başlamak için aşağıdaki kodu doğrulama ekranına girin.`],
    code, codeNote: `Bu kod ${minutes} dakika geçerlidir ve yalnız bir kez kullanılabilir.`,
    notice: "Bu kodu kimseyle paylaşmayın. 4STAR ekibi sizden hiçbir zaman e-posta, telefon ya da mesajla kod istemez. Bu hesabı siz açmadıysanız bu e-postayı yok sayın; doğrulanmayan hesap 48 saat içinde kendiliğinden silinir.",
  }),

  loginCode: (m, code, minutes, device, time) => ({
    to: m.email,
    subject: `${code} — ${BRAND_NAME} giriş kodunuz`,
    preheader: `Giriş kodunuz: ${code}. Bu girişi siz yapmadıysanız şifrenizi değiştirin.`,
    eyebrow: "Güvenli giriş",
    title: "Giriş kodunuz",
    paragraphs: [hi(m), "Hesabınıza yeni bir cihazdan giriş yapılıyor. Girişi tamamlamak için aşağıdaki kodu giriş ekranına yazın."],
    code, codeNote: `Bu kod ${minutes} dakika geçerlidir.`,
    details: [["Cihaz", device], ["Zaman", `${time} (TSİ)`]],
    notice: "Bu girişi siz yapmıyorsanız kodu kimseyle paylaşmayın ve şifrenizi hemen değiştirin. Kod olmadan hesabınıza giriş yapılamaz.",
    button: { label: "Şifremi değiştir", url: `${site()}/sifremi-unuttum` },
  }),

  welcome: (m) => ({
    to: m.email,
    subject: `${BRAND_NAME} ailesine hoş geldiniz`,
    preheader: "Hesabınız doğrulandı. Takımınızı kaydedip başvurunuzu takip edebilirsiniz.",
    eyebrow: "Hoş geldiniz",
    title: "Hesabınız hazır",
    paragraphs: [hi(m), `E-posta adresiniz doğrulandı ve ${BRAND_NAME} hesabınız kullanıma hazır.`],
    details: [["Takım kaydı", "Takımınızı kaydedin, başvurunuzu hesabınızdan takip edin"], ["Turnuvalar", "Yaklaşan turnuvaları, fikstürü ve sonuçları izleyin"], ["Duyurular", "Haberleri ve resmi açıklamaları kaçırmayın"]],
    button: { label: "Hesabıma git", url: `${site()}/hesabim` },
  }),

  newDevice: (m, device, time) => ({
    to: m.email,
    subject: `${BRAND_NAME} hesabınıza yeni bir cihazdan giriş yapıldı`,
    preheader: `${device} ile ${time} tarihinde giriş yapıldı.`,
    eyebrow: "Güvenlik bildirimi",
    title: "Yeni cihazdan giriş",
    paragraphs: [hi(m), "Hesabınıza daha önce kullanılmamış bir cihazdan giriş yapıldı. Bu cihaz artık güvenilen cihazlarınız arasında."],
    details: [["Cihaz", device], ["Zaman", `${time} (TSİ)`]],
    after: ["Bu siz iseniz yapmanız gereken bir şey yok."],
    notice: "Bu girişi siz yapmadıysanız şifrenizi hemen sıfırlayın. Şifre değiştiğinde tüm cihazlardaki oturumlar kapanır.",
    button: { label: "Şifremi sıfırla", url: `${site()}/sifremi-unuttum` },
  }),

  reset: (m, url, minutes) => ({
    to: m.email,
    subject: `${BRAND_NAME} şifre sıfırlama bağlantınız`,
    preheader: `Şifrenizi sıfırlamak için bağlantı ${minutes} dakika geçerlidir.`,
    eyebrow: "Şifre sıfırlama",
    title: "Şifrenizi sıfırlayın",
    paragraphs: [hi(m), `Hesabınız için şifre sıfırlama istendi. Aşağıdaki düğmeyle yeni şifrenizi belirleyebilirsiniz. Bağlantı ${minutes} dakika geçerlidir ve yalnız bir kez kullanılabilir.`],
    button: { label: "Yeni şifre belirle", url },
    notice: "Bu isteği siz yapmadıysanız bu e-postayı yok sayın; şifreniz değişmez. Bağlantıyı kimseyle paylaşmayın.",
  }),

  passwordChanged: (m, device, time, how) => ({
    to: m.email,
    subject: `${BRAND_NAME} hesap şifreniz değiştirildi`,
    preheader: "Hesap şifreniz değiştirildi. Bu siz değilseniz hemen işlem yapın.",
    eyebrow: "Güvenlik bildirimi",
    title: "Şifreniz değiştirildi",
    paragraphs: [hi(m), how === "reset" ? "Hesabınızın şifresi, e-postanıza gönderilen sıfırlama bağlantısıyla yenilendi." : "Hesabınızın şifresi hesap ayarlarından değiştirildi.", "Güvenliğiniz için diğer cihazlardaki oturumlar kapatıldı."],
    details: [["Cihaz", device], ["Zaman", `${time} (TSİ)`]],
    notice: "Bu değişikliği siz yapmadıysanız hemen şifre sıfırlayın ve bize bu adresten yazın.",
    button: { label: "Şifremi sıfırla", url: `${site()}/sifremi-unuttum` },
  }),

  deleted: (m) => ({
    to: m.email,
    subject: `${BRAND_NAME} hesabınız silindi`,
    preheader: "Hesabınız ve hesap bilgileriniz silindi.",
    eyebrow: "Hesap",
    title: "Hesabınız silindi",
    paragraphs: [hi(m), `${BRAND_NAME} hesabınız isteğiniz üzerine silindi. Bekleyen başvurularınız kaldırıldı; yayındaki takımınız varsa iletişim bilgileriniz takım kaydından çıkarıldı.`, "Bizi tercih ettiğiniz için teşekkür ederiz. Dilediğiniz zaman yeniden hesap açabilirsiniz."],
    notice: "Bu işlemi siz yapmadıysanız bize hemen bu adresten yazın.",
  }),

  newsletterConfirm: (email, url) => ({
    to: email,
    subject: `${BRAND_NAME} bülten aboneliğinizi onaylayın`,
    preheader: "Tek tıkla aboneliğinizi onaylayın.",
    eyebrow: "Bülten",
    title: "Aboneliğinizi onaylayın",
    paragraphs: [`${BRAND_NAME} turnuva duyuruları, sonuçlar ve haberler için bu adresle bülten aboneliği istendi.`, "Aboneliğinizi başlatmak için aşağıdaki düğmeye tıklayın."],
    button: { label: "Aboneliği onayla", url },
    notice: "Bu isteği siz yapmadıysanız e-postayı yok sayın; abone olmazsınız ve size başka e-posta gelmez.",
  }),

  newsletter: (email, subject, body, unsubscribeUrl) => ({
    to: email, subject,
    preheader: String(body).split(/\n/)[0].slice(0, 120),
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
    eyebrow: "Takım başvurusu",
    title: approved ? "Takımınız yayında" : "Başvurunuz onaylanmadı",
    paragraphs: approved
      ? [`Merhaba ${name || ""},`.replace(" ,", ","), `${teamName} takım başvurunuz incelendi ve onaylandı. Takımınız artık ${BRAND_NAME} sitesinde yayında.`, "Turnuva duyuruları ve kayıt tarihleri için hesabınızı ve duyurularımızı takip edin."]
      : [`Merhaba ${name || ""},`.replace(" ,", ","), `${teamName} takım başvurunuz incelendi ve şu an için onaylanmadı.`, "Bilgilerinizi güncelleyip yeniden başvurabilir, sorularınız için bize bu adresten yazabilirsiniz."],
    details: [["Takım", teamName], ["Durum", approved ? "Onaylandı" : "Onaylanmadı"]],
    button: { label: approved ? "Takım sayfasını gör" : "Hesabıma git", url },
  }),
};
