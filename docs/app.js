'use strict';
// Oberfläche und Abgleich. Gestempelt wird sofort auf dem Gerät und dann an das
// Google-Skript geschickt. Ohne Netz wartet der Tag in "offen" und wird nachgeholt.

const $ = (s) => document.querySelector(s);
const PAUSE = { mittag: 'Mittagspause', paeuschen: 'Päuschen' };
const WOCHE = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const demo = new URLSearchParams(location.search).has('demo');

const lager = {
  lies(k, sonst) { try { return JSON.parse(localStorage.getItem('az.' + k)) ?? sonst; } catch { return sonst; } },
  setze(k, w) { if (demo) return; try { localStorage.setItem('az.' + k, JSON.stringify(w)); } catch { /* Speicher gesperrt */ } }
};

let verbindung = demo ? null : lager.lies('verbindung', null);
let daten = demo ? null : lager.lies('daten', null);   // { tage:{iso:Tag}, server:{iso:Kennung}, abw:[], tabelle, von }
let offen = demo ? {} : lager.lies('offen', {});       // { iso:{ tag, basis } }
let ansicht = { name: 'heute' };
let meldung = '', netz = true, laeuft = false, nochmal = false;

const leer = () => ({ tage: {}, server: {}, abw: [], tabelle: '', von: '' });
const kopie = (x) => JSON.parse(JSON.stringify(x));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const uhr = () => new Date();
const zwei = (n) => String(n).padStart(2, '0');
const heute = () => { const d = uhr(); return d.getFullYear() + '-' + zwei(d.getMonth() + 1) + '-' + zwei(d.getDate()); };
const jetzt = () => uhr().getHours() * 60 + uhr().getMinutes();
const montag = (iso) => plusTage(iso, 1 - wochentag(iso));
const datumText = (iso, form) => new Date(iso + 'T12:00:00Z').toLocaleDateString('de-DE', { timeZone: 'UTC', ...form });
const lang = (iso) => datumText(iso, { weekday: 'long', day: 'numeric', month: 'long' });
const kurz = (iso) => datumText(iso, { day: 'numeric', month: 'long' });
const minText = (m) => m < 60 ? m + ' Min' : alsDauer(m) + ' Std';

// ── Abgleich mit Google ──

async function sende(anfrage) {
  // Ohne eigenen Content-Type schickt der Browser text/plain; nur das nimmt Apps Script von fremden Seiten an.
  const steuer = new AbortController(), frist = setTimeout(() => steuer.abort(), 40000);
  try {
    const r = await fetch(verbindung.url, { method: 'POST', body: JSON.stringify({ ...anfrage, schluessel: verbindung.schluessel }), signal: steuer.signal });
    const a = await r.json();
    if (a.fehler) throw Object.assign(new Error(a.text || ''), { art: a.fehler });
    return a;
  } finally { clearTimeout(frist); }
}

function fehlerText(e) {
  if (e.art === 'schluessel') return 'Der Verbindungscode passt nicht mehr. Bitte die App unter Woche, Einstellungen neu verbinden.';
  if (e.art === 'zeiten') return e.message;
  if (e.art) return 'Google meldet einen Fehler: ' + (e.message || e.art);
  return '';
}

