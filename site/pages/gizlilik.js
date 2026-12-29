import Link from 'next/link'
import LegalPage, { Ph } from '../components/Legal'
import { contentFor } from '../lib/api'

export default function Privacy({ content }) {
  const c = content || {}
  return (
    <LegalPage legalKey="gizlilik" title="Gizlilik politikası" content={c} updated="27 Aralık 2026">
      <p>4STAR (<Ph value={c.companyName}>ŞİRKET UNVANI</Ph>) olarak gizliliğinize önem veriyoruz. Bu politika sitemizi kullanırken hangi bilgilerin toplandığını ve nasıl korunduğunu özetler. Ayrıntılı bilgi için <Link href="/kvkk">KVKK aydınlatma metnini</Link> okuyun.</p>

      <h2>Hesap</h2>
      <p>Siteyi gezmek için hesap gerekmez. Takım kaydı için hesap açarsınız: e-posta, görünen ad ve şifre istenir. Şifreniz geri döndürülemeyen biçimde özetlenerek saklanır; ekibimiz dahil kimse şifrenizi göremez. Hesabınızı &ldquo;Hesabım&rdquo; sayfasından istediğiniz an silebilirsiniz. Sponsor ve turnuva başvuruları hesapsız yapılır.</p>

      <h2>E-postalar ve bülten</h2>
      <p>&ldquo;Şifremi unuttum&rdquo; dediğinizde hesabınızın e-posta adresine bir saat geçerli, tek kullanımlık bir bağlantı gönderilir. Bültene abone olursanız e-posta adresiniz yalnız turnuva duyuruları, sonuçlar ve haberler için kullanılır; abonelik e-postadaki onay bağlantısına tıkladığınızda başlar ve her bültendeki bağlantıyla istediğiniz an ayrılabilirsiniz. Adresiniz üçüncü kişilerle paylaşılmaz ya da satılmaz. E-postalar bir e-posta gönderim hizmeti aracılığıyla iletilir.</p>

      <h2>Neyi gizli tutuyoruz?</h2>
      <p>Kaptan ve başvuru sahiplerinin telefonu, e-postası ve Discord adı ile oyuncuların PUBG ID&apos;leri sitede hiçbir zaman gösterilmez; yalnız yetkili 4STAR ekibi görür. Sitede yalnız onaylanan takımın adı, kısaltması, logosu, şehri, tanıtımı, sosyal medya bağlantıları ve oyuncuların oyun içi adı, rolü ve fotoğrafı görünür.</p>

      <h2>Güvenlik</h2>
      <ul>
        <li>Yüklenen görseller dosya türü ve güvenlik taramasından geçer; yalnız PNG, JPG ve WEBP kabul edilir.</li>
        <li>Formlar otomatik ve sahte başvurulara karşı korunur; aynı bağlantıdan kısa sürede çok sayıda başvuru kabul edilmez.</li>
        <li>IP adresiniz saklanmaz; yalnız kötüye kullanımı ayırt etmek için gizli bir anahtarla alınmış, geri döndürülemeyen bir özeti tutulur.</li>
        <li>Başvuru bilgilerine yalnız şirket sahibi ve yönetici yetkisindeki ekip erişebilir; yapılan her değişiklik kayıt altına alınır.</li>
      </ul>

      <h2>Çerezler</h2>
      <p>Site giriş yaptığınızda oturumunuzu açık tutan zorunlu bir çerez kullanır; reklam çerezi yoktur. Ziyaret istatistikleri için analiz çerezi kullanılıyorsa bu yalnız onayınızla yüklenir. Ayrıntı: <Link href="/cerez">Çerez politikası</Link>.</p>

      <h2>İletişim</h2>
      <p>Gizlilikle ilgili sorularınız için: <Ph value={c.contactEmail}>İLETİŞİM E-POSTASI</Ph>.</p>
    </LegalPage>
  )
}

export async function getServerSideProps({ res }) {
  const c = await contentFor(res)
  return { props: { content: c.data?.content || null } }
}
