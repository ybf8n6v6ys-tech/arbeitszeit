
// ───────────────────────── Google-Seite ─────────────────────────
// Schreibt die Zeiten in diese Tabelle und die Erinnerungen in deinen Kalender.

const ZONE = 'Europe/Berlin';
const BLAETTER = {
  Tage: ['Datum', 'Wochentag', 'Beginn', 'Ende', 'Mittag (Min)', 'Päuschen (Min)', 'Arbeitszeit', 'Differenz (Std)'],
  Pausen: ['Datum', 'Art', 'Von', 'Bis'],
  Abwesenheit: ['Von', 'Bis', 'Art']
};
const FORMATE = {
  Tage: ['dd.mm.yyyy', '@', 'hh:mm', 'hh:mm', '0', '0', '[h]:mm', '+0.00;-0.00;0.00'],
  Pausen: ['dd.mm.yyyy', '@', 'hh:mm', 'hh:mm'],
  Abwesenheit: ['dd.mm.yyyy', 'dd.mm.yyyy', '@']
};
const TITEL = { morgen: 'Schon angefangen? Arbeitsbeginn stempeln', feierabend: '8 Stunden erreicht', vergessen: 'Arbeitest du noch? Arbeitsende stempeln' };
const TESTTITEL = ['Test 1: normale Erinnerung', 'Test 2: verschobene Erinnerung'];
const ARTNAME = { mittag: 'Mittagspause', paeuschen: 'Päuschen' };

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Arbeitszeit')
    .addItem('1. Einrichten', 'einrichten')
    .addItem('2. Mitteilung testen', 'testMitteilung')
    .addItem('3. Verbindungscode anzeigen', 'verbindungscode')
    .addToUi();
}

function einrichten() {
  const sperre = LockService.getScriptLock(); // zwei Läufe gleichzeitig würden Termine doppelt anlegen
  sperre.waitLock(60000);
  try { richteEin(); } finally { sperre.releaseLock(); }
}

function richteEin() {
  const mappe = SpreadsheetApp.getActiveSpreadsheet();
  mappe.setSpreadsheetTimeZone(ZONE);
  const props = PropertiesService.getScriptProperties();
  props.setProperty('TABELLE', mappe.getId());
  if (!props.getProperty('SCHLUESSEL')) props.setProperty('SCHLUESSEL', Utilities.getUuid().replace(/-/g, ''));
  Object.keys(BLAETTER).forEach((name) => blatt(name));
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('nachts').timeBased().everyDays(1).atHour(3).inTimezone(ZONE).create();
  let text = 'Fertig. Weiter mit "2. Mitteilung testen".';
  try {
    raeumeKalenderAuf();
    planeMorgens();
    leseTage(heuteIso()).filter((t) => t.datum === heuteIso()).forEach(planeHeute);
  } catch (err) { text = 'Eingerichtet, aber Google bremst den Kalender gerade. Bitte in einer Stunde noch einmal "1. Einrichten" wählen.'; }
  mappe.toast(text, 'Arbeitszeit', 15);
}

function verbindungscode() {
  const ui = SpreadsheetApp.getUi();
  const schluessel = PropertiesService.getScriptProperties().getProperty('SCHLUESSEL');
  if (!schluessel) { ui.alert('Bitte zuerst "1. Einrichten" ausführen.'); return; }
  const a = ui.prompt('Verbindungscode', 'Füge hier die Web-App-URL aus der Bereitstellung ein (endet auf /exec):', ui.ButtonSet.OK_CANCEL);
  if (a.getSelectedButton() !== ui.Button.OK) return;
  const url = a.getResponseText().trim();
  if (!/^https:\/\/script\.google\.com\/[\w\-.\/]+\/exec$/.test(url)) { ui.alert('Das ist keine Web-App-URL. Sie beginnt mit https://script.google.com und endet auf /exec.'); return; }
  const html = '<p style="font:15px sans-serif">Alles markieren, kopieren und in der App einfügen. Gib den Code niemandem.</p>' +
    '<textarea readonly onfocus="this.select()" style="width:100%;height:110px;font:13px monospace">' + url + '#' + schluessel + '</textarea>';
  ui.showModalDialog(HtmlService.createHtmlOutput(html).setWidth(460).setHeight(210), 'Verbindungscode');
}

// Zwei Mitteilungen: eine normale nach etwa 3 Minuten und eine nach etwa
// 5 Minuten, deren Termin vorher verschoben wurde (wie nach der Mittagspause).
function testMitteilung() {
  const jetzt = Date.now(), min = 60000, kal = CalendarApp.getDefaultCalendar();
  const neu = (titel, inMin) => {
    const t = kal.createEvent(titel, new Date(jetzt + inMin * min), new Date(jetzt + (inMin + 5) * min));
    t.removeAllReminders();
    t.addPopupReminder(5);
    return t;
  };
  neu(TESTTITEL[0], 8);
  const zwei = neu(TESTTITEL[1], 60);
  Utilities.sleep(15000);
  zwei.setTime(new Date(jetzt + 10 * min), new Date(jetzt + 15 * min));
}