async function abgleich() {
  if (demo || !verbindung) return;
  if (laeuft) { nochmal = true; return; }
  laeuft = true;
  try {
    for (const iso of Object.keys(offen).sort()) {
      const eintrag = offen[iso];
      let a;
      try { a = await sende({ aktion: 'tag', tag: eintrag.tag, basis: eintrag.basis }); }
      catch (e) {
        if (e.art !== 'zeiten') throw e;
        meldung = lang(iso) + ' konnte nicht gesichert werden. ' + e.message; // unmögliche Zeiten nicht endlos wiederholen
        delete offen[iso]; lager.setze('offen', offen);
        continue;
      }
      if (a.konflikt) {
        if (a.tag) daten.tage[iso] = a.tag; else delete daten.tage[iso];
        daten.server[iso] = kennung(a.tag);
        delete offen[iso];
        meldung = lang(iso) + ' wurde inzwischen woanders geändert. Ich zeige den Stand aus der Tabelle, bitte prüfe ihn.';
      } else {
        daten.server[iso] = kennung(eintrag.tag);
        if (offen[iso] === eintrag) delete offen[iso]; else offen[iso].basis = daten.server[iso];
        if (a.hinweis) meldung = a.hinweis;
      }
      lager.setze('offen', offen);
    }
    const von = [plusTage(montag(heute()), -35), ansicht.montag || '9'].sort()[0];
    const a = await sende({ aktion: 'laden', von });
    const neu = leer();
    a.tage.forEach((t) => { neu.tage[t.datum] = t; neu.server[t.datum] = kennung(t); });
    for (const iso in offen) neu.tage[iso] = offen[iso].tag; // gerade erst Gestempeltes behalten
    daten = { ...neu, abw: a.abwesenheiten, tabelle: a.tabelle, von };
    netz = true;
  } catch (e) {
    const t = fehlerText(e);
    if (t) meldung = t; else netz = false;
  }
  laeuft = false;
  lager.setze('daten', daten);
  if (nochmal) { nochmal = false; return abgleich(); }
  zeige(true);
}

function sichere(tag) {
  const iso = tag.datum;
  if (tag.beginn) daten.tage[iso] = tag; else delete daten.tage[iso];
  if (!demo) {
    offen[iso] = { tag: kopie(tag), basis: offen[iso] ? offen[iso].basis : (daten.server[iso] || '') };
    lager.setze('offen', offen); lager.setze('daten', daten);
  }
  zeige(); abgleich();
}

// ── Stempeln ──

const tagHeute = () => daten.tage[heute()];

function stempel(art) {
  const zeit = alsUhrzeit(jetzt());
  const tag = kopie(tagHeute() || { datum: heute(), beginn: '', ende: '', pausen: [] });
  const laufend = tag.pausen.find((p) => !p.bis);
  const schliesse = () => {
    if (!laufend) return;
    if (inMinuten(laufend.von) >= jetzt()) tag.pausen.splice(tag.pausen.indexOf(laufend), 1); // keine volle Minute
    else laufend.bis = zeit;
  };
  if (art === 'beginn') { if (tag.beginn) return; tag.beginn = zeit; }
  else if (art === 'weiter') schliesse();
  else if (art === 'ende') {
    if (inMinuten(tag.beginn) >= jetzt()) { meldung = 'Du hast gerade erst angefangen. Warte bitte eine Minute.'; return zeige(); }
    schliesse(); tag.ende = zeit;
  }
  else if (art === 'zurueck') tag.ende = '';
  else { if (laufend || tag.ende) return; tag.pausen.push({ art, von: zeit, bis: '' }); }
  meldung = '';
  $('#ansage').textContent = ({ beginn: 'Arbeitsbeginn', weiter: 'Weiter', ende: 'Arbeitsende', zurueck: 'Arbeitsende zurückgenommen' }[art] || PAUSE[art]) + ' gestempelt um ' + zeit;
  sichere(tag);
}

// ── Ansichten ──

function kopfZeile(links, rechts) { return `<div class="kopf"><span>${links}</span><span>${rechts || ''}</span></div>`; }
function zeile(a, b) { return `<div class="zeile"><span>${a}</span><strong>${b}</strong></div>`; }

