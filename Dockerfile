# ---- Abhängigkeiten ----
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

# ---- Build ----
FROM node:24-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NODE_OPTIONS=--max-old-space-size=4096
RUN npx prisma generate && npm run build

# ---- Laufzeit ----
FROM node:24-alpine AS run
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
RUN addgroup -S app && adduser -S app -G app
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/prisma ./prisma
COPY pruefen.mjs ./
COPY --from=build /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
# Prisma-CLI mit allen Abhängigkeiten getrennt installieren, nur für die Migrationen.
# Prisma verlangt von "effect" und "deepmerge-ts" Versionen mit bekannten Lücken, deshalb hier wie in package.json die behobenen.
RUN mkdir /opt/prisma \
    && echo '{"private":true,"dependencies":{"prisma":"6.19.3"},"overrides":{"effect":"^3.22.6","deepmerge-ts":"^8.0.3"}}' > /opt/prisma/package.json \
    && npm install --prefix /opt/prisma --no-package-lock --no-audit --no-fund \
    && chown -R app:app /opt/prisma
USER app
# Welcher Stand läuft, steht im Dashboard unter „Betrieb“. Erst hier, sonst müsste jedes Mal alles neu gebaut werden.
ARG APP_VERSION=
ENV APP_VERSION=$APP_VERSION
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s CMD wget -qO /dev/null "http://127.0.0.1:$PORT/api/health" || exit 1
# Datenbank-Migrationen beim Start anwenden, dann App starten.
# "exec" reicht das Stopp-Signal an die App weiter, damit sie laufende Anfragen noch abschließt.
CMD ["sh", "-c", "node /opt/prisma/node_modules/prisma/build/index.js migrate deploy && exec node server.js"]
