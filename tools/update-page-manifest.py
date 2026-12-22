#!/usr/bin/env python3
"""Regenerate page-manifest.json from index.html.

Run after EVERY webpage update (version bump included) and push
index.html + page-manifest.json together: the apps verify the page
from one source against this manifest from the other source and
fail closed on mismatch.
"""
import hashlib, json, pathlib, re

root = pathlib.Path(__file__).resolve().parent.parent
page = (root / "index.html").read_bytes()
m = re.search(rb'name="kotiya-page" content="([^"]+)"', page[:8192])
assert m, "kotiya-page meta not found"
manifest = {
    "version": m.group(1).decode(),
    "sha256": hashlib.sha256(page).hexdigest(),
    "bytes": len(page),
}
(root / "page-manifest.json").write_text(
    json.dumps(manifest, indent=2) + "\n")
print(manifest)
