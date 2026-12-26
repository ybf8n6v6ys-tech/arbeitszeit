// Rechenregeln der Arbeitszeit. Dieser Block steht wortgleich auch oben in
// skript/Code.gs, damit App und Google-Skript immer dasselbe rechnen.
// Ein Tag: { datum:'2027-01-14', beginn:'07:45', ende:'', pausen:[{art,von,bis}] }
// art ist 'mittag' (wird abgezogen) oder 'paeuschen' (zählt als Arbeitszeit).

const SOLL = 480;        // 8 Stunden in Minuten
const VORLAUF = 20;      // Mitteilung so viele Minuten vor SOLL
const VERGESSEN = 540;   // ab 9 Stunden: "Arbeitest du noch?"
const MORGENS = '08:15'; // Erinnerung, wenn noch nicht gestempelt

function inMinuten(uhrzeit) {
  const t = /^(\d{1,2}):(\d{2})/.exec(uhrzeit || '');
  return t ? Number(t[1]) * 60 + Number(t[2]) : null;
}

function alsUhrzeit(minuten) {
  const m = ((Math.round(minuten) % 1440) + 1440) % 1440;
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
}

function alsDauer(minuten) {
  const m = Math.abs(Math.round(minuten));
  return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0');
}

function plusTage(iso, anzahl) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + anzahl);
  return d.toISOString().slice(0, 10);
}

function wochentag(iso) { // 1 = Montag … 7 = Sonntag
  return new Date(iso + 'T12:00:00Z').getUTCDay() || 7;
}

// Gesetzliche Feiertage in Nordrhein-Westfalen
function feiertag(iso) {
  const j = Number(iso.slice(0, 4));
  const fest = {
    '01-01': 'Neujahr', '05-01': 'Tag der Arbeit', '10-03': 'Tag der Deutschen Einheit',
    '11-01': 'Allerheiligen', '12-25': '1. Weihnachtstag', '12-26': '2. Weihnachtstag'
  }[iso.slice(5)];
  if (fest) return fest;
  // Ostersonntag nach Meeus/Jones/Butcher
  const a = j % 19, b = Math.floor(j / 100), c = j % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const monat = Math.floor((h + l - 7 * m + 114) / 31), tag = (h + l - 7 * m + 114) % 31 + 1;
  const ostern = j + '-' + String(monat).padStart(2, '0') + '-' + String(tag).padStart(2, '0');
  const beweglich = [[-2, 'Karfreitag'], [1, 'Ostermontag'], [39, 'Christi Himmelfahrt'],
    [50, 'Pfingstmontag'], [60, 'Fronleichnam']];
  for (const [abstand, name] of beweglich) if (plusTage(ostern, abstand) === iso) return name;
  return '';
}

// Warum an diesem Tag keine Arbeit ansteht; '' an einem normalen Arbeitstag
function freiGrund(iso, abwesenheiten) {
  if (wochentag(iso) > 5) return 'Wochenende';
  const f = feiertag(iso);
  if (f) return f;
  const a = (abwesenheiten || []).find((x) => x.von <= iso && iso <= x.bis);
  return a ? a.art : '';
}

// Stand eines Tages zur Uhrzeit jetzt (Minuten seit Mitternacht)
function stand(tag, jetzt) {
  const beginn = inMinuten(tag && tag.beginn);
  if (beginn === null) return null;
  const ende = inMinuten(tag.ende);
  const bis = ende === null ? Math.max(jetzt, beginn) : ende;
  let mittag = 0, paeuschen = 0, offen = null;
  for (const p of tag.pausen) {
    const von = inMinuten(p.von), pEnde = inMinuten(p.bis);
    if (pEnde === null && ende === null) offen = p;
    const dauer = Math.max(0, Math.min(pEnde === null ? bis : pEnde, bis) - von);
    if (p.art === 'mittag') mittag += dauer; else paeuschen += dauer;
  }
  const gearbeitet = Math.max(0, bis - beginn - mittag);
  return { beginn, bis, mittag, paeuschen, offen, gearbeitet, fertig: ende !== null, ziel: beginn + SOLL + mittag };
}

// Fehlermeldung für unmögliche Zeiten, sonst ''
function pruefeTag(tag) {
  const b = inMinuten(tag.beginn), e = inMinuten(tag.ende);
  if (b === null) return 'Der Arbeitsbeginn fehlt.';
  if (e !== null && e <= b) return 'Das Arbeitsende muss nach dem Arbeitsbeginn liegen.';
  const ps = tag.pausen.map((p) => ({ art: p.art, von: inMinuten(p.von), bis: inMinuten(p.bis) }));
  ps.sort((x, y) => x.von - y.von);
  let vorher = b;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i], name = p.art === 'mittag' ? 'Mittagspause' : 'Päuschen';
    if (p.von === null) return name + ': Der Anfang fehlt.';
    if (p.bis === null && (e !== null || i < ps.length - 1)) return name + ': Das Ende fehlt.';
    if (p.bis !== null && p.bis <= p.von) return name + ': Das Ende muss nach dem Anfang liegen.';
    if (p.von < b) return name + ' liegt vor dem Arbeitsbeginn.';
    if (p.von < vorher) return 'Zwei Pausen überschneiden sich.';
    if (e !== null && p.bis > e) return name + ' geht über das Arbeitsende hinaus.';
    vorher = p.bis;
  }
  return '';
}

// Vergleichbare Schreibweise eines Tages, um Änderungen anderer Geräte zu erkennen
function kennung(tag) {
  if (!tag || !tag.beginn) return '';
  const ps = tag.pausen.map((p) => [p.art, p.von, p.bis || ''].join('-')).sort();
  return [tag.datum, tag.beginn, tag.ende || ''].concat(ps).join('|');
}
