# Stage 1: build web and server
FROM node:25-alpine AS build
WORKDIR /app

COPY server/package*.json server/
COPY web/package*.json web/
RUN npm ci --prefix server && npm ci --prefix web

COPY server server
COPY web web

# Vite bakes this value into the bundle at build time
ARG VITE_COPILOT_TOKEN_ENDPOINT=""
ENV VITE_COPILOT_TOKEN_ENDPOINT=$VITE_COPILOT_TOKEN_ENDPOINT

RUN npm run build --prefix server && npm run build --prefix web

# Stage 2: runtime image with production dependencies only
FROM node:25-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3001

COPY server/package*.json server/
RUN npm ci --omit=dev --prefix server

COPY --from=build /app/server/dist server/dist
COPY --from=build /app/server/openapi.yaml server/openapi.yaml
COPY --from=build /app/web/dist web/dist

USER node
EXPOSE 3001
CMD ["node", "server/dist/index.js"]