function hinweise() {
  let h = '';
  if (demo) h += `<div class="meldung">Beispieldaten zum Ausprobieren. Es wird nichts gespeichert.</div>`;
  if (meldung) h += `<div class="meldung" role="alert">${esc(meldung)}<button class="link" data-tu="ok">Verstanden</button></div>`;
  if (!netz) h += `<div class="meldung">${Object.keys(offen).length ? 'Keine Verbindung. Deine Stempel sind auf diesem Gerät und werden nachgeholt. Bis dahin passt die Erinnerung nicht.' : 'Keine Verbindung. Du siehst den letzten bekannten Stand.'}<button class="link" data-tu="abgleich">Jetzt versuchen</button></div>`;
  const alt = Object.values(daten.tage).filter((t) => t.datum < heute() && t.beginn && !t.ende).map((t) => t.datum).sort().pop();
  if (alt && ansicht.name === 'heute') h += `<div class="meldung">Am ${lang(alt)} fehlt das Arbeitsende.<button class="link" data-tu="tag" data-iso="${alt}">Nachtragen</button></div>`;
  return h;
}

function navi(aktiv) {
  return `<nav aria-label="Bereiche">${[['heute', 'Heute'], ['woche', 'Woche'], ['urlaub', 'Urlaub']].map(([k, n]) =>
    `<button data-tu="gehe" data-ziel="${k}" ${k === aktiv ? 'aria-current="page"' : ''}>${n}</button>`).join('')}</nav>`;
}

function leiste(tag, s) {
  const ende = s.fertig ? s.bis : Math.max(s.ziel, s.bis);
  const marken = [[s.beginn, 'Arbeitsbeginn']];
  tag.pausen.forEach((p) => marken.push([inMinuten(p.von), `${PAUSE[p.art]}, ${minText((inMinuten(p.bis) ?? s.bis) - inMinuten(p.von))}`]));
  if (s.fertig) marken.push([s.bis, 'Arbeitsende']);
  else {
    marken.push([s.bis, 'Jetzt', 1]);
    if (s.ziel - VORLAUF > s.bis) marken.push([s.ziel - VORLAUF, 'Mitteilung aufs iPhone']);
    marken.push([s.ziel, '8 Stunden erreicht']);
  }
  marken.sort((a, b) => a[0] - b[0]);
  const hoehe = Math.max(340, marken.length * 27), y = (m) => (m - s.beginn) / Math.max(1, ende - s.beginn) * hoehe;
  // Beschriftungen so verteilen, dass sie sich nicht überdecken
  const lagen = marken.map((m) => Math.min(hoehe - 22, Math.max(0, y(m[0]) - 11)));
  for (let i = 1; i < lagen.length; i++) lagen[i] = Math.max(lagen[i], lagen[i - 1] + 25);
  for (let i = lagen.length - 1, grenze = hoehe - 22; i >= 0; i--, grenze -= 25) lagen[i] = Math.min(lagen[i], grenze);
  const stueck = (von, bis, farbe) => `<i style="top:${y(von).toFixed(1)}px;height:${Math.max(3, y(bis) - y(von)).toFixed(1)}px;background:var(--${farbe})"></i>`;
  return `<div class="leiste" style="height:${hoehe}px"><div class="balken" aria-hidden="true">${stueck(s.beginn, s.bis, 'arbeit')}${
    tag.pausen.map((p) => stueck(inMinuten(p.von), inMinuten(p.bis) ?? s.bis, p.art)).join('')}</div>${
    s.fertig ? '' : `<div class="strich" style="width:96px;top:${Math.min(hoehe - 3, y(s.bis)).toFixed(1)}px"></div>`}${
    marken.map((m, i) => `<div class="marke" style="top:${lagen[i].toFixed(1)}px"><span>${m[2] ? '<strong>Jetzt</strong>' : m[1]}</span><strong>${alsUhrzeit(m[0])}</strong></div>`).join('')}</div>`;
}

