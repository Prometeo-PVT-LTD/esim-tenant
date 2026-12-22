# Build from the repo root:
#   podman build -f infra/api.Containerfile -t esim-tenant-api .
# Add --build-arg APP_VERSION=<image tag> to set the version that GET /internal/v1/status
# reports. The image workflows pass their tag; a local build reports "dev".

FROM docker.io/library/node:22.23.5-slim AS build
# OpenSSL here too: the migration tool picks its engine to match the OpenSSL it finds
# at install time, and it must match the OpenSSL in the final image
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*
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
# OpenSSL is needed by the database migration tool (the migrate command)
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
# Set here, in the final stage, so a new version does not rebuild the earlier steps.
# The RUN line is needed: Podman's build cache does not see the value in ENV alone and
# could reuse a layer holding an older version; it does see build arguments a RUN uses.
ARG APP_VERSION=dev
RUN echo "APP_VERSION=$APP_VERSION"
ENV APP_VERSION=$APP_VERSION
WORKDIR /app
COPY --from=build /out/package.json ./
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /repo/apps/api/dist ./dist
# for the migrate command: the migration tool's settings, the schema and the migrations
COPY --from=build /repo/apps/api/prisma.config.ts ./
COPY --from=build /repo/apps/api/prisma ./prisma
USER node
EXPOSE 5100
# the worker uses the same image with: node dist/main.worker.js
# the migrate command: node dist/migrate.js (applies pending migrations, prints the schema version)
CMD ["node", "dist/main.api.js"]
