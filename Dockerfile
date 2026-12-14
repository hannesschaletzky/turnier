# syntax=docker/dockerfile:1

# Node ohne Abhängigkeiten: der Server (server/) liefert die Seite (site/) aus und speichert in SQLite (node:sqlite).
FROM node:26.13.1-alpine3.24
ENV NODE_ENV=production PORT=3000 DB_PATH=/data/turnier.db
WORKDIR /app
COPY package.json ./
COPY server ./server
COPY site ./site
# SQLite-Datei liegt im Volume /data. Der Ordner gehört node, damit ein neues Volume die Rechte übernimmt
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 3000
CMD ["node", "server/server.js"]
