"""Integration checks with a paginated Immich fixture and a real photobooks process."""

import io
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from uuid import uuid4

from PIL import Image, ImageDraw

PHOTO_A, PHOTO_B, ALBUM = [str(uuid4()) for _ in range(3)]
ROOT = Path(__file__).resolve().parents[1]


def jpeg():
    image = Image.new("RGB", (900, 400), "#bb5837")
    ImageDraw.Draw(image).rectangle((450, 0, 899, 399), fill="#306f59")
    output = io.BytesIO()
    image.save(output, format="JPEG")
    return output.getvalue()


class Immich(BaseHTTPRequestHandler):
    downloads = 0
    fail_once = False
    reject_album_filter = False

    def log_message(self, *args):
        pass

    def send(self, body, mime="application/json", status=200):
        if mime == "application/json":
            body = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.headers.get("x-api-key") != "test-key":
            return self.send({}, status=403)
        if self.path == "/api/albums":
            return self.send([{"id": ALBUM, "albumName": "Viaggio"}])
        if self.path == "/api/albums/" + ALBUM:
            return self.send(
                {
                    "assets": [
                        {"id": PHOTO_A, "originalFileName": "Uno.jpg", "type": "IMAGE"},
                        {
                            "id": PHOTO_B,
                            "originalFileName": "Video.mp4",
                            "type": "VIDEO",
                        },
                    ]
                }
            )
        if self.path.endswith("/original"):
            if self.fail_once:
                Immich.fail_once = False
                return self.send({}, status=503)
            Immich.downloads += 1
            return self.send(jpeg(), "application/octet-stream")
        if "/thumbnail?" in self.path:
            return self.send(jpeg(), "image/jpeg")
        self.send({}, status=404)

    def do_POST(self):
        if self.headers.get("x-api-key") != "test-key":
            return self.send({}, status=403)
        data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path != "/api/search/metadata" or data["type"] != "IMAGE":
            return self.send({}, status=400)
        if "orderBy" in data or (self.reject_album_filter and "albumIds" in data):
            return self.send({"message": ["property should not exist"]}, status=400)
        if "albumIds" in data and data["albumIds"] != [ALBUM]:
            return self.send({}, status=400)
        second = data.get("cursor") == "page-2"
        self.send(
            {
                "assets": {
                    "items": [
                        {
                            "id": PHOTO_B if second else PHOTO_A,
                            "originalFileName": "Due.jpg" if second else "Uno.jpg",
                            "localDateTime": "2026-01-01",
                        }
                    ],
                    "nextCursor": None if second else "page-2",
                    "nextPage": None,
                }
            }
        )


class Fixture:
    def __init__(self):
        self.temp = tempfile.TemporaryDirectory()
        self.immich = ThreadingHTTPServer(("127.0.0.1", 0), Immich)
        threading.Thread(target=self.immich.serve_forever, daemon=True).start()
        self.url = "http://127.0.0.1:" + str(self.immich.server_port)
        with closing(socket.socket()) as sock:
            sock.bind(("127.0.0.1", 0))
            self.port = sock.getsockname()[1]
        self.base = "http://127.0.0.1:" + str(self.port)
        self.start()

    def start(self):
        env = {**os.environ, "DATA_DIR": self.temp.name, "STUDIO_PASSWORD": ""}
        self.proc = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "app:app",
                "--port",
                str(self.port),
                "--log-level",
                "warning",
            ],
            cwd=ROOT,
            env=env,
        )
        for _ in range(150):
            try:
                self.call("books")
                return
            except URLError:
                time.sleep(0.05)
        raise RuntimeError("Avvio fallito")

    def call(self, path, method="GET", body=None, raw=False):
        data = json.dumps(body).encode() if body is not None else None
        req = Request(
            self.base + "/api/" + path,
            data=data,
            method=method,
            headers={"Content-Type": "application/json"},
        )
        with urlopen(req, timeout=20) as res:
            return res.read() if raw else json.load(res)

    def stop(self):
        self.proc.terminate()
        self.proc.wait(timeout=10)

    def close(self):
        self.stop()
        self.immich.shutdown()
        self.immich.server_close()
        self.temp.cleanup()


