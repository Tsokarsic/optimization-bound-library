"""Serve the read-only local demo and a versioned question API. No production calls."""
from __future__ import annotations

import argparse
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

ROOT = Path(__file__).resolve().parent


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, format, *args):
        # Compact request logs; no credentials or model traffic are handled here.
        return

    def _json(self, data, status=200):
        body = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urlsplit(self.path)
        path = unquote(parsed.path)
        if path == "/api/v1/problems":
            try:
                index = json.loads((ROOT / "data/index.json").read_text(encoding="utf-8"))
                query = parse_qs(parsed.query)
                q = query.get("q", [""])[0].strip().casefold()
                domain = query.get("domain", [""])[0]
                track = query.get("track", [""])[0]
                page = max(1, int(query.get("page", ["1"])[0]))
                size = max(1, min(100, int(query.get("page_size", ["24"])[0])))
            except (ValueError, OSError) as error:
                return self._json({"error": "invalid_query_or_missing_index", "detail": str(error)}, 400)
            rows = index["problems"]
            rows = [r for r in rows if (not domain or r["domain"] == domain)
                    and (not track or r["track"] == track)
                    and (not q or q in " ".join(str(r.get(k, "")) for k in
                        ("id", "candidate_id", "title", "domain", "domain_label", "track_label")).casefold())]
            return self._json({"version": "local-question-api-v1", "status": index["status"],
                "total": len(rows), "page": page, "page_size": size,
                "problems": rows[(page - 1) * size:page * size]})
        if path.startswith("/api/v1/problems/"):
            identity = path.removeprefix("/api/v1/problems/").rstrip("/")
            if not identity.isascii() or not identity.isdigit() or len(identity) != 4:
                return self._json({"error": "invalid_id", "example": "0001"}, 400)
            target = ROOT / "data/problems" / (identity + ".json")
            if not target.is_file():
                return self._json({"error": "not_found", "id": identity}, 404)
            return self._json(json.loads(target.read_text(encoding="utf-8")))
        if path == "/api/v1/status":
            target = ROOT / "data/BUILD_RECEIPT.json"
            if not target.is_file():
                return self._json({"error": "build_not_ready"}, 503)
            return self._json(json.loads(target.read_text(encoding="utf-8")))
        # Static content is confined to this small handoff, including symlinks.
        target = (ROOT / path.lstrip("/")).resolve()
        if not target.is_relative_to(ROOT):
            return self._json({"error": "outside_site"}, 403)
        return super().do_GET()


def main():
    parser = argparse.ArgumentParser(description="Read-only local optimization library")
    parser.add_argument("--port", type=int, default=8791)
    args = parser.parse_args()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"Local question library: http://127.0.0.1:{args.port}/", flush=True)
    print("Read-only demo; no generation, models, network search, or second batch.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
