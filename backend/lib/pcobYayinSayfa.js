// 2026-12-31 — 4STAR yayın ekranları: OBS'e "Tarayıcı kaynağı" olarak eklenen 1920x1080 şeffaf sayfalar.
// Ekranlar: tablo (canlı takım tablosu), akis (öldürme akışı), oyuncu (izlenen oyuncu kartı), hepsi.
// Sayfa her saniye aynı adresin /veri ucunu okur. Adresin sonuna ?ornek=1 eklenirse sunucuya hiç
// sormadan ÖRNEK (uydurma, yalnız yerleştirme denemesi için) veri gösterir ve köşede "ÖRNEK VERİ" yazar.
const EKRANLAR = ["tablo", "akis", "oyuncu", "hepsi"];

function page(ekran) {
  const show = (k) => ekran === "hepsi" || ekran === k;
  return `<!DOCTYPE html>
<html lang="tr"><head><meta charset="utf-8"><meta name="robots" content="noindex">
<title>4STAR yayın ekranı</title>
<style>
:root{--gold:#D4A22E;--gold2:#F2CD55;--gold3:#8A6414;--navy:#00287A;--blue:#1745B8;--bg:rgba(4,12,36,.90);--line:rgba(212,162,46,.35)}
*{box-sizing:border-box}
html,body{margin:0;width:1920px;height:1080px;overflow:hidden;background:transparent;font-family:"Bahnschrift","Segoe UI","Arial Narrow",Arial,sans-serif;color:#fff;-webkit-font-smoothing:antialiased}
.gizli{opacity:0!important;pointer-events:none}
.logo{flex:none;display:inline-flex;align-items:center;justify-content:center;border-radius:6px;background:linear-gradient(160deg,var(--blue),var(--navy));color:var(--gold2);font-weight:800;overflow:hidden;border:1px solid var(--line)}
.logo img{width:100%;height:100%;object-fit:contain}
/* Canlı tablo */
#tablo{position:absolute;right:28px;top:96px;width:392px;transition:opacity .4s}
.t-head{display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:linear-gradient(90deg,var(--gold3),var(--gold) 55%,var(--gold2));color:#0B1430;border-radius:10px 10px 0 0}
.t-head b{font-size:22px;letter-spacing:2px}
.t-head span{font-size:13px;font-weight:700;letter-spacing:1px}
.t-sub{display:flex;justify-content:space-between;padding:6px 14px;background:var(--navy);font-size:12px;letter-spacing:1.5px;color:#C9D6FF;font-weight:700}
.t-body{position:relative;background:var(--bg);border:1px solid var(--line);border-top:0;border-radius:0 0 10px 10px;overflow:hidden}
.row{position:absolute;left:0;right:0;display:flex;align-items:center;gap:9px;padding:0 12px;transition:top .6s cubic-bezier(.2,.8,.2,1),opacity .5s;border-bottom:1px solid rgba(255,255,255,.06)}
.row .rk{width:26px;font-size:16px;font-weight:800;color:var(--gold2);text-align:center}
.row .nm{flex:1;min-width:0;font-size:17px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:.5px}
.row .bars{display:flex;gap:3px}
.row .bars i{display:block;width:6px;height:20px;border-radius:2px;background:rgba(255,255,255,.12)}
.row .bars i.a{background:var(--gold2);box-shadow:0 0 6px rgba(242,205,85,.6)}
.row .bars i.k{background:#fff;opacity:.55}
.row .kl{width:34px;text-align:right;font-size:18px;font-weight:800}
.row.out{opacity:.38}
.row.out .nm{text-decoration:line-through;text-decoration-color:rgba(255,255,255,.35)}
.row.flash{animation:fl 1.2s}
@keyframes fl{0%{background:rgba(242,205,85,.45)}100%{background:transparent}}
/* Öldürme akışı */
#akis{position:absolute;left:28px;top:260px;width:560px;display:flex;flex-direction:column;gap:8px}
.ev{display:flex;align-items:center;gap:10px;padding:8px 14px;background:var(--bg);border:1px solid var(--line);border-left:4px solid var(--gold);border-radius:8px;font-size:18px;font-weight:700;animation:gir .45s cubic-bezier(.2,.8,.2,1);transition:opacity .5s,transform .5s}
.ev.knock{border-left-color:#fff}
.ev.cik{opacity:0;transform:translateX(-30px)}
.ev .who{display:flex;align-items:center;gap:7px;min-width:0}
.ev .who span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:170px}
.ev .tg{font-size:12px;color:var(--gold2);letter-spacing:1px}
.ev .act{flex:none;font-size:11px;letter-spacing:1.5px;padding:3px 7px;border-radius:4px;background:var(--gold);color:#0B1430;font-weight:800}
.ev.knock .act{background:#fff}
@keyframes gir{from{opacity:0;transform:translateX(-40px)}to{opacity:1;transform:none}}
/* İzlenen oyuncu */
#oyuncu{position:absolute;left:28px;bottom:36px;width:520px;background:var(--bg);border:1px solid var(--line);border-radius:12px;overflow:hidden;transition:opacity .4s}
.o-top{display:flex;align-items:center;gap:14px;padding:14px 16px 10px}
.o-top .tm{font-size:13px;letter-spacing:2px;color:var(--gold2);font-weight:800}
.o-top .pn{font-size:30px;font-weight:800;line-height:1.05;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:380px}
.o-hp{margin:0 16px 12px;height:8px;border-radius:4px;background:rgba(255,255,255,.12);overflow:hidden}
.o-hp i{display:block;height:100%;background:linear-gradient(90deg,var(--gold3),var(--gold2));transition:width .5s}
.o-hp.knocked i{background:#fff}
.o-st{display:grid;grid-template-columns:repeat(4,1fr);background:var(--navy)}
.o-st div{padding:9px 0;text-align:center;border-right:1px solid rgba(255,255,255,.08)}
.o-st div:last-child{border-right:0}
.o-st b{display:block;font-size:24px}
.o-st span{font-size:11px;letter-spacing:1.5px;color:#C9D6FF;font-weight:700}
.o-tag{position:absolute;top:14px;right:16px;font-size:11px;letter-spacing:2px;color:var(--gold);font-weight:800}
#ornek{position:absolute;right:28px;bottom:16px;font-size:13px;font-weight:800;letter-spacing:2px;color:#0B1430;background:var(--gold2);padding:4px 10px;border-radius:4px}
</style></head><body>
${show("tablo") ? `<div id="tablo" class="gizli"><div class="t-head"><b>4STAR</b><span>CANLI SIRALAMA</span></div><div class="t-sub"><span id="t-alive">—</span><span>ÖLDÜRME</span></div><div class="t-body" id="t-body"></div></div>` : ""}
${show("akis") ? `<div id="akis"></div>` : ""}
${show("oyuncu") ? `<div id="oyuncu" class="gizli"><span class="o-tag">İZLENEN OYUNCU</span><div class="o-top"><span class="logo" id="o-logo" style="width:64px;height:64px;font-size:20px"></span><div style="min-width:0"><div class="tm" id="o-team"></div><div class="pn" id="o-name"></div></div></div><div class="o-hp" id="o-hpw"><i id="o-hp"></i></div><div class="o-st"><div><b id="o-k">0</b><span>ÖLDÜRME</span></div><div><b id="o-d">0</b><span>HASAR</span></div><div><b id="o-a">0</b><span>ASİST</span></div><div><b id="o-n">0</b><span>BAYILTMA</span></div></div></div>` : ""}
<script>
(function(){
var ORNEK=/[?&]ornek=1/.test(location.search);
var $=function(id){return document.getElementById(id)};
function el(tag,cls,txt){var e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e}
function initials(s){s=String(s||"").replace(/[^A-Za-z0-9ÇĞİÖŞÜçğıöşü ]/g,"").trim();var m=s.match(/^[A-Za-z]+\\s*(\\d{1,3})$/);if(m)return m[1];var p=s.split(/\\s+/);return ((p[0]||"?")[0]+((p[1]||"")[0]||"")).toUpperCase()}
function logo(box,url,name){box.textContent="";if(url){var i=new Image();i.src=url;i.alt="";i.onerror=function(){box.textContent=initials(name)};box.appendChild(i)}else box.textContent=initials(name)}

// --- Canlı tablo ---
var rows={},lastKills={};
function tablo(d){
  var w=$("tablo");if(!w)return;
  if(!d.hasData||!d.teams.length){w.classList.add("gizli");return}
  w.classList.remove("gizli");
  $("t-alive").textContent="AYAKTA "+d.aliveTeams+" TAKIM · "+d.alivePlayers+" OYUNCU";
  var n=d.teams.length,h=n>22?30:n>18?34:38,body=$("t-body"),seen={};
  body.style.height=(n*h)+"px";
  d.teams.forEach(function(t,i){
    var r=rows[t.id];
    if(!r){r=el("div","row");r.innerHTML="";r._rk=el("span","rk");r._lg=el("span","logo");r._nm=el("span","nm");r._bars=el("span","bars");r._kl=el("span","kl");
      [r._rk,r._lg,r._nm,r._bars,r._kl].forEach(function(c){r.appendChild(c)});r.style.top=(n*h)+"px";body.appendChild(r);rows[t.id]=r;r._logo=null}
    seen[t.id]=1;r.style.height=h+"px";r.style.top=(i*h)+"px";
    r._lg.style.width=r._lg.style.height=(h-12)+"px";r._lg.style.fontSize=Math.round(h/3.2)+"px";
    if(r._logo!==t.logo+"|"+t.tag){r._logo=t.logo+"|"+t.tag;logo(r._lg,t.logo,t.name)}
    r._rk.textContent=i+1;r._nm.textContent=t.tag;r._kl.textContent=t.kills;
    var slots=Math.max(4,t.total);if(r._bars.children.length!==slots){r._bars.textContent="";for(var s=0;s<slots;s++)r._bars.appendChild(el("i"))}
    for(var s2=0;s2<slots;s2++)r._bars.children[s2].className=s2<t.alive?"a":s2<t.alive+t.knocked?"k":"";
    r.classList.toggle("out",t.eliminated);
    if(lastKills[t.id]!=null&&t.kills>lastKills[t.id]){r.classList.remove("flash");void r.offsetWidth;r.classList.add("flash")}
    lastKills[t.id]=t.kills;
  });
  Object.keys(rows).forEach(function(id){if(!seen[id]){rows[id].remove();delete rows[id];delete lastKills[id]}});
}

// --- Öldürme akışı ---
var seenEv=null,shown=[];
function akis(d){
  var w=$("akis");if(!w)return;
  var list=d.hasData?d.feed:[];
  if(seenEv===null){seenEv={};list.forEach(function(e){seenEv[e.id]=1});return} // ilk açılışta eski olaylar gösterilmez
  list.slice().reverse().forEach(function(e){
    if(seenEv[e.id])return;seenEv[e.id]=1;
    var row=el("div","ev"+(e.type==="knock"?" knock":""));
    function who(name,team,url){var b=el("span","who");var l=el("span","logo");l.style.width=l.style.height="28px";l.style.fontSize="11px";logo(l,url,team||name);b.appendChild(l);var t=el("span");t.textContent=name;b.appendChild(t);if(team)b.appendChild(el("span","tg",team));return b}
    if(e.causer)row.appendChild(who(e.causer,e.causerTeam,e.causerLogo));
    row.appendChild(el("span","act",e.type==="knock"?"BAYILTTI":e.causer?"ELEDİ":"ELENDİ"));
    row.appendChild(who(e.victim,e.victimTeam,e.victimLogo));
    w.insertBefore(row,w.firstChild);shown.push(row);
    setTimeout(function(){row.classList.add("cik");setTimeout(function(){row.remove()},500)},7000);
    while(w.children.length>5)w.lastChild.remove();
  });
}

// --- İzlenen oyuncu ---
var lastObs="";
function oyuncu(d){
  var w=$("oyuncu");if(!w)return;var o=d.hasData?d.observed:null;
  if(!o){w.classList.add("gizli");lastObs="";return}
  w.classList.remove("gizli");
  if(o.key!==lastObs){lastObs=o.key;logo($("o-logo"),o.team.logo,o.team.name);w.animate&&w.animate([{opacity:.2,transform:"translateY(14px)"},{opacity:1,transform:"none"}],{duration:420,easing:"ease-out"})}
  $("o-team").textContent=o.team.name.toUpperCase();$("o-name").textContent=o.name;
  $("o-hp").style.width=(o.state==="dead"?0:Math.max(0,Math.min(100,o.health/o.healthMax*100)))+"%";
  $("o-hpw").className="o-hp"+(o.state==="knocked"?" knocked":"");
  $("o-k").textContent=o.kills;$("o-d").textContent=o.damage;$("o-a").textContent=o.assists;$("o-n").textContent=o.knockouts;
}

function draw(d){try{tablo(d);akis(d);oyuncu(d)}catch(e){}}

if(ORNEK){
  // ÖRNEK VERİ (uydurma): yalnız OBS'te yerleştirme denemesi için; gerçek PCOB verisi değildir.
  var b=el("div");b.id="ornek";b.textContent="ÖRNEK VERİ";document.body.appendChild(b);
  var T=[];for(var i=1;i<=16;i++)T.push({id:i,name:"Örnek Takım "+i,tag:"ÖRN"+i,logo:"",kills:0,alive:4,knocked:0,dead:0,total:4,eliminated:false});
  var n=0,P=["Atlas","Bora","Ceylan","Doruk","Efe","Firuze","Gökay","Harun"];
  var fake=function(){
    n++;var a=T[Math.floor(Math.random()*T.length)],v=T[Math.floor(Math.random()*T.length)],feed=[];
    if(a!==v&&!v.eliminated&&!a.eliminated){a.kills++;if(v.alive>0){v.alive--;v.dead++}v.eliminated=v.alive===0}
    var s=T.slice().sort(function(x,y){return (x.eliminated-y.eliminated)||(y.kills-x.kills)});
    feed=[{id:"o"+n,type:n%3?"kill":"knock",causer:P[n%8],causerTeam:a.tag,causerLogo:"",victim:P[(n+3)%8],victimTeam:v.tag,victimLogo:""}];
    var al=s.filter(function(t){return !t.eliminated});
    draw({hasData:true,aliveTeams:al.length,alivePlayers:al.reduce(function(x,t){return x+t.alive},0),teams:s,feed:feed,
      observed:{key:"o"+Math.floor(n/5),name:P[Math.floor(n/5)%8],team:{name:"Örnek Takım 3",tag:"ÖRN3",logo:""},state:"alive",health:40+(n*7)%60,healthMax:100,kills:n%6,damage:(n*37)%900,assists:n%3,knockouts:n%4}});
    if(al.length<3)T.forEach(function(t){t.alive=4;t.dead=0;t.kills=0;t.eliminated=false});
  };
  seenEv={};fake();setInterval(fake,2500);
}else{
  var busy=false;
  var tick=function(){if(busy)return;busy=true;fetch(location.pathname.replace(/\\/[^\\/]+$/,"/veri"),{cache:"no-store"}).then(function(r){return r.ok?r.json():null}).then(function(d){if(d)draw(d);else draw({hasData:false,teams:[],feed:[]})}).catch(function(){}).then(function(){busy=false})};
  tick();setInterval(tick,1000);
}
})();
</script></body></html>`;
}

module.exports = { page, EKRANLAR };