function heuteAnsicht() {
  const tag = tagHeute(), j = jetzt(), s = stand(tag, j), kopf = kopfZeile(lang(heute()), alsUhrzeit(j));
  if (!s) {
    const grund = freiGrund(heute(), daten.abw);
    return `${kopf}${hinweise()}<main><div><h1>${grund ? 'Heute frei' : 'Noch nicht gestempelt'}</h1><p>${
      grund ? `${esc(grund)}. Es kommt keine Erinnerung.` : `Mit 30 Minuten Mittagspause hast du um <strong>${alsUhrzeit(j + SOLL + 30)}</strong> deine 8 Stunden.`}</p></div>
      <button class="${grund ? 'rand' : 'start'}" data-tu="stempel" data-art="beginn">${grund ? 'Trotzdem Arbeitsbeginn stempeln' : 'Arbeitsbeginn'}</button>
      <div class="stapel"><button class="link" data-tu="tag" data-iso="${heute()}">Schon früher angefangen?</button>${
      grund ? '' : '<button class="link" data-tu="gehe" data-ziel="urlaub">Heute frei oder krank</button>'}</div></main>${navi('heute')}`;
  }
  const rest = SOLL - s.gearbeitet, ohne = !tag.pausen.some((p) => p.art === 'mittag');
  if (s.offen) {
    const m = s.offen.art === 'mittag';
    return `${kopf}${hinweise()}<main><div><h2>${PAUSE[s.offen.art]}</h2><h1 class="gross">${j - inMinuten(s.offen.von)} Min</h1><p>seit ${s.offen.von}, ${m ? 'wird abgezogen' : 'zählt als Arbeitszeit'}</p></div>
      <div class="stapel">${zeile('Bisher gearbeitet', alsDauer(s.gearbeitet) + ' Std')}${rest > 0
      ? zeile('Fehlt noch', alsDauer(rest) + ' Std') + zeile(m ? '8 Stunden, falls du jetzt startest' : ohne ? '8 Stunden, ohne Mittagspause' : '8 Stunden erreicht', alsUhrzeit(s.ziel))
      : zeile('Über 8 Stunden', alsDauer(-rest) + ' Std')}</div>
      <div class="stapel"><button class="weiter" data-tu="stempel" data-art="weiter">Weiterarbeiten</button><button class="link" data-tu="stempel" data-art="ende">Arbeitsende</button></div></main>${navi('heute')}`;
  }
  const titel = s.fertig ? alsDauer(s.gearbeitet) + ' Std gearbeitet' : rest > 0 ? 'Noch ' + alsDauer(rest) + ' Std' : rest === 0 ? '8 Stunden erreicht' : alsDauer(-rest) + ' Std drüber';
  const unter = s.fertig ? (rest > 0 ? `${alsDauer(rest)} Std weniger als 8 Stunden.` : rest < 0 ? `${alsDauer(-rest)} Std mehr als 8 Stunden.` : 'Genau 8 Stunden.')
    : `${alsDauer(s.gearbeitet)} gearbeitet, 8 Stunden um <strong>${alsUhrzeit(s.ziel)}</strong>${ohne && rest > 0 ? '<br>Mittagspause noch nicht eingerechnet' : ''}`;
  return `${kopf}${hinweise()}<main><div><h1>${titel}</h1><p>${unter}</p></div>${leiste(tag, s)}<div class="stapel">${s.fertig
    ? '<button class="rand" data-tu="stempel" data-art="zurueck">Arbeitsende zurücknehmen</button>'
    : '<div class="paar"><button class="m" data-tu="stempel" data-art="mittag">Mittagspause</button><button class="p" data-tu="stempel" data-art="paeuschen">Päuschen</button></div><button data-tu="stempel" data-art="ende">Arbeitsende</button>'
  }<button class="link" data-tu="tag" data-iso="${heute()}">Zeiten korrigieren</button></div></main>${navi('heute')}`;
}

