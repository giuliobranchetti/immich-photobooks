import json
import os
import secrets
import shutil
import sqlite3
import tempfile
from contextlib import closing, contextmanager
from io import BytesIO
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, build_opener
from urllib.request import Request as URLRequest
from uuid import NAMESPACE_URL, UUID, uuid4, uuid5

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageOps, UnidentifiedImageError
from pydantic import BaseModel

try:
    import pillow_heif

    pillow_heif.register_heif_opener()
except ImportError:
    pass

from models import Book, NewBook
from render import cover_image, pdf, title_image

ROOT = Path(os.environ.get("DATA_DIR", "data")).resolve()
ARCHIVE = ROOT / "photos"
ARCHIVE.mkdir(parents=True, exist_ok=True)
STATIC = Path(__file__).parent / "static"


@contextmanager
def db():
    with closing(sqlite3.connect(ROOT / "studio.sqlite", timeout=30)) as conn, conn:
        yield conn


with db() as conn:
    conn.executescript("""
    CREATE TABLE IF NOT EXISTS books (id TEXT PRIMARY KEY, body TEXT NOT NULL, updated TEXT);
    CREATE TABLE IF NOT EXISTS config (id INTEGER PRIMARY KEY, url TEXT, key TEXT);
    """)

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def private_api(req: Request, call_next):
    if (
        req.method not in ("GET", "HEAD")
        and req.headers.get("origin")
        and urlsplit(req.headers["origin"]).netloc != req.headers.get("host")
    ):
        return JSONResponse({"detail": "Origine non consentita"}, status_code=403)
    password = os.getenv("STUDIO_PASSWORD")
    if password:
        import base64

        token = base64.b64encode(("studio:" + password).encode()).decode()
        if not secrets.compare_digest(
            req.headers.get("authorization", ""), "Basic " + token
        ):
            return Response(
                status_code=401, headers={"WWW-Authenticate": 'Basic realm="Fotolibri"'}
            )
    response = await call_next(req)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "same-origin"
    return response


class Config(BaseModel):
    url: str
    key: str = ""


def config():
    with db() as conn:
        return conn.execute("SELECT url,key FROM config WHERE id=1").fetchone() or (
            "",
            "",
        )


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class ImmichBadRequest(HTTPException):
    """The upstream API rejected a well-formed photobooks request."""


def remote(path, payload=None, settings=None):
    url, key = settings or config()
    if not url:
        raise HTTPException(400, "Collega Immich dalle impostazioni.")
    request = URLRequest(
        url + path,
        data=json.dumps(payload).encode() if payload is not None else None,
        headers={"x-api-key": key, "Content-Type": "application/json"},
    )
    try:
        return build_opener(NoRedirect()).open(request, timeout=60)
    except HTTPError as e:
        detail = f"Immich ha risposto con HTTP {e.code}."
        if e.code == 400:
            try:
                error = json.loads(e.read(8192))
            except (ValueError, UnicodeError):
                error = {}
            message = error.get("message") if isinstance(error, dict) else None
            if isinstance(message, list):
                message = "; ".join(m for m in message if isinstance(m, str))
            if isinstance(message, str) and message:
                detail += " " + message.replace(key, "[omessa]")[:500]
            raise ImmichBadRequest(502, detail) from e
        if e.code in (401, 403):
            detail += " Controlla la chiave API e i suoi permessi."
        raise HTTPException(502, detail) from e
    except (URLError, TimeoutError, OSError) as e:
        raise HTTPException(502, "Immich non è raggiungibile dal server.") from e


def fetch(path, payload=None, settings=None):
    with remote(path, payload, settings) as stream:
        return json.load(stream)


@app.get("/api/settings")
def settings():
    url, key = config()
    return {"url": url, "configured": bool(key)}


@app.put("/api/settings")
def configure(value: Config):
    url = value.url.strip().rstrip("/")
    parts = urlsplit(url)
    if (
        parts.scheme not in ("http", "https")
        or not parts.hostname
        or parts.username
        or parts.query
        or parts.fragment
    ):
        raise HTTPException(400, "Inserisci un URL HTTP o HTTPS valido.")
    if not url.endswith("/api"):
        url += "/api"
    old, key = config()
    key = value.key.strip() or (key if old == url else "")
    if not key:
        raise HTTPException(400, "Inserisci la chiave API.")
    fetch("/search/metadata", {"type": "IMAGE", "size": 1}, (url, key))
    with db() as conn:
        conn.execute("REPLACE INTO config VALUES(1,?,?)", (url, key))
    return {"ok": True}


@app.get("/api/albums")
def albums():
    return [{"id": a["id"], "name": a["albumName"]} for a in fetch("/albums")]


@app.get("/api/library")
def library(album: UUID | None = None, cursor: str = "", page: int = 1):
    query = {
        "type": "IMAGE",
        "size": 60,
    }
    if album:
        query["albumIds"] = [str(album)]
    if cursor:
        query["cursor"] = cursor
    elif page > 1:
        query["page"] = page
    try:
        # Keep the default chronological ordering. Some Immich versions reject orderBy.
        result = fetch("/search/metadata", query)["assets"]
    except ImmichBadRequest:
        if not album or cursor or page > 1:
            raise
        # Older album endpoints return their full membership directly.
        membership = fetch(f"/albums/{album}").get("assets")
        if not isinstance(membership, list):
            raise
        result = {
            "items": [asset for asset in membership if asset.get("type") == "IMAGE"]
        }

    return {
        "items": [
            {
                "id": a["id"],
                "name": a["originalFileName"],
                "date": a.get("localDateTime", "")[:10],
            }
            for a in result["items"]
        ],
        "cursor": result.get("nextCursor"),
        "page": result.get("nextPage"),
    }


