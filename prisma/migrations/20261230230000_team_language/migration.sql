-- Sprache von Dashboard und Mails, die jede Person für sich wählt. Wer schon dabei ist, bleibt bei Deutsch.
ALTER TABLE "User" ADD COLUMN "language" "Language" NOT NULL DEFAULT 'DE';

-- Englische Fassung der Einträge im Protokoll. Ältere gibt es nur auf Deutsch.
ALTER TABLE "Activity" ADD COLUMN "textEn" TEXT;