class Workflow(unittest.TestCase):
    def test_album_on_server_without_album_search_filter(self):
        f = Fixture()
        self.addCleanup(f.close)
        Immich.reject_album_filter = True
        self.addCleanup(setattr, Immich, "reject_album_filter", False)
        f.call("settings", "PUT", {"url": f.url, "key": "test-key"})
        self.assertEqual(f.call("library")["items"][0]["id"], PHOTO_A)
        album = f.call("library?album=" + ALBUM)
        self.assertEqual([a["id"] for a in album["items"]], [PHOTO_A])
        self.assertIsNone(album["cursor"])
        self.assertIsNone(album["page"])

    def test_import_resume_archive_reuse_offline_pdf_and_restart(self):
        f = Fixture()
        self.addCleanup(f.close)
        f.call("settings", "PUT", {"url": f.url, "key": "test-key"})
        self.assertNotIn("key", f.call("settings"))
        self.assertEqual(f.call("albums")[0]["id"], ALBUM)
        self.assertEqual(f.call("library?album=" + ALBUM)["cursor"], "page-2")
        self.assertEqual(f.call("library?cursor=page-2")["items"][0]["id"], PHOTO_B)
        Immich.fail_once = True
        with self.assertRaises(HTTPError):
            f.call("archive/" + PHOTO_A, "POST")
        self.assertFalse(any((Path(f.temp.name) / "photos").iterdir()))
        local = f.call("archive/" + PHOTO_A, "POST")["id"]
        self.assertEqual(
            (Path(f.temp.name) / "photos" / local / "original").read_bytes(), jpeg()
        )
        before = Immich.downloads
        self.assertEqual(f.call("archive/" + PHOTO_A, "POST")["id"], local)
        self.assertEqual(Immich.downloads, before)
        path = "books/" + f.call("books", "POST", {"title": "Viaggio"})["id"]
        f.call("books", "POST", {"title": "Secondo libro", "format": "quadrato"})
        book = f.call(path)
        book.update(
            cover=local,
            photos=[{"id": local, "name": "Uno", "x": 0.2, "y": 0.3, "angle": 0}],
        )
        book["spreads"][0]["frames"] = [
            {"id": str(uuid4()), "photo": local, "x": 0, "y": 0, "w": 0.75, "h": 0.5}
        ]
        f.call(path, "PUT", book)
        with self.assertRaises(HTTPError) as err:
            f.call(path, "PUT", book)
        self.assertEqual(err.exception.code, 409)
        saved = f.call(path)
        self.assertEqual(saved["format"], "orizzontale")
        saved["format"] = "verticale"
        with self.assertRaises(HTTPError) as err:
            f.call(path, "PUT", saved)
        self.assertEqual(err.exception.code, 422)
        resized = f.call(path)
        frame = resized["spreads"][0]["frames"][0]
        self.assertFalse(frame["locked"])
        frame.update(locked=True, y=-0.2, h=1.6)
        f.call(path, "PUT", resized)
        f.immich.shutdown()
        f.stop()
        f.start()
        self.assertEqual(len(f.call("books")), 2)
        restored = f.call(path)
        self.assertEqual(restored["cover"], local)
        self.assertEqual(restored["spreads"][0]["frames"][0], frame)
        self.assertEqual(f.call("photo/" + local + "/thumb", raw=True)[:2], b"\xff\xd8")
        pdf = f.call(path + "/pdf", raw=True)
        self.assertTrue(pdf.startswith(b"%PDF-"))
        self.assertEqual(pdf.count(b"/Type /Page\n"), 4)


class FoldRegression(unittest.TestCase):
    def test_legacy_masks_after_resizing_left_photo(self):
        from models import Spread

        photo = uuid4()
        left = dict(id=uuid4(), photo=photo, x=0.03, y=0.1, w=0.4, h=0.7, clip=(0, 0.9))
        right = dict(id=uuid4(), photo=photo, x=0.05, y=0, w=0.5, h=1, clip=(0.9, 1))
        spread = Spread(frames=[left, right])
        self.assertEqual(len(spread.frames), 1)
        self.assertEqual(spread.frames[0].id, left["id"])
        self.assertEqual(spread.frames[0].clip, (0, 1))
        left["clip"] = (0, 1)
        self.assertEqual(len(Spread(frames=[left, right]).frames), 2)
