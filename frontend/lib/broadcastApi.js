import axios from 'axios'

const API_URL = (typeof window !== 'undefined' && window.__APP_API_URL) || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5100'

// OBS overlay sayfaları (/broadcast/*) için AYRI, kimliksiz axios istemcisi.
// lib/api.js'deki paylaşılan `api` instance'ı BİLİNÇLİ OLARAK kullanılmaz —
// o instance 401 aldığında window.location.href = '/auth/login' yapıyor
// (site içi korumalı sayfalar için doğru davranış). Overlay sayfaları
// giriş YAPMAZ, salt-okunur token ile çalışır; token eksik/geçersiz/süresi
// dolmuşsa sayfa sessizce "veri yok" durumuna düşmeli, OBS Browser Source
// asla login ekranına atılmamalı (PDF Faz 20/29 kuralı — "OBS overlayleri
// login ekranına düşmemeli").
const broadcastApi = axios.create({
  baseURL: `${API_URL}/api`,
  withCredentials: false,
})

export default broadcastApi