function wochenAnsicht() {
  const mo = ansicht.montag || montag(heute()), h = heute();
  const fehlt = daten.von && mo < daten.von;
  let summe = 0, soll = 0, saldo = 0;
  const reihen = [];
  for (let i = 0; i < 7; i++) {
    const iso = plusTage(mo, i), tag = daten.tage[iso], grund = freiGrund(iso, daten.abw);
    const s = stand(tag, iso === h ? jetzt() : 0), ziel = grund ? 0 : SOLL;
    soll += ziel;
    if (i > 4 && !s) continue;
    let rechts, info, anteil = 0;
    if (s && (s.fertig || iso === h)) {
      summe += s.gearbeitet; anteil = Math.min(100, s.gearbeitet / 540 * 100);
      const d = s.gearbeitet - ziel;
      if (s.fertig) saldo += d;
      rechts = `<strong>${alsDauer(s.gearbeitet)}</strong> ${s.fertig ? (d < 0 ? '−' : '+') + alsDauer(d) : 'läuft'}`;
      info = `${tag.beginn} ${s.fertig ? 'bis ' + tag.ende : 'bis jetzt'}${s.mittag ? ', Mittag ' + s.mittag + ' Min' : ''}${s.paeuschen ? ', Päuschen ' + s.paeuschen + ' Min' : ''}`;
    } else if (s) { rechts = '<strong>?</strong>'; info = `ab ${tag.beginn}, Arbeitsende fehlt`; }
    else { rechts = grund ? '<strong>frei</strong>' : '–'; info = grund || (iso < h ? 'nicht gestempelt' : 'noch offen'); }
    reihen.push(`<button class="tag" data-tu="tag" data-iso="${iso}"><span class="zeile"><strong>${WOCHE[i]}</strong><span>${rechts}</span></span><span class="anteil"><i style="width:${anteil.toFixed(0)}%"></i></span><span class="leise">${esc(info)}</span></button>`);
  }
  return `<div class="blaettern"><button data-tu="woche" data-um="-7">Zurück</button><span class="leise">${kurz(mo)} bis ${kurz(plusTage(mo, 4))}</span><button data-tu="woche" data-um="7" ${mo >= montag(h) ? 'disabled' : ''}>Weiter</button></div>${hinweise()}
    <main>${fehlt ? '<p>Diese Woche wird geladen.</p>' : `<div><h1>${alsDauer(summe)} Std</h1><p>von ${soll / 60} Stunden. Fertige Tage: <strong>${alsDauer(saldo)} Std ${saldo < 0 ? 'im Minus' : 'im Plus'}</strong>.</p></div><div class="stapel">${reihen.join('')}</div>`}
    <div class="stapel">${daten.tabelle ? `<a class="knopf rand" href="${esc(daten.tabelle)}" target="_blank" rel="noopener">Tabelle öffnen</a>` : ''}<button class="link" data-tu="gehe" data-ziel="einstellungen">Einstellungen</button></div></main>${navi('woche')}`;
}

function urlaubAnsicht() {
  const h = heute(), kommend = daten.abw.filter((a) => a.bis >= h.slice(0, 4) + '-01-01').sort((a, b) => a.von < b.von ? -1 : 1);
  const reihen = kommend.map((a) => {
    let n = 0;
    for (let d = a.von; d <= a.bis && n < 400; d = plusTage(d, 1)) if (!freiGrund(d, [])) n++;
    return `<div class="eintrag"><div><strong>${esc(a.art)}</strong><br>${kurz(a.von)}${a.von === a.bis ? '' : ' bis ' + kurz(a.bis)}<br><span class="leise">${n} ${n === 1 ? 'Arbeitstag' : 'Arbeitstage'}</span></div><button class="link" data-tu="abwLoeschen" data-von="${a.von}" data-bis="${a.bis}" aria-label="${esc(a.art)} ab ${kurz(a.von)} löschen">Löschen</button></div>`;
  });
  return `${hinweise()}<main><div class="stapel"><h1>Urlaub</h1><p>An diesen Tagen kommt keine Morgen-Erinnerung, und sie zählen nicht als fehlende Stunden.</p>
    <form class="stapel" id="abw"><div class="paar"><label>Erster Tag<input type="date" name="von" value="${h}" required></label><label>Letzter Tag<input type="date" name="bis" value="${h}" required></label></div>
    <label>Grund<select name="art"><option>Urlaub</option><option>Krank</option><option>Frei</option></select></label><button>Eintragen</button></form></div>
    <div>${reihen.join('') || '<p>Noch nichts eingetragen.</p>'}<p class="leise" style="padding-top:12px">Wochenenden und die Feiertage in NRW sind schon berücksichtigt.</p></div></main>${navi('urlaub')}`;
}

