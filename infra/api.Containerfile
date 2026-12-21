# Build from the repo root:
#   podman build -f infra/api.Containerfile -t esim-tenant-api .

FROM docker.io/library/node:22.23.5-slim AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile --filter "@esim-tenant/api..."
# builds the API and the workspace packages it uses (contracts)
RUN pnpm --filter "@esim-tenant/api..." build
# the packages needed at run time only, without the build tools
RUN pnpm --filter @esim-tenant/api deploy --prod --legacy /out

FROM docker.io/library/node:22.23.5-slim
# OpenSSL is needed by the database migration tool that runs in this image later
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out/package.json ./
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /repo/apps/api/dist ./dist
USER node
EXPOSE 5100
# the worker uses the same image with: node dist/main.worker.js
CMD ["node", "dist/main.api.js"]
