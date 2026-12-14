# syntax=docker/dockerfile:1

# Eine statische Seite, kein Build-Schritt: Caddy liefert site/ aus.
FROM caddy:2.11.9-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY site /srv
EXPOSE 80
