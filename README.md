# Arbeitszeit

Stempel-App fürs iPhone und den PC. Die Zeiten liegen in einer Google-Tabelle, die Erinnerungen kommen aus dem Google Kalender.

- `docs/`: die App (wird von GitHub Pages ausgeliefert)
- `skript/Code.gs`: das Skript für die Google-Tabelle
- `test/`: Prüfungen, Start mit `node --test test/pruefe.test.js`

## Google einrichten

1. Auf https://sheets.new eine neue Tabelle anlegen und „Arbeitszeit“ nennen.
2. **Erweiterungen > Apps Script** öffnen, den vorhandenen Text löschen, den Inhalt von `skript/Code.gs` einfügen und speichern.
3. Im linken Menü **Projekteinstellungen** die Zeitzone auf Berlin stellen.
4. Die Tabelle neu laden. Oben erscheint das Menü **Arbeitszeit**. Dort **1. Einrichten** wählen.
5. Google fragt nach Berechtigungen und warnt, dass die App nicht überprüft wurde. Das ist dein eigenes Skript: **Erweitert** wählen und fortfahren. Danach **1. Einrichten** noch einmal wählen, falls keine Fertig-Meldung kam.
6. Auf dem iPhone die App **Google Kalender** installieren, mit demselben Konto anmelden und Mitteilungen erlauben.
7. **2. Mitteilung testen** wählen. Nach etwa 3 und etwa 5 Minuten sollte je eine Mitteilung kommen. Die beiden Testtermine danach löschen.

## App verbinden

1. In Apps Script **Bereitstellen > Neue Bereitstellung**, Typ **Web-App**. Ausführen als: **Ich**. Zugriff: **Jeder**. Die Web-App-URL kopieren.
2. In der Tabelle **Arbeitszeit > 3. Verbindungscode anzeigen**, die URL einfügen und den Code kopieren.
3. Die App-Adresse in Safari öffnen, **Teilen > Zum Home-Bildschirm**, die App vom Home-Bildschirm starten und den Code einfügen.

„Jeder“ heißt: Die Adresse ist erreichbar, aber ohne den Schlüssel im Verbindungscode gibt das Skript nichts heraus. Den Code nicht weitergeben und nicht in dieses Repository legen.

## Gut zu wissen

- Zeiten am besten in der App korrigieren. Änderungen an Beginn, Ende und Pausen direkt in der Tabelle übernimmt die App, rechnet Arbeitszeit und Differenz dort aber erst beim nächsten Speichern neu.
- Nach einer Änderung an `Code.gs`: **Bereitstellen > Bereitstellungen verwalten > Bearbeiten > Neue Version**. So bleibt die URL gleich.
- Arbeit über Mitternacht hinaus wird nicht unterstützt.
