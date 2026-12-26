const { test } = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const { google } = require('./nachbau');
const T = (beginn, ende = '', pausen = [], datum = '2027-01-14') => ({ datum, beginn, ende, pausen });
const P = (art, von, bis = '') => ({ art, von, bis });
const neu = () => { const g = google(); g.ctx.einrichten(); return g; };

test('Code.gs enthält dieselben Rechenregeln wie die App', () => {
  assert.ok(fs.readFileSync(path.join(__dirname, '../skript/Code.gs'), 'utf8').startsWith(fs.readFileSync(path.join(__dirname, '../docs/logik.js'), 'utf8')));
});
test('Mittag wird abgezogen, Päuschen nicht', () => {
  const g = neu(), s = g.ctx.stand(T('07:45', '', [P('paeuschen', '09:40', '09:50'), P('mittag', '12:15', '12:50')]), 14 * 60 + 50);
  assert.equal(s.gearbeitet, 390); assert.equal(s.ziel, 16 * 60 + 20);
});
test('Feiertage in NRW 2027', () => {
  const f = neu().ctx.feiertag;
  assert.deepEqual(['2027-03-26', '2027-03-29', '2027-05-06', '2027-05-17', '2027-05-27', '2027-10-03', '2027-01-14'].map(f),
    ['Karfreitag', 'Ostermontag', 'Christi Himmelfahrt', 'Pfingstmontag', 'Fronleichnam', 'Tag der Deutschen Einheit', '']);
});
test('Morgens um 08:15 von Montag bis Freitag', () => {
  const m = neu().termine();
  assert.equal(m.length, 3); assert.match(m[0], /^2027-01-14 08:15 Schon/); assert.match(m[2], /^2027-01-18 08:15/);
});
test('Ein ganzer Tag: Erinnerungen wandern mit', () => {
  const g = neu(), heute = () => g.termine().filter((t) => t.startsWith('2027-01-14'));
  let basis = '';
  const s = (uhr, tag) => { g.stelle('2027-01-14T' + uhr); const a = g.post({ aktion: 'tag', tag, basis }); assert.ok(a.ok, JSON.stringify(a)); basis = g.ctx.kennung(tag); };
  s('07:45', T('07:45'));
  assert.deepEqual(heute(), ['2027-01-14 15:25 8 Stunden erreicht', '2027-01-14 16:45 Arbeitest du noch? Arbeitsende stempeln']);
  s('09:50', T('07:45', '', [P('paeuschen', '09:40', '09:50')])); assert.match(heute()[0], /15:25/);
  s('12:15', T('07:45', '', [P('paeuschen', '09:40', '09:50'), P('mittag', '12:15')])); assert.match(heute()[0], /15:55/);
  s('12:50', T('07:45', '', [P('paeuschen', '09:40', '09:50'), P('mittag', '12:15', '12:50')]));
  assert.match(heute()[0], /16:00/); assert.match(heute()[1], /17:20/); assert.equal(heute().length, 2);
  s('16:30', T('07:45', '16:30', [P('paeuschen', '09:40', '09:50'), P('mittag', '12:15', '12:50')]));
  assert.equal(heute().length, 0);
  assert.deepEqual(g.zeig('Tage')[1].slice(0, 8), ['14.01.2027', 'Do', '07:45', '16:30', '35', '10', '08:10', '0.17']);
  assert.equal(g.zeig('Pausen').length, 3);
  g.stelle('2027-01-14T18:00');
  const l = g.post({ aktion: 'laden', von: '2027-01-01' });
  assert.equal(g.ctx.kennung(l.tage[0]), basis);
});
test('Anderes Gerät war schneller: Tabelle gewinnt; Wiederholung schadet nicht', () => {
  const g = neu(); g.stelle('2027-01-14T08:00');
  g.post({ aktion: 'tag', tag: T('07:45'), basis: '' });
  assert.ok(g.post({ aktion: 'tag', tag: T('07:45'), basis: '' }).ok);
  const a = g.post({ aktion: 'tag', tag: T('08:00'), basis: '' });
  assert.ok(a.konflikt); assert.equal(a.tag.beginn, '07:45');
});
test('Urlaub nimmt Erinnerungen weg, Löschen bringt sie zurück', () => {
  const g = neu();
  assert.ok(g.post({ aktion: 'abwesend', von: '2027-01-18', bis: '2027-01-22', art: 'Urlaub' }).ok);
  assert.equal(g.termine().filter((t) => /01-(18|19|20|21|22)/.test(t)).length, 0);
  assert.equal(g.post({ aktion: 'abwesend', von: '2027-01-22', bis: '2027-01-25', art: 'Frei' }).fehler, 'zeiten');
  assert.equal(g.post({ aktion: 'abwesendLoeschen', von: '2027-01-18', bis: '2027-01-22' }).abwesenheiten.length, 0);
  assert.ok(g.termine().some((t) => t.startsWith('2027-01-18 08:15')));
});
test('Nachtlauf plant weiter und räumt alte Termine weg', () => {
  const g = neu(); g.stelle('2027-01-20T03:00'); g.ctx.nachts();
  const m = g.termine(); assert.match(m[0], /^2027-01-20/); assert.equal(m.length, 3);
});
test('Falscher Schlüssel und unmögliche Zeiten werden abgewiesen', () => {
  const g = neu();
  assert.equal(g.post({ schluessel: 'x', aktion: 'laden', von: '2027-01-01' }).fehler, 'schluessel');
  assert.equal(g.post('{}').fehler, 'schluessel');
  assert.equal(g.post({ aktion: 'tag', tag: T('09:00', '08:00') }).fehler, 'zeiten');
  assert.equal(g.post({ aktion: 'tag', tag: T('08:00', '16:00', [P('mittag', '12:00', '12:30'), P('paeuschen', '12:20', '12:40')]) }).fehler, 'zeiten');
});
test('Bremst Google den Kalender, klappt das Einrichten trotzdem', () => {
  const g = google(); g.bremse(2); g.ctx.einrichten(); assert.equal(g.termine().length, 3);
  const h = google(); h.bremse(99); h.ctx.einrichten(); assert.ok(h.props.SCHLUESSEL); assert.equal(h.termine().length, 0);
  h.bremse(0); h.ctx.nachts(); assert.equal(h.termine().length, 3);
});
test('Einrichten räumt doppelte Termine auf und lässt fremde in Ruhe', () => {
  const g = neu(); g.props.TERMINE = '{}'; g.ctx.planeMorgens();
  assert.equal(g.termine().length, 6);
  g.js("CalendarApp.getDefaultCalendar().createEvent('Zahnarzt', new Date(Date.now() + 9e6), new Date(Date.now() + 1e7))");
  g.ctx.testMitteilung();
  g.ctx.einrichten();
  assert.equal(g.termine().length, 4); assert.ok(g.termine().some((t) => t.endsWith('Zahnarzt')));
});
test('Einrichten mitten am Tag behält die Feierabend-Erinnerung', () => {
  const g = neu(); g.stelle('2027-01-14T08:00'); g.post({ aktion: 'tag', tag: T('07:45'), basis: '' });
  g.ctx.einrichten();
  assert.equal(g.termine().filter((t) => t.includes('15:25 8 Stunden erreicht')).length, 1);
});
