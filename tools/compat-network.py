"""Local-only integration fixture for tools/compat-network.mjs. Needs aioquic."""
import asyncio
from pathlib import Path
from tempfile import TemporaryDirectory
from datetime import datetime, timedelta, timezone

from aioquic.asyncio import QuicConnectionProtocol, serve
from aioquic.h3.connection import H3Connection, H3_ALPN
from aioquic.h3.events import HeadersReceived
from aioquic.quic.configuration import QuicConfiguration
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID


class Report(QuicConnectionProtocol):
    expected_client = None

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.http = H3Connection(self._quic)
        if self.expected_client:
            # aioquic exposes CertificateRequest only through its test hook.
            initialize = self._quic._initialize
            def request_identity(connection_id):
                initialize(connection_id)
                self._quic.tls._request_client_certificate = True
            self._quic._initialize = request_identity

    def quic_event_received(self, event):
        for request in self.http.handle_event(event):
            if isinstance(request, HeadersReceived):
                if self.expected_client and self._quic.tls.peer_certificates[:1] != [self.expected_client]:
                    self.http.send_headers(request.stream_id, [(b':status', b'403')], end_stream=True)
                    self.transmit()
                    continue
                self.http.send_headers(request.stream_id, [
                    (b':status', b'200'), (b'content-type', b'text/html')])
                self.http.send_data(request.stream_id,
                    b'<b>QUIC report</b><script>window.ready="h3"</script>', end_stream=True)
                self.transmit()


def issue(directory, name, issuer=None):
    key = ec.generate_private_key(ec.SECP256R1())
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, name)])
    now = datetime.now(timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(subject).public_key(key.public_key())
            .issuer_name(issuer[0].subject if issuer else subject)
            .serial_number(x509.random_serial_number()).not_valid_before(now - timedelta(minutes=1))
            .not_valid_after(now + timedelta(hours=1))
            .add_extension(x509.BasicConstraints(ca=not issuer, path_length=None), True))
    if issuer:
        purpose = ExtendedKeyUsageOID.CLIENT_AUTH if name == 'client' else ExtendedKeyUsageOID.SERVER_AUTH
        cert = cert.add_extension(x509.ExtendedKeyUsage([purpose]), False)
        if name == 'localhost':
            cert = cert.add_extension(x509.SubjectAlternativeName([x509.DNSName(name)]), False)
    cert = cert.sign(issuer[1] if issuer else key, hashes.SHA256())
    pem = serialization.Encoding.PEM
    (directory / (name+'.crt')).write_bytes(cert.public_bytes(pem))
    if issuer:
        (directory / (name+'.key')).write_bytes(key.private_bytes(
            pem, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    return cert, key


async def main():
    with TemporaryDirectory() as tmp:
        directory = Path(tmp)
        ca = issue(directory, 'test-ca')
        issue(directory, 'localhost', ca)
        client_cert, _ = issue(directory, 'client', ca)
        class Authenticated(Report):
            expected_client = client_cert
        config = QuicConfiguration(is_client=False, alpn_protocols=H3_ALPN)
        config.load_cert_chain(directory/'localhost.crt', directory/'localhost.key')
        server = await serve('127.0.0.1', 0, configuration=config, create_protocol=Report)
        secure = await serve('127.0.0.1', 0, configuration=config, create_protocol=Authenticated)
        try:
            port = server._transport.get_extra_info('sockname')[1]
            client = await asyncio.create_subprocess_exec(
                'node', Path(__file__).with_suffix('.mjs'), tmp, str(port),
                str(secure._transport.get_extra_info('sockname')[1]))
            return await client.wait()
        finally:
            server.close()
            secure.close()


if __name__ == '__main__':
    raise SystemExit(asyncio.run(main()))
