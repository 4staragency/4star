import LegalPage, { Ph } from '../components/Legal'
import { contentFor } from '../lib/api'

// Analiz çerezleri yalnız panelde Google Analytics ölçüm kimliği girildiyse ve ziyaretçi onay verirse kullanılır.
export default function Cookies({ content }) {
  const c = content || {}
  const ga = !!c.gaMeasurementId
  return (
    <LegalPage legalKey="cerez" title="Çerez politikası" content={c} updated="27 Aralık 2026">
      {ga ? (
        <p>4STAR sitesi çalışması için bir zorunlu çerez kullanır. Ziyaret istatistikleri için Google Analytics çerezleri ise <b>yalnız onay verirseniz</b> yüklenir. Reklam çerezi kullanılmaz.</p>
      ) : (
        <p>4STAR sitesi yalnız tek bir zorunlu çerez kullanır. Ziyaretçi takibi, reklam ya da analiz çerezi ve aracı bulunmaz.</p>
      )}
      <h2>Kullanılan çerezler</h2>
      <table>
        <thead><tr><th>Ad</th><th>Amaç</th><th>Süre</th><th>Tür</th></tr></thead>
        <tbody>
          <tr><td>wos_uye</td><td>Giriş yaptığınızda oturumunuzu açık tutar. Yalnız giriş yapınca oluşur, çıkış yapınca silinir. İçinde kişisel bilgi yoktur; rastgele bir anahtardır.</td><td>30 gün</td><td>Zorunlu</td></tr>
          <tr><td>wos_cihaz</td><td>E-posta koduyla doğruladığınız cihazı hatırlar; bu cihazdan girişte yeniden kod istenmez. Hesabınızı e-posta koduyla doğruladığınızda oluşur; girişte “Bu cihazı hatırla” işaretini kaldırırsanız oluşmaz. İçinde kişisel bilgi yoktur; rastgele bir anahtardır. Şifrenizi değiştirdiğinizde diğer cihazlardaki anahtarlar geçersiz olur.</td><td>180 gün</td><td>Zorunlu</td></tr>
          {ga ? <tr><td>_ga, _ga_*</td><td>Google Analytics: sayfa görüntüleme sayısı, ziyaret süresi, cihaz türü gibi toplu istatistikler. IP adresi kısaltılarak işlenir. Google Ireland Ltd. tarafından sağlanır; veriler yurt dışındaki sunucularda işlenebilir.</td><td>En çok 2 yıl</td><td>Analiz (onaylı)</td></tr> : null}
        </tbody>
      </table>
      <h2>Tarayıcıda saklanan bilgi</h2>
      <p>Çerez tercihiniz tekrar sorulmaması için tarayıcınızın yerel depolama alanında <b>4star-cerez</b> adıyla saklanır.{ga ? ' Tercihinizi her zaman sayfanın alt kısmındaki Çerez tercihleri bağlantısından değiştirebilirsiniz; reddettiğinizde analiz çerezleri silinir.' : ''}</p>
      <p>Zorunlu çerez hizmetin çalışması için gerekli olduğundan ayrıca onay istenmez. Tarayıcınızdan silerseniz yalnız oturumunuz kapanır.</p>
      <h2>Gömülü yayınlar</h2>
      <p>Turnuva sayfalarında canlı yayın oynatıcısı (YouTube, Twitch ya da Kick) yer alabilir. Oynatıcı bu hizmetlerin sunucularından yüklenir ve kendi çerezlerini kullanabilir; bu çerezler ilgili hizmetin politikasına tabidir.</p>
      <h2>Sunucu kayıtları</h2>
      <p>Her web sitesinde olduğu gibi, sitenin güvenli çalışması için sunucu bazı teknik bilgileri (istek zamanı, istenen sayfa, hata kayıtları) kısa süreli tutabilir. Bu kayıtlar ziyaretçi profili çıkarmak için kullanılmaz.</p>
      <h2>Dış bağlantılar</h2>
      <p>Takım ve sponsor sayfalarındaki sosyal medya, Discord ve web sitesi bağlantıları sizi başka sitelere götürür. Bu sitelerin kendi çerez ve gizlilik kuralları geçerlidir.</p>
      <h2>Değişiklikler</h2>
      <p>Yeni bir çerez eklenirse bu sayfa güncellenir ve gerekiyorsa onayınız istenir. Sorularınız için: <Ph value={c.contactEmail}>İLETİŞİM E-POSTASI</Ph>.</p>
    </LegalPage>
  )
}

export async function getServerSideProps({ res }) {
  const c = await contentFor(res)
  return { props: { content: c.data?.content || null } }
}
