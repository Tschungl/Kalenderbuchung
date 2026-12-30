#!/usr/bin/env bash
# Richtet die App auf einem Server ein: fragt das Nötigste ab, erzeugt Schlüssel und Passwörter und schreibt alles in .env.
# Lässt sich jederzeit wiederholen. Gefragt wird nur, was noch fehlt, vorhandene Werte bleiben.
set -euo pipefail
cd "$(dirname "$0")"
umask 077 # in .env stehen Passwörter, sie darf nur ihr Besitzer lesen

neu=false
if [ ! -f .env ]; then
  cp .env.example .env
  neu=true
fi

# Wert einer Einstellung, ohne Anführungszeichen
lies() { sed -n "s/^$1=//p" "${2:-.env}" | tail -n 1 | sed -e "s/^'\(.*\)'\$/\1/" -e 's/^"\(.*\)"$/\1/' -e "s/\\\\'/'/g"; }

setze() {
  local wert=$2
  # In einfachen Anführungszeichen nimmt Docker Compose auch $, # und Leerzeichen wörtlich
  case $wert in *[!A-Za-z0-9_./:@,+=-]*) wert="'${wert//\'/\\\'}'" ;; esac
  NAME="$1=" ZEILE="$1=$wert" awk '
    index($0, ENVIRON["NAME"]) == 1 { if (!da) print ENVIRON["ZEILE"]; da = 1; next }
    { print }
    END { if (!da) print ENVIRON["ZEILE"] }' .env > .env.neu
  mv .env.neu .env
}

# Leer oder noch so, wie es in der Vorlage steht
fehlt() { local wert; wert=$(lies "$1"); [ -z "$wert" ] || [ "$wert" = "$(lies "$1" .env.example)" ]; }

frage() { # frage <Einstellung> <Text>
  fehlt "$1" || return 0
  local wert=
  read -r -p "  $2: " wert || true
  if [ -n "$wert" ]; then setze "$1" "$wert"; fi
}

geheim() { # wie frage, die Eingabe bleibt unsichtbar
  fehlt "$1" || return 0
  local wert=
  read -r -s -p "  $2 (Eingabe unsichtbar): " wert || true
  echo
  if [ -n "$wert" ]; then setze "$1" "$wert"; fi
}

ja() { # ja <Text>, leere Eingabe heißt ja
  local antwort=
  read -r -p "  $1 [J/n] " antwort || true
  case $antwort in [nN]*) return 1 ;; esac
}

zufall() { head -c 32 /dev/urandom | base64 | tr -d '\n'; }

echo "Kalenderbuchung einrichten. Was du noch nicht hast, mit der Eingabetaste überspringen und später nachholen."

echo
echo "Adresse"
if fehlt APP_URL; then
  read -r -p "  Unter welcher Adresse soll die App laufen, z.B. termine.firma.de: " adresse || true
  adresse=${adresse%/}
  case $adresse in
    "") ;;
    http://* | https://*) setze APP_URL "$adresse" ;;
    *) setze APP_URL "https://$adresse" ;;
  esac
fi
url=$(lies APP_URL)
case $url in
  https://*)
    if $neu; then
      echo "  HTTPS-Zertifikate kann die App selbst holen. Nein, wenn auf dem Server schon ein Reverse Proxy läuft (z.B. Traefik, nginx, Cloudflare Tunnel)."
      if ja "Zertifikate selbst holen?"; then
        setze COMPOSE_PROFILES proxy
        setze APP_DOMAIN "${url#https://}"
        setze APP_BIND 127.0.0.1
        frage ACME_EMAIL "E-Mail-Adresse für Hinweise zu den Zertifikaten"
      else
        echo "  Dann soll der Reverse Proxy auf Port 3000 dieses Servers zeigen."
      fi
    fi
    ;;
esac

# Schlüssel nur erzeugen, solange nichts damit gespeichert ist. Ein neuer Wert würde alle Zugänge unlesbar machen.
if fehlt AUTH_SECRET; then
  setze AUTH_SECRET "$(zufall)"
  if fehlt ENCRYPTION_KEY; then setze ENCRYPTION_KEY "$(zufall)"; fi
fi
if $neu; then setze POSTGRES_PASSWORD "$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"; fi

if fehlt AUTH_GOOGLE_ID || fehlt AUTH_GOOGLE_SECRET; then
  echo
  echo "Anmeldung und Kalender mit Google (Schritt für Schritt: README, „Google einrichten“)"
  echo "  Weiterleitungs-URI bei Google: $url/api/auth/callback/google"
  frage AUTH_GOOGLE_ID "Client-ID"
  if ! fehlt AUTH_GOOGLE_ID; then geheim AUTH_GOOGLE_SECRET "Clientschlüssel"; fi
fi

if fehlt AUTH_MICROSOFT_ENTRA_ID_ID || fehlt AUTH_MICROSOFT_ENTRA_ID_SECRET; then
  echo
  echo "Anmeldung und Kalender mit Microsoft 365 oder Outlook (freiwillig, README, „Microsoft einrichten“)"
  echo "  Umleitungs-URI im Azure Portal: $url/api/auth/callback/microsoft-entra-id"
  frage AUTH_MICROSOFT_ENTRA_ID_ID "Anwendungs-ID"
  if ! fehlt AUTH_MICROSOFT_ENTRA_ID_ID; then geheim AUTH_MICROSOFT_ENTRA_ID_SECRET "Wert des Clientschlüssels"; fi
fi

if fehlt SMTP_HOST || fehlt MAIL_FROM; then
  echo
  echo "Mailversand für Bestätigungen und Erinnerungen"
  frage SMTP_HOST "Mailserver, z.B. smtp.firma.de"
  if ! fehlt SMTP_HOST; then
    frage SMTP_PORT "Port (leer = 587)"
    frage SMTP_USER "Benutzername"
    geheim SMTP_PASSWORD "Passwort"
    frage MAIL_FROM "Absender-Adresse, z.B. termine@firma.de"
  fi
fi

if fehlt SIGNUP_ALLOWED || fehlt OPERATOR_EMAILS || fehlt ANTHROPIC_API_KEY || fehlt IMPRINT_URL || fehlt PRIVACY_URL; then
  echo
  echo "Weitere Angaben"
  frage SIGNUP_ALLOWED "Wer darf eigene Organisationen anlegen? Domains oder E-Mail-Adressen mit Komma, z.B. firma.de (leer = alle)"
  frage OPERATOR_EMAILS "Deine eigene E-Mail-Adresse, damit du im Dashboard die Seite „Betrieb“ siehst"
  frage IMPRINT_URL "Link zum Impressum"
  frage PRIVACY_URL "Link zur Datenschutzerklärung"
  geheim ANTHROPIC_API_KEY "Schlüssel für den KI-Assistenten von console.anthropic.com, freiwillig"
fi

cat <<ENDE

Gespeichert in .env. Bewahre eine Kopie davon getrennt vom Server auf, ohne sie sind gesicherte Kalender-Zugänge nicht lesbar.

  Starten:  docker compose up -d
  Prüfen:   docker compose exec app node pruefen.mjs
ENDE
