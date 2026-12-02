"""Resolve the two staging-only Google secrets using the OCI instance principal."""

import argparse
import base64
import json
import os
from pathlib import Path
import re
import secrets
import tempfile

import oci


def write_private(target, value):
    with tempfile.NamedTemporaryFile(mode="w", dir=target.parent, delete=False) as handle:
        handle.write(value + "\n")
    temporary = Path(handle.name)
    try:
        temporary.replace(target)
    finally:
        temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--region", required=True)
    parser.add_argument("--client-id-ref", required=True)
    parser.add_argument("--client-secret-ref", required=True)
    parser.add_argument("--private-dir", type=Path)
    parser.add_argument("--allowlist-file", type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    signer = oci.auth.signers.InstancePrincipalsSecurityTokenSigner()
    client = oci.secrets.SecretsClient(
        {"region": args.region}, signer=signer, timeout=(5, 10), retry_strategy=oci.retry.NoneRetryStrategy()
    )
    values = {}
    for name, reference in [("google-client-id", args.client_id_ref), ("google-client-secret", args.client_secret_ref)]:
        try:
            result = client.get_secret_bundle(reference, stage="CURRENT")
            values[name] = base64.b64decode(result.data.secret_bundle_content.content, validate=True).decode().strip()
            print(f"{name}: current Vault read passed")
        except oci.exceptions.ServiceError as error:
            print(f"{name}: Vault read failed with HTTP {error.status} ({error.code})")
    if len(values) != 2:
        raise SystemExit(1)
    if not args.private_dir:
        return
    if not args.allowlist_file:
        raise ValueError("Supply the private single-account allowlist file")
    allowed = args.allowlist_file.read_text().strip()
    if not re.fullmatch(r"[a-z\d.]+@gmail\.com", allowed):
        raise ValueError("The staging allowlist must contain one Gmail address")
    runtime = args.private_dir / "runtime"
    runtime.mkdir(parents=True, exist_ok=True)
    args.private_dir.chmod(0o700)
    runtime.chmod(0o700)
    for name, value in {**values, "allowed-gmail": allowed}.items():
        write_private(runtime / name, value)
    if not (runtime / "keys.json").exists():
        names = ("jwt", "csrf", "otp", "lookup", "sealing")
        write_private(runtime / "keys.json", json.dumps({name: secrets.token_urlsafe(32) for name in names}))
    if not (runtime / "database-password").exists():
        write_private(runtime / "database-password", secrets.token_hex(32))
    if not (args.private_dir / "postgres.env").exists():
        write_private(args.private_dir / "postgres.env", "POSTGRES_PASSWORD=" + secrets.token_hex(32))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        raise SystemExit("Staging credential setup failed: " + type(exc).__name__) from None
