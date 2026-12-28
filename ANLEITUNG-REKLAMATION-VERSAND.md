# Anleitung: Reklamation, Widerruf und Sendungsverfolgung einrichten

Die Seiten `service.html` und `widerruf.html` funktionieren sofort. Bis der Worker aktualisiert ist, öffnen die Formulare eine fertige E-Mail, und die Sendungsverfolgung verlinkt zu DHL. Mit diesen Schritten läuft alles direkt auf der Website.

**Wichtig:** Die automatische Eingangsbestätigung beim Widerruf ist gesetzlich vorgeschrieben (§ 356a BGB). Schritt 1 daher möglichst bald erledigen.

## Schritt 1: Worker aktualisieren

1. Cloudflare-Dashboard → **Workers & Pages** → `studio-rb-ai` → **Edit code**.
2. Den ganzen Inhalt durch den aktuellen Inhalt von `cf-worker/index.js` ersetzen → **Deploy**.
3. Unter **Settings → Variables and Secrets** prüfen, ob `RESEND_API_KEY` vorhanden ist. Falls nicht: siehe `ANLEITUNG-3D-DRUCK-ANFRAGE.md`, Schritte 1, 2 und 4.

## Schritt 2: DHL-Schlüssel holen (kostenlos, 250 Abfragen pro Tag)

1. Auf [developer.dhl.com](https://developer.dhl.com) registrieren.
2. Eine App anlegen und die API **Shipment Tracking – Unified** auswählen.
3. Nach der Freigabe den **API Key** kopieren.
4. Im Worker unter **Settings → Variables and Secrets → Add**: Name `DHL_API_KEY`, Typ **Secret**, Wert = API Key. Den Schlüssel nirgendwo im Chat eintragen.

## Schritt 3: Testen

1. `studio-rb.net/service.html`: Test-Reklamation mit der eigenen E-Mail-Adresse senden. Es müssen zwei Mails ankommen, eine an `bestellung@studio-rb.net` und eine an die eingegebene Adresse.
2. `studio-rb.net/widerruf.html`: genauso testen.
3. Eine echte Sendungsnummer bei „Sendung verfolgen“ eingeben.

## Im Alltag

In die Versandmail an Kunden diesen Link setzen, dann öffnet sich direkt der Status:
`https://studio-rb.net/service.html?sendung=SENDUNGSNUMMER`