function doGet() {
  return ContentService.createTextOutput('Die Arbeitszeit-Verbindung läuft.');
}

function doPost(e) {
  let antwort;
  try {
    const anfrage = JSON.parse(e.postData.contents);
    const schluessel = PropertiesService.getScriptProperties().getProperty('SCHLUESSEL');
    if (!schluessel || anfrage.schluessel !== schluessel) antwort = { fehler: 'schluessel' };
    else {
      const sperre = LockService.getScriptLock();
      sperre.waitLock(20000);
      try { antwort = bearbeite(anfrage); } finally { SpreadsheetApp.flush(); sperre.releaseLock(); }
    }
  } catch (err) {
    antwort = { fehler: 'intern', text: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(antwort)).setMimeType(ContentService.MimeType.JSON);
}

function bearbeite(a) {
  if (a.aktion === 'laden') {
    return { ok: true, tage: leseTage(isoPflicht(a.von)), abwesenheiten: leseAbwesenheiten(), tabelle: tabelle().getUrl() };
  }
  if (a.aktion === 'tag') return speichereTag(a.tag, a.basis);
  if (a.aktion === 'abwesend') return trageAbwesenheitEin(a);
  if (a.aktion === 'abwesendLoeschen') return loescheAbwesenheit(a);
  if (a.aktion === 'test') { testMitteilung(); return { ok: true }; }
  return { fehler: 'unbekannt' };
}

// ── Tabelle ──

function tabelle() {
  return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('TABELLE'));
}

function blatt(name) {
  const mappe = tabelle();
  let b = mappe.getSheetByName(name);
  if (!b) {
    b = mappe.insertSheet(name);
    const kopf = BLAETTER[name];
    b.getRange(1, 1, 1, kopf.length).setNumberFormat('@').setValues([kopf]).setFontWeight('bold');
    b.setFrozenRows(1);
  }
  return b;
}

function isoPflicht(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) throw new Error('Ungültiges Datum');
  return s;
}

// Datum und Uhrzeit als Zahlen speichern: unabhängig von Sprache und Zeitzone der Tabelle
function datumZahl(iso) { return Math.round(Date.parse(iso + 'T00:00:00Z') / 86400000) + 25569; }
function zeitZahl(uhrzeit) { const m = inMinuten(uhrzeit); return m === null ? '' : m / 1440; }
function datumIso(text) {
  const t = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(String(text).trim());
  return t ? t[3] + '-' + t[2].padStart(2, '0') + '-' + t[1].padStart(2, '0') : '';
}
function zeitText(text) { const m = inMinuten(String(text).trim()); return m === null ? '' : alsUhrzeit(m); }

// Zeilen als angezeigter Text, dazu die Zeilennummer im Blatt
function zeilen(name) {
  return blatt(name).getDataRange().getDisplayValues()
    .map((werte, i) => ({ nr: i + 1, werte })).slice(1).filter((z) => datumIso(z.werte[0]));
}

function haengeAn(name, werte) {
  const b = blatt(name), nr = b.getLastRow() + 1;
  schreibe(b, name, nr, werte);
  b.getRange(2, 1, nr - 1, werte.length).sort(name === 'Pausen' ? [{ column: 1, ascending: true }, { column: 3, ascending: true }] : [{ column: 1, ascending: true }]);
}

function schreibe(b, name, nr, werte) {
  if (nr > b.getMaxRows()) b.insertRowsAfter(b.getMaxRows(), 50);
  b.getRange(nr, 1, 1, werte.length).setNumberFormats([FORMATE[name]]).setValues([werte]);
}

function loescheZeilen(name, passt) {
  const b = blatt(name);
  zeilen(name).filter(passt).reverse().forEach((z) => {
    if (b.getMaxRows() <= 2) b.insertRowsAfter(b.getMaxRows(), 50); // die letzte freie Zeile lässt sich nicht löschen
    b.deleteRow(z.nr);
  });
}

function leseTage(von) {
  const tage = {};
  zeilen('Tage').forEach((z) => {
    const datum = datumIso(z.werte[0]);
    if (datum >= von) tage[datum] = { datum, beginn: zeitText(z.werte[2]), ende: zeitText(z.werte[3]), pausen: [] };
  });
  zeilen('Pausen').forEach((z) => {
    const tag = tage[datumIso(z.werte[0])];
    if (tag) tag.pausen.push({ art: z.werte[1] === ARTNAME.mittag ? 'mittag' : 'paeuschen', von: zeitText(z.werte[2]), bis: zeitText(z.werte[3]) });
  });
  return Object.keys(tage).sort().map((k) => tage[k]);
}

