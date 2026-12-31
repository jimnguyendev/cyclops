# Optional HTTP/3 report reader

This Blood program uses the pinned `http.h3` and `quic` packages with ngtcp2, its OpenSSL backend and OpenSSL. The renderer has no link dependency on these libraries. The SDK starts the reader once per GET. It does not retry with a different transport.

Build on Apple Silicon with Blood 0.0.28, libngtcp2 and OpenSSL installed. Run from this directory.

```sh
brew install libngtcp2 openssl
blood pkg fetch
blood build cyclopsh3.main --release -o ./cyclops-h3
```

The library versions tested on the build machine were ngtcp2 1.27.0 and OpenSSL 4.1.1. The dynamic libraries must be available at runtime. The HTTP/3 client has been tested against a local aioquic server. It is opt-in and experimental. There is no Windows build. Other host combinations have not been verified.

The SDK passes the configured hostname, port, resolved IPv4 address and optional CA file as arguments. The path and query arrive on standard input. The reader returns a decimal status, newline-delimited fields, a blank line and the body. It negotiates h3, requires peer verification and caps the response body at 16 MiB. Use the [SDK](../../docs/integrations.md#restricted-report-transports) with trusted report pages. It rejects redirects and does not forward user credentials or cookies. This transport does not implement client certificates.

For a loopback test, install aioquic in a disposable Python environment and run the following from the repository root. No changes to the machine trust store are needed.

```sh
CYCLOPS_BIN="$PWD/cyclops" CYCLOPS_H3_BIN="$PWD/native/h3/cyclops-h3" python3 tools/compat-network.py
```
