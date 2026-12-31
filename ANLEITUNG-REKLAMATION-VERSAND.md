# Anleitung: Reklamation, Widerruf und Sendungsverfolgung einrichten

Die Seiten `service.html` und `widerruf.html` funktionieren sofort. Ist der Worker nicht erreichbar, öffnen die Formulare eine fertige E-Mail. Die Sendungsverfolgung führt immer direkt zur DHL-Seite.

**Wichtig:** Die automatische Eingangsbestätigung beim Widerruf ist gesetzlich vorgeschrieben (§ 356a BGB). Schritt 1 daher möglichst bald erledigen.

## Schritt 1: Worker aktualisieren

1. Cloudflare-Dashboard → **Workers & Pages** → `studio-rb-ai` → **Edit code**.
2. Den ganzen Inhalt durch den aktuellen Inhalt von `cf-worker/index.js` ersetzen → **Deploy**.
3. Unter **Settings → Variables and Secrets** prüfen, ob `RESEND_API_KEY` vorhanden ist. Falls nicht: siehe `ANLEITUNG-3D-DRUCK-ANFRAGE.md`, Schritte 1, 2 und 4.

## Schritt 2: DHL-Statusabfrage (zurückgestellt)

DHL hat den API-Zugang im Dezember 2026 abgelehnt. Der Pfad `/track` im Worker bleibt ungenutzt liegen, ein `DHL_API_KEY` ist nicht nötig.

## Schritt 3: Testen

1. `studio-rb.net/service.html`: Test-Reklamation mit der eigenen E-Mail-Adresse senden. Es müssen zwei Mails ankommen, eine an `bestellung@studio-rb.net` und eine an die eingegebene Adresse.
2. `studio-rb.net/widerruf.html`: genauso testen.
3. Eine echte Sendungsnummer bei „Sendung verfolgen“ eingeben.

## Im Alltag

In die Versandmail an Kunden diesen Link setzen, dann ist die Nummer auf der Hilfe-Seite schon eingetragen:
`https://studio-rb.net/service.html?sendung=SENDUNGSNUMMER`
