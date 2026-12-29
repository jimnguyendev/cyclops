# Cyclops with the fonts it needs. Takes a published version and compares its checksum.
#
#   docker build -t cyclops --build-arg VERSION=v0.12.0 packaging
#   docker run --rm cyclops fetch https://example.com --markdown
#   docker run --rm -i cyclops mcp
FROM debian:bookworm-slim AS load
ARG VERSION=latest
RUN apt-get update -q && apt-get install -qy --no-install-recommends ca-certificates curl
ADD https://raw.githubusercontent.com/jimnguyendev/cyclops/main/install.sh /install.sh
RUN CYCLOPS_VERSION=$VERSION CYCLOPS_DIR=/out sh /install.sh

FROM debian:bookworm-slim
LABEL org.opencontainers.image.source=https://github.com/jimnguyendev/cyclops org.opencontainers.image.licenses=MIT
RUN apt-get update -q && apt-get install -qy --no-install-recommends ca-certificates fonts-dejavu-core fonts-liberation fonts-noto-color-emoji && rm -rf /var/lib/apt/lists/* && useradd --create-home cyclops
COPY --from=load /out/cyclops /usr/local/bin/cyclops
USER cyclops
WORKDIR /home/cyclops
ENTRYPOINT ["cyclops"]
