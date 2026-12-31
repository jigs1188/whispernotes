FROM node:22-slim

WORKDIR /app

COPY package.json ./
COPY server/package.json server/package-lock.json* ./server/
COPY client/package.json client/package-lock.json* ./client/

RUN npm --prefix server install --omit=dev && npm --prefix client install

COPY server ./server
COPY client ./client

RUN npm --prefix client run build

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

CMD ["node", "server/index.js"]