function speichereTag(roh, basis) {
  const tag = {
    datum: isoPflicht(roh.datum), beginn: zeitText(roh.beginn), ende: zeitText(roh.ende),
    pausen: (roh.pausen || []).slice(0, 50).map((p) => ({ art: p.art === 'mittag' ? 'mittag' : 'paeuschen', von: zeitText(p.von), bis: zeitText(p.bis) }))
  };
  const fehler = tag.beginn ? pruefeTag(tag) : '';
  if (fehler) return { fehler: 'zeiten', text: fehler };

  const alt = leseTage(tag.datum).find((t) => t.datum === tag.datum) || null;
  const jetztKennung = kennung(alt);
  if (jetztKennung !== kennung(tag)) {
    // Hat inzwischen ein anderes Gerät gestempelt, gewinnt die Tabelle
    if (typeof basis === 'string' && basis !== jetztKennung) return { konflikt: true, tag: alt };
    schreibeTag(tag);
  }
  let hinweis = '';
  try { planeHeute(tag); } catch (err) { hinweis = 'Gespeichert, aber der Kalender hat nicht reagiert: ' + err.message; }
  return { ok: true, hinweis };
}

function schreibeTag(tag) {
  loescheZeilen('Pausen', (z) => datumIso(z.werte[0]) === tag.datum);
  if (!tag.beginn) { loescheZeilen('Tage', (z) => datumIso(z.werte[0]) === tag.datum); return; }
  const s = stand(tag, 0), fertig = s.fertig;
  const soll = freiGrund(tag.datum, leseAbwesenheiten()) ? 0 : SOLL;
  const werte = [
    datumZahl(tag.datum), ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'][wochentag(tag.datum) - 1],
    zeitZahl(tag.beginn), zeitZahl(tag.ende),
    fertig ? s.mittag : '', fertig ? s.paeuschen : '',
    fertig ? s.gearbeitet / 1440 : '', fertig ? Math.round((s.gearbeitet - soll) / 60 * 100) / 100 : ''
  ];
  const da = zeilen('Tage').find((z) => datumIso(z.werte[0]) === tag.datum);
  if (da) schreibe(blatt('Tage'), 'Tage', da.nr, werte); else haengeAn('Tage', werte);
  tag.pausen.forEach((p) => haengeAn('Pausen', [datumZahl(tag.datum), ARTNAME[p.art], zeitZahl(p.von), zeitZahl(p.bis)]));
}

// ── Urlaub, Krankheit, freie Tage ──

function leseAbwesenheiten() {
  return zeilen('Abwesenheit').map((z) => ({ von: datumIso(z.werte[0]), bis: datumIso(z.werte[1]) || datumIso(z.werte[0]), art: z.werte[2] || 'Frei' }));
}

function trageAbwesenheitEin(a) {
  const von = isoPflicht(a.von), bis = isoPflicht(a.bis);
  if (bis < von) return { fehler: 'zeiten', text: 'Der letzte Tag liegt vor dem ersten.' };
  if (leseAbwesenheiten().some((x) => x.von <= bis && von <= x.bis)) return { fehler: 'zeiten', text: 'In diesem Zeitraum ist schon etwas eingetragen.' };
  const art = ['Urlaub', 'Krank', 'Frei'].indexOf(a.art) >= 0 ? a.art : 'Frei';
  haengeAn('Abwesenheit', [datumZahl(von), datumZahl(bis), art]);
  return nachAbwesenheit(von, bis);
}

function loescheAbwesenheit(a) {
  loescheZeilen('Abwesenheit', (z) => datumIso(z.werte[0]) === a.von && (datumIso(z.werte[1]) || a.von) === a.bis);
  return nachAbwesenheit(isoPflicht(a.von), isoPflicht(a.bis));
}

function nachAbwesenheit(von, bis) {
  leseTage(von).filter((t) => t.datum <= bis).forEach(schreibeTag); // Differenz neu rechnen
  let hinweis = '';
  try { planeMorgens(); } catch (err) { hinweis = 'Gespeichert, aber der Kalender hat nicht reagiert: ' + err.message; }
  return { ok: true, abwesenheiten: leseAbwesenheiten(), hinweis };
}

// ── Erinnerungen im Kalender ──

function heuteIso() { return Utilities.formatDate(new Date(), ZONE, 'yyyy-MM-dd'); }
function zeitpunkt(iso, minuten) {
  return Utilities.parseDate(iso + ' ' + alsUhrzeit(Math.min(minuten, 1439)), ZONE, 'yyyy-MM-dd HH:mm');
}
function merkliste() { return JSON.parse(PropertiesService.getScriptProperties().getProperty('TERMINE') || '{}'); }
function merke(liste) { PropertiesService.getScriptProperties().setProperty('TERMINE', JSON.stringify(liste)); }

