FROM node:24-alpine AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS dependencies
COPY package.json package-lock.json ./
RUN npm ci

FROM dependencies AS development
COPY . .
CMD ["npm", "run", "dev", "--", "--hostname", "0.0.0.0"]

FROM dependencies AS migration
COPY tsconfig.json ./
COPY src/db ./src/db
COPY drizzle ./drizzle
USER node
CMD ["npm", "run", "db:migrate"]

FROM dependencies AS build
ENV BUILD_STANDALONE=1
COPY . .
RUN mkdir -p public && npm run build

FROM dependencies AS worker
COPY tsconfig.json ./
COPY src ./src
USER node
CMD ["node", "--import", "tsx", "src/workers/invoice-delivery.ts"]

FROM base AS production
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
