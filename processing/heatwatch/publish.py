"""Optional: publish public/data to Supabase (storage first, then one database transaction).

    SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... python -m heatwatch.publish

The service role key bypasses row level security. Keep it out of the web app and out of git.
"""
from __future__ import annotations

import json
import mimetypes
import os
import sys
from datetime import datetime, timezone

import requests

from . import config as C


def main() -> None:
    url, key = os.environ.get("SUPABASE_URL", "").rstrip("/"), os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        sys.exit("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first.")
    read = lambda name: json.loads((C.OUT / name).read_text(encoding="utf8"))
    catalog = read("catalog.json")
    folder = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    http = requests.Session()
    http.headers.update({"apikey": key, "Authorization": f"Bearer {key}"})
    files = [f for f in C.OUT.rglob("*") if f.is_file()]
    for n, f in enumerate(files, 1):
        kind = "image/tiff" if f.suffix == ".tif" else mimetypes.guess_type(f.name)[0] or "application/json"
        r = http.post(f"{url}/storage/v1/object/heat-watch/{folder}/{f.relative_to(C.OUT).as_posix()}",
                      data=f.read_bytes(), headers={"Content-Type": kind, "Cache-Control": "31536000"}, timeout=120)
        r.raise_for_status()
        print(f"{n}/{len(files)} {f.name}")
    r = http.post(f"{url}/rest/v1/rpc/publish_release", timeout=120, json={
        "folder": folder, "catalog": catalog,
        **{k: read(catalog["vectors"][k]) for k in ("boundary", "hotspots", "places")}})
    r.raise_for_status()
    print("Published release", r.json())


if __name__ == "__main__":
    main()
