# The web application and the API in one image; PostgreSQL and the HTTPS proxy are separate services.
FROM node:22-bookworm-slim AS web
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN VITE_BASE=/ npm run build

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api
WORKDIR /src
COPY backend/src/Oures.Api ./
RUN dotnet publish -c Release -o /out

FROM mcr.microsoft.com/dotnet/aspnet:10.0
RUN apt-get update && apt-get install -y --no-install-recommends libpq5 curl && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /data/files && chown -R 1654:1654 /data
WORKDIR /app
COPY --from=api /out ./
COPY --from=web /src/dist ./web
ENV OURES_WEB_ROOT=/app/web OURES_FILES=/data/files ASPNETCORE_URLS=http://+:8080
# 1654 is the unprivileged "app" user of the Microsoft image.
USER 1654
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD curl -fs http://127.0.0.1:8080/health/ready || exit 1
ENTRYPOINT ["dotnet", "Oures.Api.dll"]
