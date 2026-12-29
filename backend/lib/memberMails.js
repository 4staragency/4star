// 4STAR üyelik e-postalarının içerikleri (2026-12-29). Görünüm lib/mailer.js şablonundadır;
// burada yalnız konu, başlık, metin ve bilgi satırları tanımlanır.
const { BRAND_NAME } = require("./brand");

const site = () => require("./mailer").siteUrl();
const hi = (m) => `Merhaba ${m.displayName},`;
const fmt = (d) => new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "long", timeStyle: "short" }).format(new Date(d));
const maskEmail = (e) => { const [u, d] = String(e).split("@"); return `${u.slice(0, 2)}${"•".repeat(Math.max(2, Math.min(6, u.length - 2)))}@${d}`; };

const mails = {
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

  // ── Başvurular (2026-12-29) ──────────────────────────────────────────────
  teamReceived: (to, name, teamName) => ({
    to,
    subject: `${teamName} takım başvurunuz alındı`,
    preheader: "Başvurunuz inceleme sırasına alındı. Sonucu e-postayla ve hesabınızdan öğrenebilirsiniz.",
    icon: "takim",
    eyebrow: "Takım başvurusu",
    title: "Başvurunuz alındı",
    lead: `${teamName} takım başvurunuz bize ulaştı ve inceleme sırasına alındı.`,
    paragraphs: [`Merhaba ${name || ""},`.replace(" ,", ","), "Ekibimiz başvurunuzu inceledikten sonra sonucu size e-postayla bildirecek. Başvurunuzun durumunu dilediğiniz zaman hesabınızdan da görebilirsiniz."],
    details: [["Takım", teamName], ["Durum", "İnceleniyor"]],
    button: { label: "Başvurumu takip et", url: `${site()}/hesabim` },
  }),

  appReceived: (a) => ({
    to: a.contactEmail,
    subject: a.type === "SPONSOR" ? `${BRAND_NAME} sponsorluk başvurunuz alındı` : `${BRAND_NAME} turnuva düzenleme başvurunuz alındı`,
    preheader: "Başvurunuz bize ulaştı. Ekibimiz en kısa sürede sizinle iletişime geçecek.",
    icon: "basvuru",
    eyebrow: a.type === "SPONSOR" ? "Sponsorluk başvurusu" : "Turnuva düzenleme başvurusu",
    title: "Başvurunuz alındı",
    lead: "İlginiz için teşekkür ederiz. Başvurunuz bize ulaştı ve inceleme sırasına alındı.",
    paragraphs: [`Merhaba ${a.contactName},`, "Ekibimiz başvurunuzu inceleyip en kısa sürede bu e-posta adresi üzerinden sizinle iletişime geçecek. Eklemek istediğiniz bir bilgi olursa bu e-postayı yanıtlamanız yeterli."],
    details: [[a.type === "SPONSOR" ? "Firma" : "Turnuva", a.title], ["Başvuru tarihi", fmt(a.createdAt)], ["Durum", "Alındı"]],
  }),

  appStatus: (a) => {
    const S = { IN_REVIEW: ["İnceleniyor", "Başvurunuz incelemeye alındı", "Başvurunuz ekibimiz tarafından inceleniyor. Değerlendirme tamamlanınca size tekrar yazacağız."], ACCEPTED: ["Kabul edildi", "Başvurunuz kabul edildi", "Başvurunuz olumlu değerlendirildi. Ekibimiz ayrıntılar ve sonraki adımlar için sizinle bu e-posta adresi üzerinden iletişime geçecek."], REJECTED: ["Olumsuz", "Başvurunuz hakkında", "Başvurunuzu dikkatle inceledik; ancak şu an için olumlu dönüş yapamıyoruz. İlginiz için teşekkür eder, ileride yeniden başvurmanızdan memnuniyet duyarız."] }[a.status];
    if (!S) return null;
    return {
      to: a.contactEmail,
      subject: `${a.title} — ${S[1]}`,
      preheader: S[2].slice(0, 110),
      icon: "basvuru",
      eyebrow: a.type === "SPONSOR" ? "Sponsorluk başvurusu" : "Turnuva düzenleme başvurusu",
      title: S[1],
      lead: S[2],
      paragraphs: [`Merhaba ${a.contactName},`, "Sorularınız için bu e-postayı yanıtlayabilirsiniz."],
      details: [[a.type === "SPONSOR" ? "Firma" : "Turnuva", a.title], ["Durum", S[0]]],
    };
  },

  adminNewApplication: (to, kindLabel, title, rows, panelUrl) => ({
    to,
    subject: `Yeni ${kindLabel}: ${title}`,
    preheader: `Sitede yeni bir ${kindLabel} var. Panelden inceleyebilirsiniz.`,
    icon: "yenibasvuru",
    eyebrow: "Yönetici bildirimi",
    title: `Yeni ${kindLabel}`,
    lead: "Sitede yeni bir başvuru yapıldı. Ayrıntılar aşağıda.",
    details: rows,
    button: { label: "Panelde incele", url: panelUrl },
    footer: "Bu bildirim yalnız 4STAR yöneticilerine gönderilir.",
  }),

  // ── İletişim formu ──────────────────────────────────────────────────────
  contactToAdmin: (to, msg, panelUrl) => ({
    to,
    replyTo: `"${msg.name.replace(/"/g, "")}" <${msg.email}>`,
    subject: `İletişim formu: ${msg.subject}`,
    preheader: `${msg.name} sitedeki iletişim formundan yazdı.`,
    icon: "iletisim",
    eyebrow: "Yönetici bildirimi",
    title: "Yeni iletişim mesajı",
    lead: "Bu e-postayı yanıtladığınızda yanıtınız doğrudan gönderene gider.",
    details: [["Gönderen", msg.name], ["E-posta", msg.email], ["Konu", msg.subject], ["Tarih", fmt(msg.createdAt)]],
    after: [msg.message],
    button: { label: "Panelde gör", url: panelUrl },
    footer: "Bu bildirim yalnız 4STAR yöneticilerine gönderilir.",
  }),

  contactReceived: (msg) => ({
    to: msg.email,
    subject: `${BRAND_NAME} — mesajınız alındı`,
    preheader: "Mesajınız bize ulaştı. En kısa sürede yanıt vereceğiz.",
    icon: "iletisim",
    eyebrow: "İletişim",
    title: "Mesajınız alındı",
    lead: "Bize yazdığınız için teşekkür ederiz. Mesajınız ekibimize ulaştı.",
    paragraphs: [`Merhaba ${msg.name},`, "En kısa sürede bu e-posta adresi üzerinden size dönüş yapacağız. Eklemek istediğiniz bir şey olursa bu e-postayı yanıtlayabilirsiniz."],
    details: [["Konu", msg.subject], ["Tarih", fmt(msg.createdAt)]],
  }),

  // ── E-posta adresi değiştirme ────────────────────────────────────────────
  emailChangeCode: (m, newEmail, code, minutes) => ({
    to: newEmail,
    subject: `${code} — ${BRAND_NAME} yeni e-posta adresinizi doğrulayın`,
    preheader: `Yeni e-posta adresiniz için doğrulama kodu: ${code}`,
    icon: "eposta",
    eyebrow: "E-posta değişikliği",
    title: "Yeni adresinizi doğrulayın",
    lead: "Hesabınızın e-posta adresini bu adresle değiştirmek istediniz.",
    paragraphs: [hi(m), "Değişikliği tamamlamak için aşağıdaki kodu hesap sayfanızdaki doğrulama alanına yazın."],
    code, codeNote: `Kod ${minutes} dakika geçerlidir.`,
    notice: "Bu isteği siz yapmadıysanız bu e-postayı yok sayın; hiçbir şey değişmez.",
  }),

  emailChanged: (oldEmail, m, newEmail, time) => ({
    to: oldEmail,
    subject: `${BRAND_NAME} hesabınızın e-posta adresi değiştirildi`,
    preheader: "Hesabınızın e-posta adresi değiştirildi. Bu siz değilseniz hemen bize yazın.",
    icon: "eposta",
    eyebrow: "Güvenlik bildirimi",
    title: "E-posta adresiniz değiştirildi",
    lead: "Hesabınızın e-posta adresi değiştirildi. Bundan sonraki e-postalar yeni adrese gidecek.",
    paragraphs: [hi(m)],
    details: [["Eski adres", oldEmail], ["Yeni adres", maskEmail(newEmail)], ["Tarih", `${time} (TSİ)`]],
    notice: "Bu değişikliği siz yapmadıysanız bu e-postayı yanıtlayarak bize hemen haber verin.",
  }),

  // ── Yönetim paneli ───────────────────────────────────────────────────────
  adminLoginCode: (u, code, minutes, device, time) => ({
    to: u.email,
    subject: `${code} — ${BRAND_NAME} yönetim paneli giriş kodu`,
    preheader: `Panel giriş kodunuz: ${code}. Bu giriş siz değilseniz şifrenizi hemen değiştirin.`,
    icon: "panel",
    eyebrow: "Yönetim paneli",
    title: "Panel giriş kodunuz",
    lead: "Yönetim paneline giriş yapılıyor. Girişi tamamlamak için kodu panel giriş ekranına yazın.",
    paragraphs: [`Merhaba ${u.username},`],
    code, codeNote: `Kod ${minutes} dakika geçerlidir.`,
    details: [["Cihaz", device], ["Tarih", `${time} (TSİ)`]],
    notice: "Bu girişi siz yapmıyorsanız birisi panel şifrenizi biliyor demektir. Şifrenizi hemen değiştirin; kod olmadan panele giriş yapılamaz.",
  }),

  adminNewDevice: (u, device, time) => ({
    to: u.email,
    subject: `${BRAND_NAME} yönetim paneline yeni bir cihazdan giriş yapıldı`,
    preheader: `${device} ile ${time} tarihinde panele giriş yapıldı.`,
    icon: "panel",
    eyebrow: "Yönetim paneli güvenliği",
    title: "Panele yeni cihazdan giriş",
    lead: "Yönetim paneline daha önce kullanılmamış bir cihazdan giriş yapıldı.",
    paragraphs: [`Merhaba ${u.username},`, "Giriş e-postanıza gönderilen kodla doğrulandı."],
    details: [["Hesap", u.username], ["Cihaz", device], ["Tarih", `${time} (TSİ)`]],
    notice: "Bu girişi siz yapmadıysanız panel şifrenizi hemen sıfırlayın ve diğer yöneticilere haber verin.",
  }),

  adminReset: (u, url, minutes) => ({
    to: u.email,
    subject: `${BRAND_NAME} yönetim paneli şifre sıfırlama`,
    preheader: `Panel şifrenizi sıfırlama bağlantısı ${minutes} dakika geçerlidir.`,
    icon: "sifirla",
    eyebrow: "Yönetim paneli",
    title: "Panel şifrenizi sıfırlayın",
    lead: "Yönetim paneli hesabınız için şifre sıfırlama istendi.",
    paragraphs: [`Merhaba ${u.username},`, `Aşağıdaki düğmeyle yeni şifrenizi belirleyin. Bağlantı ${minutes} dakika geçerlidir ve yalnız bir kez kullanılabilir.`],
    button: { label: "Yeni şifre belirle", url },
    notice: "Bu isteği siz yapmadıysanız bu e-postayı yok sayın; şifreniz değişmez. Bağlantıyı kimseyle paylaşmayın.",
  }),

  adminPasswordChanged: (u, device, time, how) => ({
    to: u.email,
    subject: `${BRAND_NAME} yönetim paneli şifreniz değiştirildi`,
    preheader: "Panel şifreniz değiştirildi. Bu siz değilseniz hemen işlem yapın.",
    icon: "sifre",
    eyebrow: "Yönetim paneli güvenliği",
    title: "Panel şifreniz değiştirildi",
    lead: how === "reset" ? "Panel şifreniz e-postanıza gönderilen bağlantıyla yenilendi." : "Panel şifreniz hesap ayarlarından değiştirildi.",
    paragraphs: [`Merhaba ${u.username},`, "Güvenliğiniz için diğer cihazlardaki panel oturumları kapatıldı ve hatırlanan cihazlar silindi."],
    details: [["Hesap", u.username], ["Cihaz", device], ["Tarih", `${time} (TSİ)`]],
    notice: "Bu değişikliği siz yapmadıysanız hemen panel şifresini sıfırlayın ve diğer yöneticilere haber verin.",
  }),

  adminSuspicious: (u, kind, rows) => {
    const K = {
      failed: ["Panele hatalı giriş denemeleri", "Hesabınıza kısa sürede çok sayıda hatalı giriş denemesi yapıldı.", "Bu denemeler siz değilseniz birisi panel şifrenizi tahmin etmeye çalışıyor olabilir. Şifreniz güçlüyse ve doğrulama uygulaması açıksa hesabınız güvende; yine de panel şifrenizi değiştirmenizi öneririz."],
      country: ["Panele yeni bir ülkeden giriş", "Hesabınıza daha önce görülmemiş bir ülkeden giriş yapıldı.", "Bu giriş siz değilseniz hemen panel şifrenizi değiştirin ve Güvenlik bölümünden diğer oturumları kapatın."],
      recovery: ["Kurtarma koduyla giriş yapıldı", "Hesabınıza bir kurtarma koduyla giriş yapıldı. Kullanılan kod artık geçersiz.", "Bu giriş siz değilseniz hemen panel şifrenizi değiştirin, diğer oturumları kapatın ve yeni kurtarma kodları oluşturun."],
    }[kind] || ["Güvenlik uyarısı", "", ""];
    return {
      to: u.email,
      subject: `${BRAND_NAME} yönetim paneli — ${K[0].toLocaleLowerCase("tr-TR")}`,
      preheader: K[1],
      icon: "panel",
      eyebrow: "Güvenlik uyarısı",
      title: K[0],
      lead: K[1],
      paragraphs: [`Merhaba ${u.username},`],
      details: rows,
      notice: K[2],
      button: { label: "Güvenlik ayarlarına git", url: `${require("./adminSecurity").panelUrl()}/?b=security` },
    };
  },

  admin2fa: (u, what, device, time) => {
    const W = {
      enabled: ["Doğrulama uygulaması açıldı", "Panel hesabınızda doğrulama uygulaması açıldı. Bundan sonra her girişte uygulamadaki kod istenecek."],
      disabled: ["Doğrulama uygulaması kapatıldı", "Panel hesabınızda doğrulama uygulaması kapatıldı. Girişte artık yalnız şifre ve yeni cihazda e-posta kodu istenecek."],
      recovery: ["Yeni kurtarma kodları oluşturuldu", "Panel hesabınız için yeni kurtarma kodları oluşturuldu. Eski kodların hiçbiri artık çalışmaz."],
    }[what];
    return {
      to: u.email,
      subject: `${BRAND_NAME} yönetim paneli — ${W[0].toLocaleLowerCase("tr-TR")}`,
      preheader: W[1],
      icon: "panel",
      eyebrow: "Yönetim paneli güvenliği",
      title: W[0],
      lead: W[1],
      paragraphs: [`Merhaba ${u.username},`],
      details: [["Hesap", u.username], ["Cihaz", device], ["Tarih", `${time} (TSİ)`]],
      notice: "Bu değişikliği siz yapmadıysanız hemen panel şifrenizi sıfırlayın ve diğer yöneticilere haber verin.",
    };
  },

  test: (to, by) => ({
    to,
    subject: `${BRAND_NAME} deneme e-postası`,
    preheader: "E-posta sistemi çalışıyor.",
    icon: "deneme",
    eyebrow: "Deneme",
    title: "E-posta sistemi çalışıyor",
    lead: "Bu e-posta, yönetim panelindeki deneme düğmesiyle gönderildi.",
    details: [["Gönderen yönetici", by], ["Tarih", fmt(new Date())]],
  }),
};

// Her e-postaya türünü ekle (gönderim kayıtlarında görünür)
for (const [k, fn] of Object.entries(mails)) mails[k] = (...a) => { const r = fn(...a); return r && !r.kind ? { ...r, kind: k } : r; };
module.exports = mails;
