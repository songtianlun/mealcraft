# Stage 1: Build embedded React + Tailwind frontend
FROM node:22-alpine AS frontend-builder
WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# Stage 2: Build pure-Go single binary (CGO_ENABLED=0, modernc.org/sqlite)
FROM golang:1.26-alpine AS backend-builder
WORKDIR /app
RUN apk add --no-cache git

COPY go.mod go.sum ./
RUN go mod download

COPY . .
COPY --from=frontend-builder /app/internal/static/dist ./internal/static/dist

ARG VERSION=dev
RUN CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -X main.Version=${VERSION}" -o /out/mealcraft .

# Stage 3: Minimal Alpine runtime image
FROM alpine:3.21
WORKDIR /app
RUN apk add --no-cache ca-certificates tzdata && mkdir -p /app/data

COPY --from=backend-builder /out/mealcraft /usr/local/bin/mealcraft

ENV MEALCRAFT_ADDR=0.0.0.0:8090
ENV MEALCRAFT_DATA_DIR=/app/data
ENV TZ=Asia/Shanghai

VOLUME ["/app/data"]
EXPOSE 8090

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8090/api/health || exit 1

ENTRYPOINT ["mealcraft"]
CMD ["serve"]
