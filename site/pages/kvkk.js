import LegalPage, { Ph } from '../components/Legal'
import { contentFor } from '../lib/api'

export default function Kvkk({ content }) {
  const c = content || {}
  return (
    <LegalPage legalKey="kvkk" title="KVKK aydınlatma metni" content={c} updated="27 Aralık 2026">
      <p>Bu metin, 6698 sayılı Kişisel Verilerin Korunması Kanunu (KVKK) 10. maddesi uyarınca, 4STAR internet sitesindeki başvuru formları aracılığıyla toplanan kişisel verilerin işlenmesi hakkında sizi bilgilendirmek için hazırlanmıştır.</p>

      <h2>1. Veri sorumlusu</h2>
      <p>Veri sorumlusu <Ph value={c.companyName}>ŞİRKET UNVANI</Ph>, adres: <Ph value={c.contactAddress}>ŞİRKET ADRESİ</Ph>, e-posta: <Ph value={c.contactEmail}>İLETİŞİM E-POSTASI</Ph> (bundan sonra &ldquo;4STAR&rdquo;).</p>

      <h2>2. Hangi verileri işliyoruz?</h2>
      <table>
        <thead><tr><th>Form</th><th>Veriler</th><th>Sitede görünür mü?</th></tr></thead>
        <tbody>
          <tr><td>Hesap (üyelik)</td><td>E-posta, görünen ad, şifrenin geri döndürülemeyen özeti (şifrenin kendisi saklanmaz); isteğe bağlı telefon, PUBG ID, Discord adı; son giriş zamanı</td><td>Hayır (görünen ad yalnız sana görünür)</td></tr>
          <tr><td>Takım kaydı — takım</td><td>Takım adı, kısaltma, logo, şehir, tanıtım yazısı, sosyal medya bağlantıları</td><td>Başvuru onaylanırsa evet</td></tr>
          <tr><td>Takım kaydı — kaptan</td><td>Ad soyad, telefon, e-posta, Discord kullanıcı adı</td><td>Hayır</td></tr>
          <tr><td>Takım kaydı — oyuncular</td><td>Oyun içi ad, rol, isteğe bağlı fotoğraf</td><td>Başvuru onaylanırsa evet</td></tr>
          <tr><td>Takım kaydı — oyuncular</td><td>PUBG ID</td><td>Hayır</td></tr>
          <tr><td>Sponsor ve turnuva başvurusu</td><td>Ad soyad, e-posta, telefon, firma/kurum, unvan, web sitesi, bütçe aralığı, mesaj</td><td>Hayır</td></tr>
          <tr><td>İletişim formu</td><td>Ad soyad, e-posta, konu, mesaj (90 gün sonra silinir)</td><td>Hayır</td></tr>
          <tr><td>Gönderilen e-postalar</td><td>E-postanın türü, alıcı adresi, konu ve gönderim sonucu; e-postanın içeriği ve kodlar kaydedilmez (90 gün sonra silinir)</td><td>Hayır</td></tr>
          <tr><td>Tüm formlar</td><td>Onay zamanı ve metin sürümü; IP adresinizin sunucudaki gizli bir anahtarla alınmış, geri döndürülemeyen özeti (IP adresinin kendisi saklanmaz)</td><td>Hayır</td></tr>
        </tbody>
      </table>

      <h2>3. Hangi amaçlarla işliyoruz?</h2>
      <ul>
        <li>Hesabınızı oluşturmak, oturumunuzu açık tutmak ve başvurularınızın durumunu size göstermek,</li>
        <li>Başvurunuzu değerlendirmek ve sonucunu size bildirmek,</li>
        <li>Turnuvaları düzenlemek; takım ve oyuncu kimliğini (PUBG ID) turnuva kurallarına göre kontrol etmek,</li>
        <li>Onaylanan takımları sitede ve canlı yayın ekranlarında (takım adı, kısaltma, logo, oyuncu adları) tanıtmak,</li>
        <li>Sponsorluk ve turnuva düzenleme taleplerine teklif hazırlamak ve sizinle iletişim kurmak,</li>
        <li>İletişim formundan gelen mesajlara yanıt vermek; başvuru, hesap ve güvenlik e-postalarını göndermek ve gönderildiğini takip etmek,</li>
        <li>Formların kötüye kullanılmasını (sahte ve otomatik başvuru) önlemek.</li>
      </ul>

      <h2>4. Hukuki sebep</h2>
      <p>Verileriniz KVKK 5/2-c (bir sözleşmenin kurulması veya ifasıyla doğrudan ilgili olması: başvuru ve turnuva katılımı) ve 5/2-f (ilgili kişinin temel hak ve özgürlüklerine zarar vermemek kaydıyla veri sorumlusunun meşru menfaati: form güvenliği, organizasyon) hükümlerine dayanılarak, form aracılığıyla elektronik ortamda toplanır.</p>

      <h2>5. Kimlere aktarılır?</h2>
      <p>Verileriniz satılmaz ve pazarlama amacıyla üçüncü kişilerle paylaşılmaz. Sitenin barındırıldığı hizmet sağlayıcı (<Ph value={c.hostingProvider}>BARINDIRMA SAĞLAYICISI VE ÜLKESİ</Ph>) teknik olarak verilere erişebilir. Yasal zorunluluk hâlinde yetkili kamu kurumlarıyla paylaşılabilir. Onaylanan takımların herkese açık bilgileri (2. maddede &ldquo;evet&rdquo; olanlar) sitede ve canlı yayında herkes tarafından görülebilir.</p>

      <h2>6. Ne kadar süre saklanır?</h2>
      <p>Hesap bilgileri hesabınız açık kaldığı sürece saklanır; hesabınızı &ldquo;Hesabım&rdquo; sayfasından istediğiniz an silebilirsiniz. Başvuru verileri, başvurunun sonuçlanmasından itibaren <Ph value={c.retentionPeriod}>SAKLAMA SÜRESİ</Ph> boyunca saklanır, sonra silinir ya da anonim hâle getirilir. Takımın yayından kaldırılmasını istediğinizde herkese açık bilgiler sitede gizlenir.</p>

      <h2>7. Haklarınız</h2>
      <p>KVKK 11. maddesi uyarınca; verilerinizin işlenip işlenmediğini öğrenme, işlenmişse bilgi talep etme, amacına uygun kullanılıp kullanılmadığını öğrenme, aktarıldığı üçüncü kişileri bilme, eksik veya yanlış işlenmişse düzeltilmesini, KVKK 7. maddesindeki şartlar çerçevesinde silinmesini veya yok edilmesini isteme, bu işlemlerin aktarılan kişilere bildirilmesini isteme, otomatik sistemlerle analiz sonucu aleyhinize bir sonuç çıkmasına itiraz etme ve kanuna aykırı işleme nedeniyle zarara uğramanız hâlinde zararın giderilmesini talep etme haklarına sahipsiniz.</p>
      <p>Başvurularınızı <Ph value={c.contactEmail}>İLETİŞİM E-POSTASI</Ph> adresine ya da <Ph value={c.contactAddress}>ŞİRKET ADRESİ</Ph> adresine yazılı olarak iletebilirsiniz. Başvurunuz en geç 30 gün içinde ücretsiz olarak sonuçlandırılır.</p>
    </LegalPage>
  )
}

export async function getServerSideProps({ res }) {
  const c = await contentFor(res)
  return { props: { content: c.data?.content || null } }
}