@app.get("/api/thumbnail/{asset}")
def thumb(asset: UUID):
    with remote(f"/assets/{asset}/thumbnail?size=thumbnail") as stream:
        return Response(stream.read(), media_type=stream.headers.get_content_type())


@app.post("/api/archive/{asset}")
def archive(asset: UUID):
    settings = config()
    local = str(uuid5(NAMESPACE_URL, settings[0] + "/assets/" + str(asset)))
    folder = ARCHIVE / local

    def metadata():
        with Image.open(folder / "print.jpg") as photo:
            return {"id": local, "width": photo.width, "height": photo.height}

    if folder.is_dir():
        return metadata()
    with tempfile.TemporaryDirectory(dir=ROOT) as temp:
        staging = Path(temp) / "asset"
        staging.mkdir()
        with (
            remote(f"/assets/{asset}/original", settings=settings) as stream,
            (staging / "original").open("wb") as target,
        ):
            shutil.copyfileobj(stream, target)
        try:
            with Image.open(staging / "original") as original:
                image = ImageOps.exif_transpose(original).convert("RGBA")
                rgb = Image.new("RGB", image.size, "white")
                rgb.paste(image, mask=image.getchannel("A"))
                rgb.save(staging / "print.jpg", quality=96, subsampling=0)
                rgb.thumbnail((1440, 1440))
                rgb.save(staging / "preview.jpg", quality=86)
                rgb.thumbnail((320, 320))
                rgb.save(staging / "thumb.jpg", quality=83)
        except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as e:
            raise HTTPException(
                422, "Formato fotografico non decodificabile o immagine troppo grande."
            ) from e
        try:
            staging.rename(folder)
        except OSError:
            if not folder.is_dir():
                raise
    return metadata()


@app.get("/api/photo/{asset}/{size}")
def photo(asset: UUID, size: str):
    if size not in ("preview", "thumb"):
        raise HTTPException(404)
    path = ARCHIVE / str(asset) / (size + ".jpg")
    if not path.exists():
        raise HTTPException(404)
    return FileResponse(path, headers={"Cache-Control": "private, max-age=86400"})


def read_book(id):
    with db() as conn:
        row = conn.execute("SELECT body FROM books WHERE id=?", (str(id),)).fetchone()
    if not row:
        raise HTTPException(404, "Fotolibro non trovato.")
    return Book.model_validate_json(row[0])


@app.get("/api/books")
def books():
    with db() as conn:
        rows = conn.execute(
            "SELECT id,body,updated FROM books ORDER BY updated DESC,rowid DESC"
        ).fetchall()
    result = []
    for id, body, updated in rows:
        b = Book.model_validate_json(body)
        result.append(
            {
                "id": id,
                "title": b.title,
                "format": b.format,
                "cover": b.cover,
                "revision": b.revision,
                "updated": updated,
                "pages": 2 + sum(s.pages for s in b.spreads),
                "photos": len(b.photos),
            }
        )
    return result


@app.post("/api/books")
def new(value: NewBook):
    b = Book(**value.model_dump())
    id = str(uuid4())
    with db() as conn:
        conn.execute(
            "INSERT INTO books VALUES(?,?,CURRENT_TIMESTAMP)", (id, b.model_dump_json())
        )
    return {"id": id}


@app.get("/api/books/{id}")
def get_book(id: UUID):
    return read_book(id)


@app.put("/api/books/{id}")
def save(id: UUID, b: Book):
    if any(not (ARCHIVE / str(p.id)).is_dir() for p in b.photos):
        raise HTTPException(422, "Originale locale mancante.")
    previous = b.revision
    b.revision += 1
    with db() as conn:
        current = conn.execute(
            "SELECT json_extract(body,'$.format'), json_array_length(body,'$.photos') "
            "FROM books WHERE id=? AND json_extract(body,'$.revision')=?",
            (str(id), previous),
        ).fetchone()
        if current and current[0] != b.format and current[1] and b.photos:
            raise HTTPException(
                422, "Il formato è bloccato perché il libro contiene foto importate."
            )
        changed = conn.execute(
            "UPDATE books SET body=?,updated=CURRENT_TIMESTAMP WHERE id=? AND json_extract(body,'$.revision')=?",
            (b.model_dump_json(), str(id), previous),
        ).rowcount
    if not changed:
        raise HTTPException(
            409,
            "Questo libro è stato modificato altrove. Riaprilo per vedere la versione salvata.",
        )
    return {"revision": b.revision}


@app.get("/api/books/{id}/cover")
def cover(id: UUID):
    out = BytesIO()
    cover_image(read_book(id), ARCHIVE, 840).save(out, "JPEG", quality=90)
    return Response(out.getvalue(), media_type="image/jpeg")


@app.get("/api/books/{id}/cover-title")
def cover_title(id: UUID):
    out = BytesIO()
    title_image(read_book(id), 840).save(out, "PNG")
    return Response(out.getvalue(), media_type="image/png")


@app.get("/api/books/{id}/pdf")
def export(id: UUID):
    return Response(
        pdf(read_book(id), ARCHIVE),
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="fotolibro.pdf"'},
    )


app.mount("/", StaticFiles(directory=STATIC, html=True), name="studio")