// Google lehnt Kalenderänderungen ab, wenn sie zu schnell aufeinander folgen: kurz warten, erneut versuchen
function geduldig(schritt) {
  for (let versuch = 1; ; versuch++) {
    try { return schritt(); } catch (err) { if (versuch === 3) throw err; Utilities.sleep(versuch * 1500); }
  }
}

// Termin anlegen oder verschieben. Die Mitteilung kommt "vorlauf" Minuten vorher.
function setzeTermin(liste, name, iso, minuten, titel, vorlauf) {
  const start = zeitpunkt(iso, minuten), rest = (start.getTime() - Date.now()) / 60000;
  if (rest <= 5) { loescheTermin(liste, name); return; }
  const pop = rest > vorlauf ? vorlauf : 5, ende = new Date(start.getTime() + 5 * 60000);
  const alt = liste[name];
  if (alt && alt.start === start.getTime()) return;
  const kal = CalendarApp.getDefaultCalendar();
  let termin = null;
  if (alt) {
    try { termin = kal.getEventById(alt.id); if (termin) termin.setTime(start, ende); } catch (err) { termin = null; }
  }
  if (!termin) termin = geduldig(() => kal.createEvent(titel, start, ende));
  liste[name] = { id: termin.getId(), start: start.getTime(), datum: iso };
  geduldig(() => { termin.removeAllReminders(); termin.addPopupReminder(pop); });
}

function loescheTermin(liste, name) {
  if (!liste[name]) return;
  try { const t = CalendarApp.getDefaultCalendar().getEventById(liste[name].id); if (t) t.deleteEvent(); } catch (err) { /* schon weg */ }
  delete liste[name];
}

// Löscht ab heute alle Termine, die dieses Skript angelegt hat, auch doppelte
function raeumeKalenderAuf() {
  const eigene = [TITEL.morgen, TITEL.feierabend, TITEL.vergessen].concat(TESTTITEL), ab = zeitpunkt(heuteIso(), 0);
  CalendarApp.getDefaultCalendar().getEvents(ab, new Date(ab.getTime() + 60 * 86400000))
    .filter((t) => eigene.indexOf(t.getTitle()) >= 0)
    .forEach((t) => { geduldig(() => t.deleteEvent()); Utilities.sleep(500); });
  merke({});
}

function planeHeute(tag) {
  const heute = heuteIso();
  if (tag.datum !== heute) return;
  const liste = merkliste();
  try {
    if (tag.beginn) loescheTermin(liste, 'morgen:' + heute);
    if (!tag.beginn || tag.ende) {
      loescheTermin(liste, 'feierabend');
      loescheTermin(liste, 'vergessen');
      return;
    }
    // Läuft gerade eine Mittagspause, vorerst mit 30 Minuten rechnen
    const plan = { datum: tag.datum, beginn: tag.beginn, ende: '', pausen: tag.pausen.map((p) => ({ art: p.art, von: p.von, bis: p.bis || alsUhrzeit(inMinuten(p.von) + 30) })) };
    const ziel = stand(plan, 1439).ziel;
    setzeTermin(liste, 'feierabend', heute, ziel, TITEL.feierabend, VORLAUF);
    setzeTermin(liste, 'vergessen', heute, ziel + VERGESSEN - SOLL + 5, TITEL.vergessen, 5);
  } finally { merke(liste); }
}

function planeMorgens() {
  const heute = heuteIso(), liste = merkliste(), frei = leseAbwesenheiten();
  const gestempelt = leseTage(heute).some((t) => t.datum === heute && t.beginn);
  try {
    // Nur die nächsten drei Arbeitstage anlegen, der Nachtlauf ergänzt täglich
    for (let i = 0, angelegt = 0; i < 14; i++) {
      const iso = plusTage(heute, i), name = 'morgen:' + iso;
      if (freiGrund(iso, frei) || (i === 0 && gestempelt)) loescheTermin(liste, name);
      else if (angelegt < 3) {
        const neu = !liste[name];
        setzeTermin(liste, name, iso, inMinuten(MORGENS) + 5, TITEL.morgen, 5);
        if (liste[name]) angelegt++;
        if (neu && liste[name]) Utilities.sleep(1000);
      }
    }
    Object.keys(liste).filter((n) => liste[n].datum < heute).forEach((n) => loescheTermin(liste, n)); // Kalender sauber halten
  } finally { merke(liste); }
}

function nachts() {
  const sperre = LockService.getScriptLock();
  sperre.waitLock(20000);
  try { planeMorgens(); } finally { sperre.releaseLock(); }
}