function pausenFeld(p) {
  return `<div class="pause"><div class="breit"><select aria-label="Art der Pause" data-f="art"><option value="mittag" ${p.art === 'mittag' ? 'selected' : ''}>Mittagspause</option><option value="paeuschen" ${p.art !== 'mittag' ? 'selected' : ''}>Päuschen</option></select><button type="button" class="link" data-tu="pauseWeg">Entfernen</button></div>
    <label>Von<input type="time" data-f="von" value="${p.von}"></label><label>Bis<input type="time" data-f="bis" value="${p.bis}"></label></div>`;
}

function tagAnsicht() {
  const iso = ansicht.iso, tag = daten.tage[iso] || { beginn: '', ende: '', pausen: [] };
  return `<button class="link" data-tu="gehe" data-ziel="${ansicht.zurueck}">Zurück</button><main><form class="stapel" id="tag"><h1 style="font-size:33px">${lang(iso)}</h1><p id="formfehler" role="alert"></p>
    <div class="paar"><label>Arbeitsbeginn<input type="time" name="beginn" value="${tag.beginn}" required></label><label>Arbeitsende<input type="time" name="ende" value="${tag.ende}"></label></div>
    <div id="pausen" class="stapel">${tag.pausen.map(pausenFeld).join('')}</div>
    <button type="button" class="link" data-tu="pauseDazu">Pause oder Päuschen hinzufügen</button><button>Speichern</button>${
    tag.beginn ? '<button type="button" class="link" data-tu="tagWeg">Diesen Tag löschen</button>' : ''}</form></main>`;
}

function einstellungen() {
  return `<button class="link" data-tu="gehe" data-ziel="woche">Zurück</button>${hinweise()}<main><div class="stapel"><h1>Einstellungen</h1><h2>Mitteilungen testen</h2><p>In etwa 3 und in etwa 5 Minuten sollte dir der Google Kalender je eine Mitteilung schicken. Die zweite Testerinnerung wird vorher verschoben.</p><button data-tu="test">Test starten</button></div>
    <div class="stapel"><h2>Verbindung</h2><p>Deine Zeiten bleiben in der Tabelle, wenn du dieses Gerät trennst.</p><button class="rand" data-tu="trennen">Dieses Gerät trennen</button></div></main>`;
}

function verbinden() {
  return `<main><div class="stapel"><h1>Arbeitszeit</h1><p>Füge den Verbindungscode aus deiner Google-Tabelle ein (Menü Arbeitszeit, Verbindungscode anzeigen).</p></div>
    <form class="stapel" id="verbinden"><label>Verbindungscode<textarea name="code" autocapitalize="off" autocorrect="off" spellcheck="false" required></textarea></label><p id="formfehler" role="alert"></p><button>Verbinden</button><a class="knopf rand" href="?demo">Erst mit Beispieldaten ansehen</a></form><div></div></main>`;
}

const FORMULARE = ['urlaub', 'tag', 'einstellungen'];
function zeige(nurAuffrischen) {
  const verb = !demo && !verbindung;
  // Beim Auffrischen im Hintergrund keine halb ausgefüllten Formulare überschreiben
  if (nurAuffrischen && !verb && FORMULARE.includes(ansicht.name) && !(ansicht.name !== 'tag' && meldung)) return;
  if (verb && nurAuffrischen) return;
  const s = !verb && ansicht.name === 'heute' ? stand(tagHeute(), jetzt()) : null;
  document.body.className = s && s.offen ? s.offen.art : '';
  $('meta[name=theme-color]').content = getComputedStyle(document.body).backgroundColor.replace('rgba(0, 0, 0, 0)', '#EDF1F5');
  $('#app').innerHTML = verb ? verbinden() : { heute: heuteAnsicht, woche: wochenAnsicht, urlaub: urlaubAnsicht, tag: tagAnsicht, einstellungen }[ansicht.name]();
}

