#!/usr/bin/env python3
"""Empaqueta la extensión de forma reproducible y sin rastros.

- Solo incluye lo distribuible en tiempo de ejecución (excluye `assets/`).
- Ordena las rutas y fija fecha, permisos y compresión.
- Publica el SHA-256 junto al zip.
- Con `--sync-docs` actualiza también `docs/descargas/` y `docs/index.html`.
- Con `--sync-netlify` sincroniza además `../entrega-netlify/` si existe.

Uso: python3 tools/pack-anon.py [--sync-docs] [--sync-netlify]
"""
import argparse
import glob
import hashlib
import json
import os
import re
import shutil
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INCLUDE = ["manifest.json", "src", "icons", "README.md"]
DATE = (2026, 1, 1, 0, 0, 0)


def update_landing(landing_path: str, version: str, name: str, digest: str, size_kb: int) -> None:
    with open(landing_path, encoding="utf-8") as fh:
        page = fh.read()

    page = re.sub(r'(<span class="hash">)[0-9a-f]{64}', rf"\g<1>{digest}", page)
    page = re.sub(r'(<span data-zip-size>)\d+ KB(</span>)', rf"\g<1>{size_kb} KB\g<2>", page)
    page = re.sub(r"desbloqueo-prensa-[0-9]+\.[0-9]+\.[0-9]+\.zip", name, page)
    page = re.sub(r"(Versión )[0-9]+\.[0-9]+\.[0-9]+", rf"\g<1>{version}", page)

    with open(landing_path, "w", encoding="utf-8") as fh:
        fh.write(page)


def sync_target(target_dir: str, name: str, data: bytes, digest: str, version: str, size_kb: int) -> None:
    downloads = os.path.join(target_dir, "descargas")
    os.makedirs(downloads, exist_ok=True)
    for old in glob.glob(os.path.join(downloads, "*")):
        os.remove(old)
    with open(os.path.join(downloads, name), "wb") as fh:
        fh.write(data)
    with open(os.path.join(downloads, name + ".sha256"), "w", encoding="utf-8") as fh:
        fh.write(f"{digest}  {name}\n")

    landing = os.path.join(target_dir, "index.html")
    if os.path.isfile(landing):
        update_landing(landing, version, name, digest, size_kb)


def main() -> None:
    parser = argparse.ArgumentParser(description="Empaqueta la extensión de forma reproducible.")
    parser.add_argument("--sync-docs", action="store_true", help="Actualiza docs/descargas/ y docs/index.html")
    parser.add_argument("--sync-netlify", action="store_true", help="Sincroniza ../entrega-netlify/ con docs/")
    args = parser.parse_args()

    with open(os.path.join(ROOT, "package.json"), encoding="utf-8") as fh:
        version = json.load(fh)["version"]

    name = f"desbloqueo-prensa-{version}.zip"
    out = os.path.join(ROOT, "dist", name)
    os.makedirs(os.path.join(ROOT, "dist"), exist_ok=True)

    paths = []
    for item in INCLUDE:
        full = os.path.join(ROOT, item)
        if os.path.isfile(full):
            paths.append(item)
            continue
        for base, dirs, files in os.walk(full):
            dirs.sort()
            for entry in sorted(files):
                if entry == ".DS_Store":
                    continue
                paths.append(os.path.relpath(os.path.join(base, entry), ROOT))

    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
        for rel in sorted(paths):
            info = zipfile.ZipInfo(rel.replace(os.sep, "/"), DATE)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            with open(os.path.join(ROOT, rel), "rb") as src:
                zf.writestr(info, src.read())

    with open(out, "rb") as fh:
        data = fh.read()
    digest = hashlib.sha256(data).hexdigest()
    size_kb = max(1, round(len(data) / 1024))
    with open(out + ".sha256", "w", encoding="utf-8") as fh:
        fh.write(f"{digest}  {name}\n")

    if args.sync_docs:
        sync_target(os.path.join(ROOT, "docs"), name, data, digest, version, size_kb)

    if args.sync_netlify:
        netlify_dir = os.path.join(os.path.dirname(ROOT), "entrega-netlify")
        if os.path.isdir(netlify_dir):
            docs_index = os.path.join(ROOT, "docs", "index.html")
            if os.path.isfile(docs_index):
                shutil.copy2(docs_index, os.path.join(netlify_dir, "index.html"))
            sync_target(netlify_dir, name, data, digest, version, size_kb)

    print(f"{digest}  {name} ({size_kb} KB)")


if __name__ == "__main__":
    main()
