// Her Jest worker'ında test dosyaları require edilmeden ÖNCE çalışır — .env.test'i
// yükler ki lib/prisma.js, lib/crypto.js, middleware/auth.js test DB/anahtarlarını kullansın.
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env.test") });

// Tek bir Jest process'inde giderek artan sayıda *.integration.test.js dosyası
// aynı sunucuya (tests/testServer.js) çok sayıda keep-alive HTTP isteği
// atıyor — Node'un varsayılan 10 listener eşiği (http.globalAgent'ın açtığı
// her yeni Socket'e uygulanır) aşılınca zararsız ama gürültülü bir
// MaxListenersExceededWarning basıyor. Fonksiyonel bir etkisi yok, sadece
// eşiği yükseltiyoruz — globalAgent'ın kendisine değil, bundan sonra
// oluşturulacak TÜM EventEmitter'ların (yeni Socket'ler dahil) varsayılanına.
// AŞAMA 3-5 (e-posta bildirim sistemi): yeni entegrasyon test dosyaları
// eklendikçe eşik tekrar aşılmaya başladı — 30'dan 60'a, RIVA testleriyle
// (Faz R-C) 60'tan 100'e yükseltildi.
require("events").defaultMaxListeners = 100;