// ── Bedienung ──

async function direkt(knopf, anfrage, danach) { // Aktionen, die Google sofort bestätigen muss
  knopf.disabled = true;
  try {
    const a = demo ? demoAntwort(anfrage) : await sende(anfrage);
    if (a.abwesenheiten) { daten.abw = a.abwesenheiten; lager.setze('daten', daten); }
    meldung = a.hinweis || danach || ''; netz = true;
  } catch (e) { meldung = fehlerText(e) || 'Keine Verbindung. Es wurde nichts geändert, bitte versuche es noch einmal.'; }
  knopf.disabled = false;
  zeige(); scrollTo(0, 0);
}

function demoAntwort(a) {
  let abw = daten.abw;
  if (a.aktion === 'abwesend') {
    if (a.bis < a.von) throw Object.assign(new Error('Der letzte Tag liegt vor dem ersten.'), { art: 'zeiten' });
    abw = abw.concat({ von: a.von, bis: a.bis, art: a.art });
  }
  if (a.aktion === 'abwesendLoeschen') abw = abw.filter((x) => x.von !== a.von || x.bis !== a.bis);
  return { abwesenheiten: abw };
}

const tu = {
  gehe: (d) => { ansicht = { name: d.ziel }; zeige(); scrollTo(0, 0); },
  stempel: (d) => stempel(d.art),
  ok: () => { meldung = ''; zeige(); },
  abgleich: () => abgleich(),
  woche: (d) => { ansicht = { name: 'woche', montag: plusTage(ansicht.montag || montag(heute()), Number(d.um)) }; zeige(); if (daten.von && ansicht.montag < daten.von) abgleich(); },
  tag: (d) => { ansicht = { name: 'tag', iso: d.iso, zurueck: ansicht.name === 'woche' ? 'woche' : 'heute' }; zeige(); scrollTo(0, 0); },
  pauseDazu: () => $('#pausen').insertAdjacentHTML('beforeend', pausenFeld({ art: 'mittag', von: '', bis: '' })),
  pauseWeg: (d, el) => el.closest('.pause').remove(),
  tagWeg: () => { if (!confirm('Alle Zeiten von ' + lang(ansicht.iso) + ' löschen?')) return; const iso = ansicht.iso; ansicht = { name: ansicht.zurueck }; sichere({ datum: iso, beginn: '', ende: '', pausen: [] }); },
  abwLoeschen: (d, el) => direkt(el, { aktion: 'abwesendLoeschen', von: d.von, bis: d.bis }),
  test: (d, el) => direkt(el, { aktion: 'test' }, demo ? 'Im Beispielmodus wird kein Test verschickt.' : 'Der Test läuft. Sperre dein iPhone und warte etwa 5 Minuten.'),
  trennen: () => {
    const n = Object.keys(offen).length;
    if (!confirm(n ? 'Achtung: Es gibt noch nicht gesicherte Stempel. Trotzdem trennen?' : 'Dieses Gerät trennen?')) return;
    if (demo) { location.search = ''; return; }
    ['verbindung', 'daten', 'offen'].forEach((k) => localStorage.removeItem('az.' + k));
    verbindung = null; daten = null; offen = {}; ansicht = { name: 'heute' }; meldung = ''; zeige();
  }
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-tu]');
  if (el) tu[el.dataset.tu](el.dataset, el);
});

