"""Sealed data files: keep licensed market data (FMP and others) and private workspace data out of public view
while the robot and the app still use it.

A sealed file is a small JSON envelope:  {"sealed":"dmwp1","n":"<nonce b64>","c":"<ciphertext b64>"}
  ciphertext = AES-256-GCM(key, nonce, zlib(original bytes), aad=b"dmwp1")
  nonce      = first 12 bytes of HMAC-SHA256(key, b"nonce" + original bytes)
The nonce is derived from the content, so an unchanged file seals to identical bytes (git sees no change) while a
changed file gets a fresh nonce. The key is 32 random bytes, base64, kept in the DATA_KEY Actions secret and on the
user's own devices (Settings > Data protection). Without DATA_KEY the robot writes plain files, as before.
Open: python scripts/vault.py open PATH... ; seal: python scripts/vault.py seal PATH... (files or folders, in place)
"""
import base64
import hashlib
import hmac
import json
import os
import sys
import zlib

TAG = "dmwp1"
PREFIX = b'{"sealed":"dmwp1"'


def _key():
    k = os.environ.get("DATA_KEY", "").strip()
    if not k:
        return None
    raw = base64.b64decode(k)
    if len(raw) != 32:
        raise ValueError("DATA_KEY must be 32 bytes, base64")
    return raw


def enabled():
    return _key() is not None


def is_sealed(b):
    return b[:len(PREFIX)] == PREFIX


def seal_bytes(plain, key=None):
    key = key or _key()
    if key is None:
        return plain
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    nonce = hmac.new(key, b"nonce" + plain, hashlib.sha256).digest()[:12]
    c = AESGCM(key).encrypt(nonce, zlib.compress(plain, 6), TAG.encode())
    env = {"sealed": TAG, "n": base64.b64encode(nonce).decode(), "c": base64.b64encode(c).decode()}
    return json.dumps(env, separators=(",", ":")).encode()


def open_bytes(b, key=None):
    if not is_sealed(b):
        return b
    key = key or _key()
    if key is None:
        raise RuntimeError("this file is sealed: set DATA_KEY (Settings > Data protection in the app shows the key)")
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    env = json.loads(b)
    p = AESGCM(key).decrypt(base64.b64decode(env["n"]), base64.b64decode(env["c"]), TAG.encode())
    return zlib.decompress(p)


def read_bytes(path):
    with open(path, "rb") as f:
        return open_bytes(f.read())


def write_bytes(path, plain):
    """atomic write, sealed when DATA_KEY is set"""
    import tempfile
    from pathlib import Path
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-")
    with os.fdopen(fd, "wb") as f:
        f.write(seal_bytes(plain))
    os.replace(tmp, path)


def _walk(paths):
    for p in paths:
        if os.path.isdir(p):
            for root, dirs, files in os.walk(p):
                dirs[:] = [d for d in dirs if d != ".git"]
                for n in files:
                    if n != "README.md" and not n.startswith(".tmp-"):
                        yield os.path.join(root, n)
        elif os.path.exists(p):
            yield p


def main(argv):
    if len(argv) < 3 or argv[1] not in ("seal", "open"):
        print(__doc__); return 2
    if not enabled():
        print("DATA_KEY is not set; nothing to do"); return 0
    n = 0
    for f in _walk(argv[2:]):
        with open(f, "rb") as fh:
            b = fh.read()
        if argv[1] == "seal" and not is_sealed(b):
            write_bytes(f, b); n += 1
        elif argv[1] == "open" and is_sealed(b):
            with open(f, "wb") as fh:
                fh.write(open_bytes(b)); n += 1
    print(f"{argv[1]}: {n} files"); return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
