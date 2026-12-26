// Kleiner Nachbau der benutzten Google-Dienste, um skript/Code.gs ohne Google zu prüfen.
const fs = require('fs'), vm = require('vm'), path = require('path');
function google() {
  let jetzt = Date.parse('2027-01-14T07:00:00+01:00');
  class Datum extends Date { constructor(...a) { a.length ? super(...a) : super(jetzt); } static now() { return jetzt; } }
  const props = {}, blaetter = {}, termine = {}; let nr = 0;
  const p2 = (n) => String(n).padStart(2, '0');
  const anzeige = (z) => {
    if (z.v === '' || z.v === undefined) return '';
    if (typeof z.v !== 'number') return String(z.v);
    if (z.f === 'dd.mm.yyyy') { const d = new Date((z.v - 25569) * 864e5); return `${p2(d.getUTCDate())}.${p2(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`; }
    if (z.f === 'hh:mm' || z.f === '[h]:mm') { const m = Math.round(z.v * 1440); return p2(Math.floor(m / 60)) + ':' + p2(m % 60); }
    return String(z.v);
  };
  class Blatt {
    constructor() { this.g = []; this.max = 1000; }
    zelle(r, c) { while (this.g.length < r) this.g.push([]); return (this.g[r - 1][c - 1] ||= { v: '', f: '' }); }
    getLastRow() { for (let i = this.g.length; i > 0; i--) if (this.g[i - 1].some((z) => z && z.v !== '')) return i; return 0; }
    getMaxRows() { return this.max; } insertRowsAfter(n, k) { this.max += k; } setFrozenRows() {}
    deleteRow(r) { this.g.splice(r - 1, 1); this.max--; }
    getDataRange() { return this.getRange(1, 1, Math.max(1, this.getLastRow()), 9); }
    getRange(r, c, h = 1, w = 1) {
      if (h < 1 || w < 1) throw new Error('Bereich muss mindestens eine Zeile haben');
      const b = this, je = (f) => { for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) f(b.zelle(r + i, c + j), i, j); return o; };
      const o = {
        setValues: (v) => { if (v.length !== h || v[0].length !== w) throw new Error('Größe passt nicht'); return je((z, i, j) => { z.v = v[i][j]; }); },
        setNumberFormats: (v) => { if (v.length !== h || v[0].length !== w) throw new Error('Größe passt nicht'); return je((z, i, j) => { z.f = v[i][j]; }); },
        setNumberFormat: (f) => je((z) => { z.f = f; }), setFontWeight: () => o,
        getDisplayValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => anzeige(b.zelle(r + i, c + j)))),
        sort: (s) => { const teil = b.g.slice(r - 1, r - 1 + h); teil.sort((x, y) => { for (const k of s) { const d = x[k.column - 1].v - y[k.column - 1].v; if (d) return d; } return 0; }); b.g.splice(r - 1, h, ...teil); }
      };
      return o;
    }
  }
  const mappe = { getId: () => 'T', getUrl: () => 'https://docs.google.com/spreadsheets/d/T', setSpreadsheetTimeZone() {}, toast() {}, getSheetByName: (n) => blaetter[n] || null, insertSheet: (n) => (blaetter[n] = new Blatt()) };
  const termin = (t) => ({ getId: () => t.id, getTitle: () => t.titel, setTime: (a, b) => { t.start = a.getTime(); t.ende = b.getTime(); }, removeAllReminders: () => { t.pop = []; }, addPopupReminder: (m) => { if (m < 5) throw new Error('mind. 5'); t.pop.push(m); }, deleteEvent: () => { delete termine[t.id]; } });
  let bremse = 0;
  const kal = { createEvent: (titel, a, b) => { if (bremse-- > 0) throw new Error('zu viele Kalendereinträge'); const t = { id: 'e' + ++nr, titel, start: a.getTime(), ende: b.getTime(), pop: [30] }; termine[t.id] = t; return termin(t); }, getEvents: (a, b) => Object.values(termine).filter((t) => t.start < b.getTime() && t.ende > a.getTime()).map(termin), getEventById: (id) => termine[id] ? termin(termine[id]) : null };
  const versatz = 36e5; // Januar: UTC+1
  const ctx = vm.createContext({
    console, Date: Datum, JSON, Math,
    SpreadsheetApp: { getActiveSpreadsheet: () => mappe, openById: () => mappe, flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
    ScriptApp: { getProjectTriggers: () => [], deleteTrigger() {}, newTrigger: () => { const o = {}; ['timeBased', 'everyDays', 'atHour', 'inTimezone', 'create'].forEach((k) => (o[k] = () => o)); return o; } },
    CalendarApp: { getDefaultCalendar: () => kal },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) },
    Utilities: { getUuid: () => '0123456789abcdef0123456789abcdef', sleep() {}, formatDate: () => new Date(jetzt + versatz).toISOString().slice(0, 10), parseDate: (s) => new Datum(Date.parse(s.replace(' ', 'T') + ':00Z') - versatz) }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../skript/Code.gs'), 'utf8'), ctx);
  const uhr = (ms) => new Date(ms + versatz).toISOString().slice(0, 16).replace('T', ' ');
  return {
    ctx, props, blaetter, bremse: (n) => { bremse = n; }, stelle: (s) => { jetzt = Date.parse(s + '+01:00'); }, js: (c) => vm.runInContext(c, ctx),
    post: (a) => JSON.parse(ctx.doPost({ postData: { contents: typeof a === 'string' ? a : JSON.stringify({ schluessel: props.SCHLUESSEL, ...a }) } }).t),
    termine: () => Object.values(termine).sort((a, b) => a.start - b.start).map((t) => `${uhr(t.start - t.pop[0] * 6e4)} ${t.titel}`),
    zeig: (n) => blaetter[n].getDataRange().getDisplayValues().filter((z) => z[0])
  };
}
module.exports = { google };
if (require.main === module) { // für den Browser-Test
  const g = google(); g.ctx.einrichten();
  require('http').createServer((q, r) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => {
    if (q.url.startsWith('/uhr')) { g.stelle(decodeURIComponent(q.url.split('?')[1])); r.end('ok'); }
    else if (q.url === '/zustand') r.end(JSON.stringify({ termine: g.termine(), tage: g.zeig('Tage'), pausen: g.zeig('Pausen') }));
    else r.end(JSON.stringify(g.post(b)));
  }); }).listen(8099);
}