document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, w = Object.fromEntries(new FormData(f)), knopf = f.querySelector('button:not([type=button])');
  if (f.id === 'abw') return direkt(knopf, { aktion: 'abwesend', von: w.von, bis: w.bis, art: w.art });
  if (f.id === 'tag') {
    const pausen = [...f.querySelectorAll('.pause')].map((p) => {
      const feld = (n) => p.querySelector(`[data-f=${n}]`).value.slice(0, 5);
      return { art: p.querySelector('[data-f=art]').value, von: feld('von'), bis: feld('bis') };
    }).sort((a, b) => a.von < b.von ? -1 : 1);
    const tag = { datum: ansicht.iso, beginn: w.beginn.slice(0, 5), ende: w.ende.slice(0, 5), pausen };
    let fehler = pruefeTag(tag);
    if (!fehler && ansicht.iso < heute() && !tag.ende) fehler = 'Für einen vergangenen Tag fehlt das Arbeitsende.';
    if (!fehler && ansicht.iso > heute()) fehler = 'Dieser Tag liegt in der Zukunft.';
    if (!fehler && ansicht.iso === heute() && [tag.beginn, tag.ende, ...pausen.flatMap((p) => [p.von, p.bis])].some((z) => inMinuten(z) > jetzt())) fehler = 'Eine Zeit liegt in der Zukunft.';
    if (fehler) { $('#formfehler').innerHTML = `<strong>${esc(fehler)}</strong>`; $('#formfehler').scrollIntoView({ block: 'center' }); return; }
    ansicht = { name: ansicht.zurueck, montag: ansicht.zurueck === 'woche' ? montag(tag.datum) : undefined };
    return sichere(tag);
  }
  if (f.id === 'verbinden') {
    const t = /^(https:\/\/script\.google\.com\/[\w\-./]+\/exec)#([0-9a-f]{32})$/.exec(w.code.replace(/\s/g, ''));
    if (!t) { $('#formfehler').textContent = 'Der Code ist unvollständig. Er beginnt mit https://script.google.com und enthält ein #.'; return; }
    knopf.disabled = true; knopf.textContent = 'Verbinde …';
    verbindung = { url: t[1], schluessel: t[2] };
    try {
      await sende({ aktion: 'laden', von: heute() });
      lager.setze('verbindung', verbindung); daten = leer(); zeige(); abgleich();
    } catch (err) {
      verbindung = null; knopf.disabled = false; knopf.textContent = 'Verbinden';
      $('#formfehler').textContent = err.art === 'schluessel' ? 'Google kennt diesen Code nicht. Bitte kopiere ihn noch einmal.' : 'Google antwortet nicht. Prüfe das Netz und ob die Web-App für "Jeder" freigegeben ist.';
    }
  }
});

document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (daten) zeige(true); abgleich(); } });
addEventListener('online', () => abgleich());
setInterval(() => { if (daten && !document.hidden && ansicht.name === 'heute' && !(document.activeElement && document.activeElement.closest('#app button'))) zeige(true); }, 15000);
setInterval(() => { if (!document.hidden) abgleich(); }, 300000);

function beispiel() {
  const d = leer(), h = heute(), mo = montag(h), j = jetzt();
  const vorlage = [['07:50', '16:42', '12:10', '12:50'], ['08:05', '16:15', '12:20', '12:50'], ['07:40', '16:40', '12:10', '12:45'], ['07:45', '16:20', '12:15', '12:50'], ['08:00', '15:30', '12:00', '12:30']];
  for (let w = -7; w <= 0; w += 7) for (let i = 0; i < 5; i++) {
    const iso = plusTage(mo, w + i), v = vorlage[i];
    if (iso < h && !freiGrund(iso, [])) d.tage[iso] = { datum: iso, beginn: v[0], ende: v[1], pausen: [{ art: 'paeuschen', von: '09:30', bis: '09:40' }, { art: 'mittag', von: v[2], bis: v[3] }] };
  }
  const b = Math.max(0, j - 425);
  if (j > 60) d.tage[h] = { datum: h, beginn: alsUhrzeit(b), ende: '', pausen: j > 425 ? [{ art: 'paeuschen', von: alsUhrzeit(b + 115), bis: alsUhrzeit(b + 125) }, { art: 'mittag', von: alsUhrzeit(b + 270), bis: alsUhrzeit(b + 305) }] : [] };
  d.abw = [{ von: plusTage(mo, 21), bis: plusTage(mo, 32), art: 'Urlaub' }];
  return d;
}

if (demo) daten = beispiel();
else if (verbindung && !daten) daten = leer();
zeige(); abgleich();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
