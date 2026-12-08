FROM node:22.22.2-bookworm-slim AS build
WORKDIR /workspace
RUN corepack enable
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/business-web/package.json apps/business-web/
COPY packages/api-client/package.json packages/api-client/
COPY packages/api-contracts/package.json packages/api-contracts/
COPY packages/config/package.json packages/config/
COPY packages/ui-web/package.json packages/ui-web/
COPY packages/design-tokens/package.json packages/design-tokens/
RUN pnpm --filter @businessos/business-web... install --frozen-lockfile
COPY apps/business-web/ apps/business-web/
COPY packages/api-client/ packages/api-client/
COPY packages/api-contracts/ packages/api-contracts/
COPY packages/config/ packages/config/
COPY packages/ui-web/ packages/ui-web/
COPY packages/design-tokens/ packages/design-tokens/
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @businessos/business-web build --webpack

FROM node:22.22.2-bookworm-slim
WORKDIR /workspace
COPY --from=build /workspace/node_modules ./node_modules
COPY --from=build /workspace/apps/business-web ./apps/business-web
COPY --from=build /workspace/packages/api-client ./packages/api-client
COPY --from=build /workspace/packages/api-contracts ./packages/api-contracts
COPY --from=build /workspace/packages/config ./packages/config
COPY --from=build /workspace/packages/ui-web ./packages/ui-web
COPY --from=build /workspace/packages/design-tokens ./packages/design-tokens
USER node
WORKDIR /workspace/apps/business-web
CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0", "--port", "3000"]
