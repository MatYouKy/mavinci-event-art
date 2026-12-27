import ScreenApp from '@/components/screens/ScreenApp';

export const metadata = { title: 'Ekran Mavinci' };

/*
 * Awaryjny skrypt (ES5 — działa nawet w starej przeglądarce telewizora): gdy aplikacja ekranu nie ruszy w 20 s
 * (stara przeglądarka, błąd skryptu), pokazuje na ekranie przyczynę i wersję przeglądarki zamiast pustej strony.
 */
const BOOT = `(function(){var errs=[];window.addEventListener('error',function(e){errs.push(String(e&&e.message||e))});
setTimeout(function(){if(window.__mavinciScreenReady)return;var b=document.getElementById('screen-boot');if(!b)return;
var ua=navigator.userAgent,m=ua.match(/Chrome\\/(\\d+)/);b.style.display='block';
b.innerHTML='<h1 style="font-size:40px;font-weight:300;margin:0 0 24px">Ekran Mavinci nie uruchomił się w tej przeglądarce</h1>'+
'<p style="font-size:24px;opacity:.75">'+(m&&+m[1]<90?'Przeglądarka telewizora jest za stara (silnik Chrome '+m[1]+'). Zaktualizuj oprogramowanie telewizora albo podłącz przystawkę z Google TV i aplikację Ekran Mavinci.':'Sprawdź internet i odśwież stronę. Jeśli to się powtarza, przekaż poniższe informacje.')+'</p>'+
'<p style="font-size:18px;opacity:.5;margin-top:32px;word-break:break-all">'+ua.replace(/</g,'&lt;')+'</p>'+
(errs.length?'<p style="font-size:18px;color:#fcd34d;margin-top:16px;word-break:break-all">'+errs.slice(0,3).join('<br>').replace(/</g,'&lt;')+'</p>':'');},20000);})();`;

// Ekran TV (u564): telewizor w sali — tablica na żywo, weekly albo wygaszacz; sterowanie z CRM („Pokaż na TV”).
export default function ScreenPage() {
  return (
    <>
      <style>{'html,body{height:100%;height:100vh}@supports (height:100dvh){body{height:100dvh}}'}</style>
      <div id="screen-boot" style={{ display: 'none', position: 'fixed', inset: 0, zIndex: 9999, padding: '64px', background: '#121212', color: '#e5e4e2', fontFamily: 'sans-serif' }} />
      <script dangerouslySetInnerHTML={{ __html: BOOT }} />
      <ScreenApp />
    </>
  );
}
