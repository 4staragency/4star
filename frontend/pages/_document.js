import { Html, Head, Main, NextScript } from 'next/document'
import { brandCssVars } from '../lib/brand'

// Sunucu adresi sayfanın açıldığı adrese uyarlanır (yalnız ayarlı adres yerel ağdaysa):
//  - https:// ile açıldıysa istekler yerel HTTPS köprüsüne gider (karışık içerik engeli olmasın);
//  - başka bir cihazdan (telefon, OBS bilgisayarı) ağ adresiyle açıldıysa "localhost" yerine
//    aynı ağ adresi kullanılır — yoksa telefon kendi "localhost"una bağlanmaya çalışır.
const API_CFG = process.env.NEXT_PUBLIC_API_URL || ''
const SOCKET_CFG = process.env.NEXT_PUBLIC_SOCKET_URL || ''
const HTTPS_API_PORT = process.env.NEXT_PUBLIC_HTTPS_API_PORT || '5543'
const HTTPS_HINT = `try{(function(){
var local=/^http:\\/\\/(localhost|127\\.0\\.0\\.1|192\\.168\\.\\d+\\.\\d+|10\\.\\d+\\.\\d+\\.\\d+)(:(\\d+))?\\/?$/;
var loop=/^(localhost|127\\.0\\.0\\.1)$/;
var lanHost=/^(localhost|127\\.0\\.0\\.1|192\\.168\\.\\d+\\.\\d+|10\\.\\d+\\.\\d+\\.\\d+)$/;
function pick(cfg){var m=cfg.match(local);if(!m)return null;
if(!lanHost.test(location.hostname))return location.origin;
if(location.protocol==='https:')return 'https://'+location.hostname+':${HTTPS_API_PORT}';
if(loop.test(m[1])&&!loop.test(location.hostname))return 'http://'+location.hostname+(m[2]||'');
return null}
var a=pick(${JSON.stringify(API_CFG)});if(a)window.__APP_API_URL=a;
var s=pick(${JSON.stringify(SOCKET_CFG)});if(s)window.__APP_SOCKET_URL=s;
})()}catch(e){}`

export default function Document() {
  return (
    <Html lang="tr">
      <Head>
        <script dangerouslySetInnerHTML={{ __html: HTTPS_HINT }} />
        <style dangerouslySetInnerHTML={{ __html: brandCssVars() }} />
        <meta name="robots" content="noindex, nofollow" />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  )
}
