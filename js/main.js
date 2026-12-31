/* Сайт AXML: определяет систему посетителя, подтягивает свежие версии приложений из релизов,
   переключает тему. Если что-то не сработало (нет сети, лимит запросов), кнопки всё равно ведут на последние сборки. */
(function () {
  "use strict";

  var WEB_URL = "https://xm.avorerxml.ru/";
  var SOURCES = { desktop: "Avorer/AXMLDesktop", phone: "Avorer/AXMLPhone" };
  var CACHE_KEY = "axml-site-releases", CACHE_MS = 20 * 60 * 1000;
  var MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

  // какой файл релиза соответствует каждой кнопке
  var KINDS = {
    win: { src: "desktop", re: /\.exe$/i, prefer: /setup/i, label: "Windows", action: "Скачать для Windows" },
    mac: { src: "desktop", re: /\.dmg$/i, label: "macOS", action: "Скачать для macOS" },
    appimage: { src: "desktop", re: /\.AppImage$/i, label: "Linux", action: "Скачать для Linux" },
    deb: { src: "desktop", re: /\.deb$/i, label: "Linux (.deb)", action: "Скачать .deb" },
    apk: { src: "phone", re: /\.apk$/i, label: "Android", action: "Скачать APK для Android" }
  };
  // какая кнопка главная для какой системы
  var OS_KIND = { windows: "win", mac: "mac", linux: "appimage", android: "apk" };
  var OS_NAME = { windows: "Windows", mac: "macOS", linux: "Linux", android: "Android", ios: "iPhone или iPad", other: "ваше устройство" };
  var OS_CARD = { windows: "windows", mac: "mac", linux: "linux", android: "android", ios: "web", other: "web" };
  var ICONS = {
    desktop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
    phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>',
    web: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>'
  };

  function $(id) { return document.getElementById(id); }
  function all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function store(key, value) {
    try {
      if (value === undefined) return window.localStorage.getItem(key);
      window.localStorage.setItem(key, value);
    } catch (e) {}
    return null;
  }

  /* ---------- система посетителя ---------- */
  function detectOS() {
    var nav = window.navigator, ua = nav.userAgent || "";
    var plat = (nav.userAgentData && nav.userAgentData.platform) || nav.platform || "";
    if (/Android/i.test(ua)) return "android";
    // iPadOS 13+ называет себя Mac, но у него есть сенсорный экран
    if (/iPhone|iPad|iPod/i.test(ua) || (/Mac/i.test(plat) && nav.maxTouchPoints > 1)) return "ios";
    if (/CrOS/.test(ua)) return "other";
    if (/Win/i.test(plat) || /Windows/.test(ua)) return "windows";
    if (/Mac/i.test(plat) || /Macintosh/.test(ua)) return "mac";
    if (/Linux|X11/i.test(plat + " " + ua)) return "linux";
    return "other";
  }

  /* ---------- релизы ---------- */
  function fmtSize(bytes) {
    var mb = bytes / 1048576;
    return (mb >= 10 ? Math.round(mb) : Math.round(mb * 10) / 10).toString().replace(".", ",") + " МБ";
  }
  function fmtDate(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear();
  }
  function pickAsset(kind, assets) {
    var spec = KINDS[kind], found = null, i, a;
    for (i = 0; i < assets.length; i++) {
      a = assets[i];
      if (!spec.re.test(a.name) || /blockmap/i.test(a.name)) continue;
      if (!found || (spec.prefer && spec.prefer.test(a.name) && !spec.prefer.test(found.name))) found = a;
    }
    return found;
  }
  function getJSON(url, cb) {
    var x = new XMLHttpRequest();
    try {
      x.open("GET", url, true);
      x.setRequestHeader("Accept", "application/vnd.github+json");
      x.onreadystatechange = function () {
        if (x.readyState !== 4) return;
        if (x.status >= 200 && x.status < 300) { try { cb(null, JSON.parse(x.responseText)); } catch (e) { cb(e); } }
        else cb(new Error("HTTP " + x.status));
      };
      x.send();
    } catch (e) { cb(e); }
  }
  function loadReleases(cb) {
    var cached = null, fresh = false, data = {}, left = 2, failed = false, key;
    try { cached = JSON.parse(store(CACHE_KEY) || "null"); } catch (e) { cached = null; }
    if (cached && cached.t && cached.d) {
      if (new Date().getTime() - cached.t < CACHE_MS) { cb(cached.d); return; }
    }
    function done() {
      left--;
      if (left > 0) return;
      if (!failed) { store(CACHE_KEY, JSON.stringify({ t: new Date().getTime(), d: data })); cb(data); }
      else cb(cached && cached.d ? cached.d : null);   // сеть или лимит: показываем прежние данные, а если их нет — только прямые ссылки
    }
    for (key in SOURCES) {
      if (SOURCES.hasOwnProperty(key)) (function (k) {
        getJSON("https://api.github.com/repos/" + SOURCES[k] + "/releases/latest", function (err, rel) {
          if (err || !rel || !rel.assets) failed = true; else data[k] = { tag: rel.tag_name, date: rel.published_at, assets: rel.assets.map(function (a) { return { name: a.name, size: a.size, url: a.browser_download_url }; }) };
          done();
        });
      }(key));
    }
  }

  var info = {};   // kind -> { url, size, version, date }
  function applyReleases(data) {
    var kind, rel, asset, links, i, meta, shown = {}, noteParts = [];
    if (!data) return;
    for (kind in KINDS) {
      if (!KINDS.hasOwnProperty(kind)) continue;
      rel = data[KINDS[kind].src];
      if (!rel) continue;
      asset = pickAsset(kind, rel.assets || []);
      if (!asset) continue;
      info[kind] = { url: asset.url, size: asset.size, version: String(rel.tag || "").replace(/^v/i, ""), date: rel.date };
      links = all('[data-dl="' + kind + '"]');
      for (i = 0; i < links.length; i++) if (asset.url) links[i].setAttribute("href", asset.url);
      meta = document.querySelector('[data-meta="' + kind + '"]');
      if (meta) meta.textContent = "Версия " + info[kind].version + " · " + fmtSize(asset.size) + (rel.date ? " · " + fmtDate(rel.date) : "");
    }
    if (data.desktop && data.desktop.tag) noteParts.push("Компьютер: " + String(data.desktop.tag).replace(/^v/i, ""));
    if (data.phone && data.phone.tag) noteParts.push("Android: " + String(data.phone.tag).replace(/^v/i, ""));
    if (noteParts.length && $("relNote")) $("relNote").textContent = "Сейчас доступны версии. " + noteParts.join(", ") + ".";
    fillHero();
  }

  /* ---------- блок «для вашей системы» ---------- */
  var os = detectOS();
  function markRecommended() {
    var card = OS_CARD[os], cards = all(".dl-card"), hows = all(".how-it"), i, want;
    for (i = 0; i < cards.length; i++) if (cards[i].getAttribute("data-os") === card) cards[i].className += " is-rec";
    want = os === "android" ? "android" : os === "ios" ? "ios" : "desktop";
    for (i = 0; i < hows.length; i++) if (hows[i].getAttribute("data-for") === want) hows[i].className += " is-rec";
  }
  function fillHero() {
    var main = $("ctaMain"), web = $("ctaWeb"), kind = OS_KIND[os], sub, ico = $("ctaIco"), det = $("detected"), i;
    if (kind) {
      main.setAttribute("data-dl", kind);
      main.setAttribute("href", (info[kind] && info[kind].url) || document.querySelector('.dl-card [data-dl="' + kind + '"]').getAttribute("href"));
      main.removeAttribute("target");
      $("ctaMainText").textContent = KINDS[kind].action;
      sub = info[kind] ? "Версия " + info[kind].version + " · " + fmtSize(info[kind].size) : "Последняя версия";
      $("ctaMainSub").textContent = sub;
      ico.innerHTML = os === "android" ? ICONS.phone : ICONS.desktop;
      ico.className = "btn-ico on";
      det.textContent = "Мы определили вашу систему: " + OS_NAME[os] + ".";
      if (os === "linux") det.innerHTML = 'Мы определили вашу систему: Linux. Для Debian и Ubuntu есть <a data-dl="deb" href="' + ((info.deb && info.deb.url) || document.querySelector('.dl-card [data-dl="deb"]').getAttribute("href")) + '">пакет .deb</a>.';
      web.className = "btn btn-ghost btn-big";
    } else {
      // установщика для этой системы нет: сразу предлагаем веб-версию
      main.removeAttribute("data-dl");
      main.setAttribute("href", WEB_URL);
      main.setAttribute("target", "_blank"); main.setAttribute("rel", "noopener");
      $("ctaMainText").textContent = "Открыть веб-версию";
      $("ctaMainSub").textContent = "Работает прямо в браузере, ничего ставить не нужно";
      ico.innerHTML = ICONS.web; ico.className = "btn-ico on";
      det.textContent = os === "ios"
        ? "Мы определили: " + OS_NAME[os] + ". Приложения для этой системы нет, но веб-версию можно добавить на экран «Домой»."
        : "Для вашей системы отдельного приложения нет. Откройте веб-версию или добавьте её как приложение.";
      web.setAttribute("href", "#web"); web.removeAttribute("target");
      web.innerHTML = '<span class="btn-txt"><span>Установить как приложение</span><small>Значок на экране устройства</small></span>';
      web.className = "btn btn-ghost btn-big";
    }
    det.hidden = false;
  }


  /* демо-чат: тёмный вид следует теме сайта */
  function syncDemo() {
    var demo = $("demo"), root = document.documentElement, cur, dark;
    if (!demo) return;
    cur = root.getAttribute("data-theme");
    if (cur) dark = cur === "dark";
    else dark = !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    demo.className = dark ? "demo dark" : "demo";
  }

  /* ---------- тема ---------- */
  function initTheme() {
    var btn = $("themeBtn"), root = document.documentElement;
    if (!btn) return;
    btn.onclick = function () {
      var cur = root.getAttribute("data-theme"), dark;
      if (!cur) dark = !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
      else dark = cur === "dark";
      cur = dark ? "light" : "dark";
      root.setAttribute("data-theme", cur);
      store("axml-site-theme", cur);
      syncDemo();
    };
  }

  try { initTheme(); syncDemo(); } catch (e) {}
  try { markRecommended(); fillHero(); } catch (e2) {}
  try { loadReleases(applyReleases); } catch (e3) {}
}());
