// Yapay zekâ gözlemci — ad eşleştirme (2026-12-15).
// OCR oyuncu adlarını hatalı okuyabilir ("SARP 7T7"); maçtaki adlar bilindiği
// için (en fazla ~100) okunan metin, bilinen adların en yakınına eşlenir.

export function normName(s) {
  return String(s || '')
    .toLocaleLowerCase('tr')
    .replace(/[ıİ]/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c')
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 40)
}

// OCR'ın sık karıştırdığı karakterleri aynı sınıfa indirger (yalnız karşılaştırma için).
const CONFUSE = { o: '0', i: '1', l: '1', z: '2', s: '5', b: '8', g: '9', q: '9', t: '7' }
const fold = (s) => s.split('').map((c) => CONFUSE[c] || c).join('')

export function levenshtein(a, b) {
  if (a === b) return 0
  const m = a.length, n = b.length
  if (!m) return n
  if (!n) return m
  let prev = new Array(n + 1)
  for (let j = 0; j <= n; j++) prev[j] = j
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[n]
}

export function similarity(a, b) {
  const A = fold(normName(a)), B = fold(normName(b))
  if (!A || !B) return 0
  return 1 - levenshtein(A, B) / Math.max(A.length, B.length)
}

// Yaklaşık alt dizi araması (Sellers): `needle` metnin herhangi bir yerinde en az
// kaç düzeltmeyle geçiyor; bitiş konumu da döner (vuran solda, vurulan sağda).
function approxFind(needle, hay) {
  const m = needle.length, n = hay.length
  if (!m || !n) return { dist: m, end: -1 }
  let prev = new Array(n + 1).fill(0)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (needle[i - 1] === hay[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  let best = Infinity, end = -1
  for (let j = 0; j <= n; j++) if (prev[j] < best) { best = prev[j]; end = j }
  return { dist: best, end }
}

// Aday listesi: maç kadrosu + öğrenilmiş/elle eşlenmiş adlar.
// aday = { name, key, teamId, playerId|null, source }
export function buildCandidates(match, aliases = {}) {
  const out = []
  const seen = new Set()
  const tagOf = new Map((match?.teams || []).map((t) => [t.id, normName(t.tag)]))
  for (const p of match?.players || []) {
    const key = normName(p.nickname)
    if (key.length < 2) continue
    out.push({ name: p.nickname, key, teamId: p.teamId, playerId: p.id, source: 'kadro', tag: tagOf.get(p.teamId) || '' })
    seen.add(key)
    // Oyun adı çoğu zaman takım etiketiyle başlar ("ULF Eren"). Etiketli hali de
    // aranır: kısa adlar ("Win", "Eren") tek harf hatasında tek başına tanınmaz,
    // etiketle uzayınca 1 harf hata payı kazanır.
    const tag = tagOf.get(p.teamId)
    if (tag && tag.length >= 2 && !key.startsWith(tag)) out.push({ name: p.nickname, key: tag + key, teamId: p.teamId, playerId: p.id, source: 'kadro', tag })
  }
  for (const [key, a] of Object.entries(aliases)) {
    if (!a?.teamId || key.length < 2) continue
    if (seen.has(key)) {
      // Kadrodaki aynı adın takımı farklı eşlenmişse elle eşleme kazanır.
      const i = out.findIndex((c) => c.key === key)
      if (i >= 0 && out[i].teamId !== a.teamId) out[i] = { ...out[i], teamId: a.teamId, playerId: a.playerId || null, source: 'elle' }
      continue
    }
    out.push({ name: a.name || key, key, teamId: a.teamId, playerId: a.playerId || null, source: a.source || 'öğrenildi', tag: tagOf.get(a.teamId) || '' })
  }
  return out
}

// Tek bir adı (alt kart gibi temiz bir satır) en yakın adaya eşler.
export function matchName(text, candidates, minScore = 0.72) {
  let best = null
  for (const c of candidates) {
    const s = similarity(text, c.key)
    if (!best || s > best.score) best = { ...c, score: s }
  }
  return best && best.score >= minScore ? best : null
}

// Vuruş satırı: "VURAN [silah] VURULAN". Bilinen adlar satırda aranır; en iyi
// iki örtüşmeyen eşleşme alınır, soldaki vuran. Bilinmeyen tarafın metni
// (sözcük aralığından) ayrıca döner ki panel "bu ad hangi takım?" diye sorabilsin.
const isJunkWord = (t) => normName(t).length === 0 || (t.length <= 3 && /[^A-Za-z0-9ÇĞİÖŞÜçğıöşü]/.test(t))

export function parseKillLine(lineText, words, candidates) {
  let hay = fold(normName(lineText))
  if (hay.length < 4) return null
  // Simgenin OCR çöpü ("Y™", "2%") komşu adın parçası sayılmasın: "Swash Y™" →
  // "swashy" başka takımın Swashy'sine birebir uyuyordu. Çöp sözcüklerin harfleri
  // eşleşmeyen bir işaretle değiştirilir (uzunluk aynı → konumlar bozulmaz).
  const ws = (words || []).filter((w) => w && typeof w.text === 'string' && normName(w.text).length)
  if (ws.length && ws.map((w) => fold(normName(w.text))).join('') === hay) {
    hay = ws.map((w) => (isJunkWord(w.text) ? '#'.repeat(normName(w.text).length) : fold(normName(w.text)))).join('')
  }
  const hits = []
  for (const c of candidates) {
    const needle = fold(c.key)
    if (needle.length < 3) continue
    const { dist, end } = approxFind(needle, hay)
    const score = 1 - dist / needle.length
    const allowed = needle.length <= 4 ? 0 : needle.length <= 8 ? 1 : 2
    if (dist <= allowed && score >= 0.75) hits.push({ ...c, needle, score, start: Math.max(0, end - needle.length), end })
  }
  hits.sort((a, b) => b.score - a.score || (b.end - b.start) - (a.end - a.start))
  // Takımlar arası benzer adlar (Ace/Acer, Sarp/SarpX, Soul/Soulless, "SARP 77"/
  // "SARP 777"): kısa ad uzun adın içinde birebir geçer ve yanlış takım seçilirdi
  // (stres testinde satırların %6-19'u). Çakışan adaylar, kapladıkları ortak metin
  // parçasına TAM benzerlikle yeniden karşılaştırılır (etiketli hali de); kazanan
  // açık farkla (≥0,1) öne çıkmazsa ve rakip başka takımdaysa o taraf belirsiz
  // sayılır → takım tahmin edilmez, "Tanınmayan adlar"da sorulur.
  const chosen = []
  const taken = []
  const overlaps = (a, b) => !(a.end <= b.start || a.start >= b.end)
  for (const h of hits) {
    if (taken.some((t) => overlaps(h, t))) continue
    const group = hits.filter((r) => r === h || overlaps(r, h))
    const u0 = Math.min(...group.map((g) => g.start)), u1 = Math.max(...group.map((g) => g.end))
    const seg = hay.slice(u0, u1)
    // Rakipler: eşik altında kalmış olsa da bu parçaya 1 harf farkla uyan başka
    // takımın adayları da ("Aii" okununca kısa "Ali" tam tutar, "Alii" hiç aday olmaz).
    const near = hay.slice(Math.max(0, u0 - 1), u1 + 3)
    for (const c of candidates) {
      if (group.some((g) => g.teamId === c.teamId && g.key === c.key)) continue
      const nd = fold(c.key)
      if (nd.length < 3) continue
      if (approxFind(nd, near).dist <= (nd.length >= 5 ? 2 : 1)) group.push({ ...c, needle: nd, score: 0, start: u0, end: u1 })
    }
    // Ad tek başına (P) ve önündeki takım etiketiyle birlikte (T) karşılaştırılır.
    const sim = (a, b) => 1 - levenshtein(a, b) / Math.max(a.length, b.length, 1)
    const byTeam = new Map()
    for (const g of group) {
      const k = fold(g.key)
      const t = g.tag ? fold(g.tag) : ''
      const bare = t && k.startsWith(t) ? k.slice(t.length) : k
      const P = Math.max(sim(seg, bare), t && seg.startsWith(t) ? sim(seg.slice(t.length), bare) : -1)
      const T = t ? Math.max(sim(hay.slice(Math.max(0, u0 - t.length), u1), t + bare), sim(seg, t + bare)) : null
      const cur = byTeam.get(g.teamId)
      const S = Math.max(P, T ?? -1)
      if (!cur || S > cur.S) byTeam.set(g.teamId, { g, P, T, S })
    }
    const ranked = [...byTeam.values()].sort((a, b) => b.S - a.S || b.g.score - a.g.score)
    const top = ranked[0]
    // Belirsiz: başka takımın adayı yakınsa (<0,1) ya da adda VEYA etikette ondan iyiyse
    // ("S2G Aii": adda Ali, etikette Alii önde → karar verilmez).
    const amb = ranked.slice(1).some((r) => r.S >= 0.6 && (top.S - r.S < 0.1 || r.P > top.P + 0.001 || (r.T !== null && top.T !== null && r.T > top.T + 0.001)))
    const best = top.g.score > 0 ? top.g : hits.find((x) => x.teamId === top.g.teamId && overlaps(x, h)) || null
    taken.push({ start: u0, end: u1 })
    chosen.push(amb || !best ? { ambiguous: true, start: u0, end: u1 } : { ...best })
    if (chosen.length === 2) break
  }
  chosen.sort((a, b) => a.start - b.start)
  if (chosen.some((c) => c.ambiguous)) {
    // Belirsiz tarafı boş bırak; diğer taraf tanındıysa yalnız o döner.
    const split = splitBySeparator(words)
    if (!split) return null
    const sure = chosen.filter((c) => !c.ambiguous)
    const pick = (sideText) => sure.find((c) => approxFind(fold(c.key), fold(normName(sideText))).dist <= 1) || null
    return { killer: pick(split.left), victim: pick(split.right), killerText: split.left, victimText: split.right, wordConf: split.wordConf, confidence: 0, ambiguous: true }
  }

  const split = splitBySeparator(words)
  if (chosen.length === 2) {
    return { killer: chosen[0], victim: chosen[1], killerText: chosen[0].name, victimText: chosen[1].name, confidence: Math.min(chosen[0].score, chosen[1].score) }
  }
  if (!split) return null
  // Tek ad tanındı ya da hiçbiri: tarafları sözcük aralığından ayır.
  const pick = (sideText) => chosen.find((c) => approxFind(fold(c.key), fold(normName(sideText))).dist <= 1) || null
  const killer = pick(split.left)
  const victim = pick(split.right)
  return { killer, victim, killerText: split.left, victimText: split.right, wordConf: split.wordConf, confidence: killer && victim ? Math.min(killer.score, victim.score) : 0 }
}

// Sözcükleri x konumuna göre dizip en büyük boşluktan (silah simgesi) ikiye böler.
// Simge çoğu zaman harf olmayan çöp bir sözcük olarak okunur; o da ayırıcı sayılır.
export function splitBySeparator(words) {
  const ws = (words || []).filter((w) => w.text && w.text.trim()).sort((a, b) => a.bbox.x0 - b.bbox.x0)
  if (ws.length < 2) return null
  const isJunk = (t) => normName(t).length === 0 || (t.length <= 3 && /[^A-Za-z0-9ÇĞİÖŞÜçğıöşü]/.test(t))
  let sepIdx = ws.findIndex((w, i) => i > 0 && i < ws.length - 1 && isJunk(w.text))
  let left, right
  if (sepIdx > 0) {
    left = ws.slice(0, sepIdx); right = ws.slice(sepIdx + 1)
  } else {
    let best = -1, at = -1
    for (let i = 1; i < ws.length; i++) {
      const gap = ws[i].bbox.x0 - ws[i - 1].bbox.x1
      if (gap > best) { best = gap; at = i }
    }
    const h = ws[0].bbox.y1 - ws[0].bbox.y0
    if (best < h * 0.8) return null
    left = ws.slice(0, at); right = ws.slice(at)
  }
  const clean = (arr) => arr.filter((w) => !isJunk(w.text)).map((w) => w.text).join(' ').trim()
  const l = clean(left), r = clean(right)
  if (!l || !r) return null
  // Tarafın en düşük sözcük güveni: satır güveni silah simgesi/çöp yüzünden düşük
  // çıkar (gerçek satır ~%53), adların kendisi ise net okunur (%80+). Gürültüde
  // sözcük güvenleri de düşüktür (%2-48).
  const minConf = (arr) => {
    const c = arr.filter((w) => !isJunk(w.text)).map((w) => (typeof w.confidence === 'number' ? w.confidence : 0))
    return c.length ? Math.min(...c) : 0
  }
  return { left: l, right: r, wordConf: Math.min(minConf(left), minConf(right)) }
}

// Diğer dil/oyun sürümleri için de genişletilebilir anahtar kelimeler.
const FINISH_PHRASES = ['macsonaerdi', 'matchfinished', 'macbitti']
export function isMatchFinishedText(text) {
  const t = fold(normName(text))
  if (t.length < 6) return false
  return FINISH_PHRASES.some((p) => {
    const { dist } = approxFind(fold(p), t)
    return dist <= Math.max(1, Math.floor(p.length * 0.2))
  })
}

// Alt karttaki takım etiketi: "Team2" → 2
export function slotFromLabel(text) {
  const m = String(text || '').replace(/\s+/g, '').match(/te[a@]m([0-9lI|!\]?oO]{1,2})/i)
  if (!m) return null
  // Grupta gerçek rakam varsa yalnız rakamlar alınır ("Team?2" → 2, 22 değil);
  // yoksa OCR'ın karıştırdığı işaretler rakama çevrilir (l ] ! | → 1, ? → 2, o → 0).
  const g = /\d/.test(m[1]) ? m[1].replace(/\D/g, '') : m[1].replace(/[lI|!\]]/g, '1').replace(/\?/g, '2').replace(/[oO]/g, '0')
  return Number(g) || null
}

export function parseIntSafe(text) {
  const m = String(text || '').replace(/[oO]/g, '0').replace(/[lI|]/g, '1').match(/\d{1,3}/)
  return m ? Number(m[0]) : null
}
