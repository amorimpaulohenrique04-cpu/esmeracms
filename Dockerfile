# Imagem do CMS para a Railway (ou qualquer hospedagem de contêiner).
# Segredos entram só na execução; nenhum é gravado na imagem.
FROM node:24-alpine AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS builder
RUN apk add --no-cache libc6-compat && npm install -g pnpm@11.24.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm install --frozen-lockfile
COPY . .
# A configuração exige estas variáveis para carregar, mas a compilação não acessa o banco.
# O endereço público fica gravado no painel, por isso precisa existir aqui.
ARG NEXT_PUBLIC_SITE_URL
RUN test -n "$NEXT_PUBLIC_SITE_URL" || (echo "Defina NEXT_PUBLIC_SITE_URL" && exit 1)
RUN DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build \
    PAYLOAD_SECRET=somente-para-compilar-a-imagem \
    NEXT_PUBLIC_SITE_URL="$NEXT_PUBLIC_SITE_URL" \
    pnpm build

FROM base AS runner
ENV NODE_ENV=production PORT=3000
# Limita a memória do JavaScript; as fotos usam memória à parte.
ENV NODE_OPTIONS="--no-deprecation --max-old-space-size=384"
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/certs ./certs
USER node
EXPOSE 3000
# HOSTNAME vai no comando porque o contêiner pode sobrescrever a variável com o próprio nome.
CMD ["sh", "-c", "HOSTNAME=0.0.0.0 exec node server.js"]
