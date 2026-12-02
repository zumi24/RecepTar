"""
ReceptTár — Raspberry Pi 4 (Python venv) szerver, 5050-es porton.
A lefordított React frontendet (../dist) szolgálja ki, ugyanazzal az SQLite adatbázissal,
recept verziókövetéssel és kétféle A4-es PDF nyomtatással.
"""
import io
import json
import os
import re
import sqlite3
import uuid
from pathlib import Path
from urllib.parse import urlparse

from flask import Flask, jsonify, request, send_file, send_from_directory

import base64
import unicodedata
from datetime import datetime, timezone
from html import escape as html_escape

APP_VERSION = "v1.4.0"

BASE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BASE_DIR.parent
DIST_DIR = PROJECT_ROOT / "dist"
DATA_DIR = PROJECT_ROOT / "data"
UPLOADS_DIR = PROJECT_ROOT / "uploads"

DATA_DIR.mkdir(parents=True, exist_ok=True)
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

DB_PATH = DATA_DIR / "recipes.db"
PORT = int(os.environ.get("PORT", "5050"))

ALLOWED_IMAGE_EXT = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
}

app = Flask(__name__, static_folder=str(DIST_DIR), static_url_path="")
app.config["MAX_CONTENT_LENGTH"] = 50 * 1024 * 1024
MAX_SINGLE_IMAGE_BYTES = 8 * 1024 * 1024


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db():
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS recipes (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              title TEXT NOT NULL,
              image_url TEXT NOT NULL DEFAULT '',
              description TEXT NOT NULL DEFAULT '',
              servings TEXT NOT NULL DEFAULT '',
              prep_time TEXT NOT NULL DEFAULT '',
              source TEXT NOT NULL DEFAULT '',
              source_url TEXT NOT NULL DEFAULT '',
              rating INTEGER NOT NULL DEFAULT 0 CHECK (rating >= 0 AND rating <= 5),
              ingredients_json TEXT NOT NULL DEFAULT '[]',
              instructions_json TEXT NOT NULL DEFAULT '[]',
              notes TEXT NOT NULL DEFAULT '',
              youtube_url TEXT NOT NULL DEFAULT '',
              version INTEGER NOT NULL DEFAULT 1,
              created_at TEXT NOT NULL DEFAULT (datetime('now')),
              updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS tags (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              name TEXT NOT NULL UNIQUE COLLATE NOCASE
            );
            CREATE TABLE IF NOT EXISTS recipe_tags (
              recipe_id INTEGER NOT NULL,
              tag_id INTEGER NOT NULL,
              PRIMARY KEY (recipe_id, tag_id),
              FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE,
              FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
            );
            """
        )
        cols = [r["name"] for r in conn.execute("PRAGMA table_info(recipes)").fetchall()]
        if "version" not in cols:
            conn.execute("ALTER TABLE recipes ADD COLUMN version INTEGER NOT NULL DEFAULT 1")


def sanitize_url(raw: str) -> str:
    val = (raw or "").strip()
    if not val:
        return ""
    parsed = urlparse(val)
    return val if parsed.scheme in ("http", "https") else ""


def sanitize_image_url(raw: str) -> str:
    val = (raw or "").strip()
    if not val:
        return ""
    if (val.startswith("/uploads/") or val.startswith("/src/assets/")) and ".." not in val:
        return val
    return sanitize_url(val)


def row_to_recipe(conn, row):
    tags = [
        r["name"]
        for r in conn.execute(
            """SELECT t.name FROM tags t
               INNER JOIN recipe_tags rt ON rt.tag_id = t.id
               WHERE rt.recipe_id = ? ORDER BY t.name COLLATE NOCASE ASC""",
            (row["id"],),
        ).fetchall()
    ]
    return {
        "id": row["id"],
        "version": row["version"] if "version" in row.keys() and row["version"] else 1,
        "title": row["title"],
        "imageUrl": row["image_url"],
        "description": row["description"],
        "servings": row["servings"],
        "prepTime": row["prep_time"],
        "source": row["source"],
        "sourceUrl": row["source_url"],
        "rating": row["rating"],
        "ingredients": json.loads(row["ingredients_json"] or "[]"),
        "instructions": json.loads(row["instructions_json"] or "[]"),
        "notes": row["notes"],
        "tags": tags,
        "youtubeUrl": row["youtube_url"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def sync_tags(conn, recipe_id: int, tag_names):
    conn.execute("DELETE FROM recipe_tags WHERE recipe_id = ?", (recipe_id,))
    for raw in tag_names or []:
        name = str(raw).strip()
        if not name:
            continue
        conn.execute("INSERT OR IGNORE INTO tags (name) VALUES (?)", (name,))
        row = conn.execute("SELECT id FROM tags WHERE name = ? COLLATE NOCASE", (name,)).fetchone()
        if row:
            conn.execute(
                "INSERT OR IGNORE INTO recipe_tags (recipe_id, tag_id) VALUES (?, ?)",
                (recipe_id, row["id"]),
            )


def resolve_local_image(image_url: str):
    if not image_url or ".." in image_url:
        return None
    if image_url.startswith("/uploads/"):
        name = os.path.basename(image_url)
        target = (UPLOADS_DIR / name).resolve()
        if str(target).startswith(str(UPLOADS_DIR.resolve()) + os.sep) and target.is_file():
            return str(target)
    if image_url.startswith("/src/assets/images/"):
        name = os.path.basename(image_url)
        for base in (DIST_DIR / "src" / "assets" / "images", PROJECT_ROOT / "src" / "assets" / "images"):
            target = (base / name).resolve()
            if str(target).startswith(str(base.resolve()) + os.sep) and target.is_file():
                return str(target)
    return None


def detect_image_format(data: bytes):
    if not data or len(data) < 12:
        return None
    if data[:3] == b"\xff\xd8\xff":
        return ("image/jpeg", ".jpg")
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return ("image/png", ".png")
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return ("image/gif", ".gif")
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ("image/webp", ".webp")
    return None


def read_local_image_bytes(image_url: str):
    img_path = resolve_local_image(image_url)
    if not img_path:
        return None
    try:
        if os.path.getsize(img_path) > MAX_SINGLE_IMAGE_BYTES:
            return None
        with open(img_path, "rb") as f:
            raw = f.read()
        fmt = detect_image_format(raw)
        if not fmt:
            return None
        return raw, fmt[0], fmt[1]
    except OSError:
        return None


def save_validated_image_bytes(raw: bytes):
    if not raw or len(raw) < 12 or len(raw) > MAX_SINGLE_IMAGE_BYTES:
        return None
    fmt = detect_image_format(raw)
    if not fmt:
        return None
    filename = f"{uuid.uuid4()}{fmt[1]}"
    target = (UPLOADS_DIR / filename).resolve()
    if not str(target).startswith(str(UPLOADS_DIR.resolve()) + os.sep):
        return None
    with open(target, "wb") as f:
        f.write(raw)
    return f"/uploads/{filename}"


DATA_URL_IMAGE_RE = re.compile(
    r"^data:image/(jpeg|jpg|png|webp|gif);base64,([A-Za-z0-9+/=\s]+)$", re.I
)


def save_data_url_image(raw_data_url):
    if not isinstance(raw_data_url, str):
        return None
    trimmed = raw_data_url.strip()
    if not trimmed or len(trimmed) > int(MAX_SINGLE_IMAGE_BYTES * 1.4):
        return None
    m = DATA_URL_IMAGE_RE.match(trimmed)
    if not m:
        return None
    try:
        decoded = base64.b64decode(re.sub(r"\s+", "", m.group(2)), validate=True)
    except Exception:
        return None
    return save_validated_image_bytes(decoded)


def scale_number_str(token: str, mult: float) -> str:
    val = float(token.replace(",", ".")) * mult
    if abs(val - round(val)) < 0.015:
        return str(int(round(val)))
    return str(round(val, 2)).rstrip("0").rstrip(".").replace(".", ",")


def scale_ingredient_text(line: str, mult: float) -> str:
    if abs(mult - 1.0) < 0.001:
        return line
    m = re.match(r"^(\d+(?:[.,]\d+)?)\s*(.*)$", line.strip())
    if m:
        return f"{scale_number_str(m.group(1), mult)} {m.group(2)}".strip()
    return line


def build_recipe_pdf(recipe: dict, mode: str, scale: float) -> bytes:
    from fpdf import FPDF

    is_compact = mode == "compact"
    pdf = FPDF(format="A4")
    margin = 12 if is_compact else 16
    pdf.set_margins(margin, margin, margin)
    pdf.set_auto_page_break(auto=True, margin=margin)
    pdf.add_page()

    dejavu = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
    dejavu_b = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
    if os.path.exists(dejavu) and os.path.exists(dejavu_b):
        pdf.add_font("DejaVu", "", dejavu)
        pdf.add_font("DejaVu", "B", dejavu_b)
        font_family = "DejaVu"
    else:
        font_family = "Helvetica"

    pdf.set_font(font_family, "B", 15 if is_compact else 19)
    pdf.multi_cell(0, 7 if is_compact else 9, recipe["title"])

    meta = [
        f"Idő: {recipe['prepTime']}" if recipe.get("prepTime") else "",
        f"Adag: {recipe['servings']}" if recipe.get("servings") else "",
        f"{scale:g}× adagolás" if abs(scale - 1.0) > 0.001 else "",
        f"Forrás: {recipe['source']}" if recipe.get("source") else "",
        f"Verzió: v{recipe.get('version', 1)}",
    ]
    meta_str = "  ·  ".join([m for m in meta if m])
    pdf.set_font(font_family, "", 8.5 if is_compact else 9.5)
    pdf.set_text_color(75, 85, 80)
    pdf.multi_cell(0, 5, meta_str)
    pdf.set_text_color(20, 23, 21)

    if not is_compact and recipe.get("description"):
        pdf.ln(2)
        pdf.multi_cell(0, 5.5, recipe["description"])

    pdf.ln(3)
    if not is_compact and recipe.get("imageUrl"):
        img_path = resolve_local_image(recipe["imageUrl"])
        if img_path:
            try:
                pdf.image(img_path, w=min(178, pdf.w - 2 * margin))
                pdf.ln(4)
            except Exception:
                pass

    pdf.set_font(font_family, "B", 10 if is_compact else 12)
    pdf.cell(0, 6, "Hozzávalók", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font(font_family, "", 8.5 if is_compact else 10)
    for line in recipe.get("ingredients", []):
        pdf.multi_cell(0, 4.5 if is_compact else 5.5, f"• {scale_ingredient_text(line, scale)}")

    pdf.ln(3)
    pdf.set_font(font_family, "B", 10 if is_compact else 12)
    pdf.cell(0, 6, "Elkészítés", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font(font_family, "", 8.5 if is_compact else 10)
    for idx, step in enumerate(recipe.get("instructions", []), start=1):
        pdf.multi_cell(0, 4.8 if is_compact else 5.8, f"{idx}. {step}")
        pdf.ln(1 if is_compact else 1.5)

    if recipe.get("notes"):
        pdf.ln(2)
        pdf.set_font(font_family, "B", 9 if is_compact else 10)
        pdf.cell(0, 5.5, "Megjegyzés:", new_x="LMARGIN", new_y="NEXT")
        pdf.set_font(font_family, "", 8.5 if is_compact else 9.5)
        pdf.multi_cell(0, 4.8, recipe["notes"])

    return bytes(pdf.output())


@app.get("/uploads/<path:filename>")
def serve_upload(filename):
    safe_name = os.path.basename(filename)
    if not re.match(r"^[a-f0-9-]+\.(jpg|png|webp|gif)$", safe_name, re.I):
        return jsonify({"error": "Érvénytelen fájlnév."}), 400
    return send_from_directory(UPLOADS_DIR, safe_name)


@app.get("/api/health")
def health():
    return jsonify({"ok": True, "port": PORT, "version": APP_VERSION, "runtime": "python-venv"})


@app.get("/api/recipes")
def api_list_recipes():
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM recipes ORDER BY updated_at DESC, id DESC").fetchall()
        return jsonify([row_to_recipe(conn, r) for r in rows])


@app.get("/api/recipes/<int:recipe_id>/print")
def api_recipe_print_page(recipe_id):
    mode = "compact" if request.args.get("mode") == "compact" else "photo"
    try:
        scale = float(request.args.get("scale", "1"))
        scale = scale if 0.1 <= scale <= 50 else 1.0
    except ValueError:
        scale = 1.0

    with get_db() as conn:
        row = conn.execute("SELECT * FROM recipes WHERE id = ?", (recipe_id,)).fetchone()
        if not row:
            return "A recept nem található.", 404
        recipe = row_to_recipe(conn, row)

    is_compact = mode == "compact"
    meta = [
        f"Idő: {recipe['prepTime']}" if recipe.get("prepTime") else "",
        f"Adag: {recipe['servings']}" if recipe.get("servings") else "",
        f"{scale:g}× adagolás" if abs(scale - 1.0) > 0.001 else "",
        f"Forrás: {recipe['source']}" if recipe.get("source") else "",
        f"Verzió: v{recipe.get('version', 1)}",
    ]
    meta_html = " · ".join(html_escape(m) for m in meta if m)
    img_url = recipe.get("imageUrl", "")
    img_html = (
        f'<div style="margin:14px 0;"><img src="{html_escape(img_url)}" style="width:100%;max-height:240px;object-fit:cover;border-radius:8px;" /></div>'
        if (not is_compact and img_url)
        else ""
    )
    ing_html = "".join(
        f"<li>• {html_escape(scale_ingredient_text(line, scale))}</li>"
        for line in recipe.get("ingredients", [])
    )
    steps_html = "".join(
        f"<li style='margin-bottom:6px;'><strong>{i}.</strong> {html_escape(step)}</li>"
        for i, step in enumerate(recipe.get("instructions", []), start=1)
    )
    notes_html = (
        f"<p style='margin-top:12px;border-top:1px solid #ddd;padding-top:8px;'><strong>Megjegyzés:</strong> {html_escape(recipe['notes'])}</p>"
        if recipe.get("notes")
        else ""
    )
    cols = "1fr 1.65fr" if is_compact else "1fr 1.5fr"
    font_sz = "9.5pt" if is_compact else "10.5pt"
    html = f"""<!doctype html><html lang="hu"><head><meta charset="utf-8"><title>{html_escape(recipe['title'])}</title>
    <style>@page{{size:A4;margin:14mm;}}body{{font-family:sans-serif;font-size:{font_sz};color:#141715;margin:0;padding:16px;}}
    .bar{{margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;}}
    .grid{{display:grid;grid-template-columns:{cols};gap:20px;}}ul,ol{{list-style:none;padding:0;margin:0;}}
    @media print{{.bar{{display:none !important;}}body{{padding:0;}}}}</style></head><body>
    <div class="bar"><strong>ReceptTár</strong><button onclick="window.print()" style="padding:8px 14px;background:#1f5e4b;color:#fff;border:0;border-radius:6px;cursor:pointer;">Nyomtatás</button></div>
    <h1 style="margin:0 0 6px;">{html_escape(recipe['title'])}</h1>
    <div style="color:#555;font-size:9pt;margin-bottom:10px;">{meta_html}</div>{img_html}
    <div class="grid"><div><h3>Hozzávalók</h3><ul>{ing_html}</ul></div><div><h3>Elkészítés</h3><ol>{steps_html}</ol></div></div>
    {notes_html}<script>window.addEventListener('load',function(){{setTimeout(function(){{window.print();}},250);}});</script></body></html>"""
    return html, 200, {"Content-Type": "text/html; charset=utf-8"}


@app.get("/api/recipes/<int:recipe_id>/pdf")
def api_recipe_pdf(recipe_id):
    mode = "compact" if request.args.get("mode") == "compact" else "photo"
    try:
        scale = float(request.args.get("scale", "1"))
        scale = scale if 0.1 <= scale <= 50 else 1.0
    except ValueError:
        scale = 1.0

    with get_db() as conn:
        row = conn.execute("SELECT * FROM recipes WHERE id = ?", (recipe_id,)).fetchone()
        if not row:
            return jsonify({"error": "A recept nem található."}), 404
        recipe = row_to_recipe(conn, row)

    pdf_bytes = build_recipe_pdf(recipe, mode, scale)
    suffix = "helytakarekos" if mode == "compact" else "fenykepes"
    return send_file(
        io.BytesIO(pdf_bytes),
        mimetype="application/pdf",
        as_attachment=True,
        download_name=f"recept-{recipe_id}-{suffix}-v{recipe['version']}.pdf",
    )


@app.post("/api/recipes")
def api_create_recipe():
    body = request.get_json(silent=True) or {}
    title = str(body.get("title") or "").strip()
    if not title:
        return jsonify({"error": "A recept címe kötelező."}), 400
    with get_db() as conn:
        cur = conn.execute(
            """INSERT INTO recipes (
                title, image_url, description, servings, prep_time, source, source_url,
                rating, ingredients_json, instructions_json, notes, youtube_url, version
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)""",
            (
                title,
                sanitize_image_url(body.get("imageUrl", "")),
                str(body.get("description") or "").strip(),
                str(body.get("servings") or "").strip(),
                str(body.get("prepTime") or "").strip(),
                str(body.get("source") or "").strip(),
                sanitize_url(body.get("sourceUrl", "")),
                max(0, min(5, int(body.get("rating") or 0))),
                json.dumps([str(x).strip() for x in (body.get("ingredients") or []) if str(x).strip()]),
                json.dumps([str(x).strip() for x in (body.get("instructions") or []) if str(x).strip()]),
                str(body.get("notes") or "").strip(),
                sanitize_url(body.get("youtubeUrl", "")),
            ),
        )
        recipe_id = cur.lastrowid
        sync_tags(conn, recipe_id, body.get("tags") or [])
        row = conn.execute("SELECT * FROM recipes WHERE id = ?", (recipe_id,)).fetchone()
        return jsonify(row_to_recipe(conn, row)), 201


@app.put("/api/recipes/<int:recipe_id>")
def api_update_recipe(recipe_id):
    body = request.get_json(silent=True) or {}
    title = str(body.get("title") or "").strip()
    if not title:
        return jsonify({"error": "A recept címe kötelező."}), 400
    with get_db() as conn:
        cur = conn.execute(
            """UPDATE recipes
               SET title=?, image_url=?, description=?, servings=?, prep_time=?, source=?,
                   source_url=?, rating=?, ingredients_json=?, instructions_json=?,
                   notes=?, youtube_url=?, version=version+1, updated_at=datetime('now')
               WHERE id=?""",
            (
                title,
                sanitize_image_url(body.get("imageUrl", "")),
                str(body.get("description") or "").strip(),
                str(body.get("servings") or "").strip(),
                str(body.get("prepTime") or "").strip(),
                str(body.get("source") or "").strip(),
                sanitize_url(body.get("sourceUrl", "")),
                max(0, min(5, int(body.get("rating") or 0))),
                json.dumps([str(x).strip() for x in (body.get("ingredients") or []) if str(x).strip()]),
                json.dumps([str(x).strip() for x in (body.get("instructions") or []) if str(x).strip()]),
                str(body.get("notes") or "").strip(),
                sanitize_url(body.get("youtubeUrl", "")),
                recipe_id,
            ),
        )
        if cur.rowcount == 0:
            return jsonify({"error": "A recept nem található."}), 404
        sync_tags(conn, recipe_id, body.get("tags") or [])
        row = conn.execute("SELECT * FROM recipes WHERE id = ?", (recipe_id,)).fetchone()
        return jsonify(row_to_recipe(conn, row))


@app.patch("/api/recipes/<int:recipe_id>/rating")
def api_rate_recipe(recipe_id):
    body = request.get_json(silent=True) or {}
    rating = max(0, min(5, int(body.get("rating") or 0)))
    with get_db() as conn:
        cur = conn.execute(
            "UPDATE recipes SET rating=?, updated_at=datetime('now') WHERE id=?",
            (rating, recipe_id),
        )
        if cur.rowcount == 0:
            return jsonify({"error": "A recept nem található."}), 404
        row = conn.execute("SELECT * FROM recipes WHERE id = ?", (recipe_id,)).fetchone()
        return jsonify(row_to_recipe(conn, row))


@app.delete("/api/recipes/<int:recipe_id>")
def api_delete_recipe(recipe_id):
    with get_db() as conn:
        cur = conn.execute("DELETE FROM recipes WHERE id = ?", (recipe_id,))
        if cur.rowcount == 0:
            return jsonify({"error": "A recept nem található."}), 404
    return jsonify({"deleted": True, "id": recipe_id})


@app.get("/api/tags")
def api_list_tags():
    with get_db() as conn:
        rows = conn.execute(
            """SELECT t.id, t.name, COUNT(rt.recipe_id) AS count
               FROM tags t LEFT JOIN recipe_tags rt ON rt.tag_id = t.id
               GROUP BY t.id, t.name ORDER BY t.name COLLATE NOCASE ASC"""
        ).fetchall()
        return jsonify([dict(r) for r in rows])


@app.post("/api/tags")
def api_create_tag():
    name = str((request.get_json(silent=True) or {}).get("name") or "").strip()
    if not name:
        return jsonify({"error": "A címke neve nem lehet üres."}), 400
    with get_db() as conn:
        conn.execute("INSERT OR IGNORE INTO tags (name) VALUES (?)", (name,))
        row = conn.execute(
            """SELECT t.id, t.name, COUNT(rt.recipe_id) AS count
               FROM tags t LEFT JOIN recipe_tags rt ON rt.tag_id = t.id
               WHERE t.name = ? COLLATE NOCASE GROUP BY t.id, t.name""",
            (name,),
        ).fetchone()
        return jsonify(dict(row)), 201


@app.put("/api/tags/<int:tag_id>")
def api_rename_tag(tag_id):
    name = str((request.get_json(silent=True) or {}).get("name") or "").strip()
    if not name:
        return jsonify({"error": "A címke új neve nem lehet üres."}), 400
    with get_db() as conn:
        conn.execute("UPDATE tags SET name = ? WHERE id = ?", (name, tag_id))
        row = conn.execute(
            """SELECT t.id, t.name, COUNT(rt.recipe_id) AS count
               FROM tags t LEFT JOIN recipe_tags rt ON rt.tag_id = t.id
               WHERE t.id = ? GROUP BY t.id, t.name""",
            (tag_id,),
        ).fetchone()
        if not row:
            return jsonify({"error": "A címke nem található."}), 404
        return jsonify(dict(row))


@app.delete("/api/tags/<int:tag_id>")
def api_delete_tag(tag_id):
    with get_db() as conn:
        conn.execute("DELETE FROM tags WHERE id = ?", (tag_id,))
    return jsonify({"deleted": True, "id": tag_id})


@app.post("/api/upload/image")
def api_upload_image():
    file = request.files.get("image")
    if not file or file.mimetype not in ALLOWED_IMAGE_EXT:
        return jsonify({"error": "Csak JPG, PNG, WEBP vagy GIF kép tölthető fel."}), 400
    filename = f"{uuid.uuid4()}{ALLOWED_IMAGE_EXT[file.mimetype]}"
    file.save(UPLOADS_DIR / filename)
    return jsonify({"imageUrl": f"/uploads/{filename}"}), 201


EXCEL_COLUMNS = [
    ("Cím", "title", 32),
    ("Leírás", "description", 42),
    ("Adag", "servings", 16),
    ("Elkészítési idő", "prepTime", 18),
    ("Forrás / Szerző", "source", 24),
    ("Forrás URL", "sourceUrl", 30),
    ("Értékelés (0-5)", "rating", 16),
    ("Címkék (vesszővel)", "tags", 28),
    ("Hozzávalók (soronként)", "ingredients", 44),
    ("Utasítások (soronként)", "instructions", 54),
    ("Megjegyzések", "notes", 36),
    ("YouTube URL", "youtubeUrl", 30),
    ("Fénykép URL", "imageUrl", 32),
    ("Verzió", "version", 10),
    ("Létrehozva", "createdAt", 20),
    ("Módosítva", "updatedAt", 20),
]


def safe_excel_text(val) -> str:
    text = str(val if val is not None else "")
    if text and text[0] in ("=", "@", "+"):
        return "'" + text
    return text


def clean_excel_cell(val) -> str:
    if val is None:
        return ""
    text = str(val).strip()
    if len(text) >= 2 and text[0] == "'" and text[1] in ("=", "@", "+"):
        text = text[1:].strip()
    return text


def normalize_header_key(raw: str) -> str:
    decomposed = unicodedata.normalize("NFD", raw.lower())
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-z0-9]+", "", stripped)


def map_excel_header(header: str):
    key = normalize_header_key(header)
    if not key:
        return None
    if key in ("cim", "title", "nev", "receptnev"):
        return "title"
    if key in ("leiras", "description", "rovidleiras"):
        return "description"
    if key in ("adag", "servings", "adagszam"):
        return "servings"
    if key in ("elkeszitesiido", "ido", "preptime", "time"):
        return "prepTime"
    if key in ("forrasszerzo", "forras", "szerzo", "source"):
        return "source"
    if key in ("forrasurl", "sourceurl", "receptforrasurl"):
        return "sourceUrl"
    if key.startswith("ertekeles") or key in ("rating", "csillag"):
        return "rating"
    if key.startswith("cimke") or key in ("tags", "tag"):
        return "tags"
    if key.startswith("hozzavalok") or key == "ingredients":
        return "ingredients"
    if key.startswith("utasitasok") or key in ("elkeszites", "instructions"):
        return "instructions"
    if key.startswith("megjegyzes") or key == "notes":
        return "notes"
    if "youtube" in key:
        return "youtubeUrl"
    if key in ("fenykepurl", "kepurl", "imageurl"):
        return "imageUrl"
    if key in ("verzio", "version"):
        return "version"
    return None


def build_excel_workbook_bytes(recipes: list, tags: list, include_images: bool = True) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    wb = Workbook()
    ws = wb.active
    ws.title = "Receptek"
    ws.freeze_panes = "A2"

    header_font = Font(bold=True, color="FFFFFF", size=10)
    header_fill = PatternFill(start_color="1F5E4B", end_color="1F5E4B", fill_type="solid")
    header_align = Alignment(vertical="center", horizontal="left", wrap_text=True)
    body_align = Alignment(vertical="top", wrap_text=True)

    columns = ([("Fénykép", "photo", 18)] if include_images else []) + EXCEL_COLUMNS

    ws.row_dimensions[1].height = 24
    for col_idx, (header, _, width) in enumerate(columns, start=1):
        cell = ws.cell(row=1, column=col_idx, value=header)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = header_align
        ws.column_dimensions[get_column_letter(col_idx)].width = width

    openpyxl_img_cls = None
    if include_images:
        try:
            from openpyxl.drawing.image import Image as XLImage

            openpyxl_img_cls = XLImage
        except Exception:
            openpyxl_img_cls = None

    for r in recipes:
        row_values = ([""] if include_images else []) + [
            safe_excel_text(r.get("title", "")),
            safe_excel_text(r.get("description", "")),
            safe_excel_text(r.get("servings", "")),
            safe_excel_text(r.get("prepTime", "")),
            safe_excel_text(r.get("source", "")),
            safe_excel_text(r.get("sourceUrl", "")),
            int(r.get("rating") or 0),
            safe_excel_text(", ".join(r.get("tags") or [])),
            safe_excel_text("\n".join(r.get("ingredients") or [])),
            safe_excel_text("\n".join(r.get("instructions") or [])),
            safe_excel_text(r.get("notes", "")),
            safe_excel_text(r.get("youtubeUrl", "")),
            safe_excel_text(r.get("imageUrl", "")),
            int(r.get("version") or 1),
            str(r.get("createdAt") or ""),
            str(r.get("updatedAt") or ""),
        ]
        ws.append(row_values)
        current_row = ws.max_row
        for c in ws[current_row]:
            c.alignment = body_align

        if include_images and openpyxl_img_cls and r.get("imageUrl"):
            loaded = read_local_image_bytes(r["imageUrl"])
            if loaded:
                raw_bytes, mime, _ = loaded
                if mime in ("image/jpeg", "image/png", "image/gif"):
                    try:
                        xl_img = openpyxl_img_cls(io.BytesIO(raw_bytes))
                        xl_img.width = 112
                        xl_img.height = 84
                        ws.row_dimensions[current_row].height = 66
                        ws.add_image(xl_img, f"A{current_row}")
                    except Exception:
                        pass

    ws_tags = wb.create_sheet("Címkék")
    ws_tags.freeze_panes = "A2"
    ws_tags.row_dimensions[1].height = 24
    for col_idx, (title, width) in enumerate([("Címke neve", 28), ("Receptek száma", 18)], start=1):
        cell = ws_tags.cell(row=1, column=col_idx, value=title)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = header_align
        ws_tags.column_dimensions[get_column_letter(col_idx)].width = width

    for t in tags:
        ws_tags.append([safe_excel_text(t.get("name", "")), int(t.get("count") or 0)])

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def parse_excel_workbook_bytes(raw_bytes: bytes):
    from openpyxl import load_workbook

    wb = load_workbook(io.BytesIO(raw_bytes), data_only=True)
    ws = None
    for candidate in ("Receptek", "Recipes"):
        if candidate in wb.sheetnames:
            ws = wb[candidate]
            break
    if ws is None and wb.worksheets:
        ws = wb.worksheets[0]

    if ws is None or ws.max_row < 2:
        raise ValueError("Az Excel fájl üres vagy nem tartalmaz recept sorokat.")

    col_field_map = {}
    for col_idx in range(1, ws.max_column + 1):
        header_text = clean_excel_cell(ws.cell(row=1, column=col_idx).value)
        field = map_excel_header(header_text)
        if field:
            col_field_map[col_idx] = field

    if "title" not in col_field_map.values():
        raise ValueError(
            "Hiányzik a „Cím” (vagy „Title”) oszlop az első sorból. Használd az exportált Excel formátumot vagy az üres sablont."
        )

    embedded_images_by_row = {}
    for img in getattr(ws, "_images", []):
        try:
            anchor = getattr(img, "anchor", None)
            anchor_from = getattr(anchor, "_from", None)
            if anchor_from is None:
                continue
            row_num = int(anchor_from.row) + 1
            if row_num >= 2 and row_num not in embedded_images_by_row:
                img_bytes = img._data()
                if img_bytes:
                    embedded_images_by_row[row_num] = img_bytes
        except Exception:
            continue

    recipes = []
    imported_images = 0
    for row_idx in range(2, ws.max_row + 1):
        rec = {}
        has_any = False
        for col_idx, field in col_field_map.items():
            val = clean_excel_cell(ws.cell(row=row_idx, column=col_idx).value)
            if val:
                has_any = True
            rec[field] = val
        if not has_any or not rec.get("title"):
            continue
        try:
            rating = max(0, min(5, round(float((rec.get("rating") or "0").replace(",", ".")))))
        except ValueError:
            rating = 0
        try:
            version = max(1, round(float((rec.get("version") or "1").replace(",", "."))))
        except ValueError:
            version = 1

        image_url = sanitize_image_url(rec.get("imageUrl", ""))
        if row_idx in embedded_images_by_row:
            saved_url = save_validated_image_bytes(embedded_images_by_row[row_idx])
            if saved_url:
                image_url = saved_url
                imported_images += 1

        ingredients = [l.strip() for l in re.split(r"\r?\n", rec.get("ingredients", "")) if l.strip()]
        instructions = [
            re.sub(r"^\d+[.)]\s*", "", l.strip()).strip()
            for l in re.split(r"\r?\n", rec.get("instructions", ""))
            if l.strip()
        ]
        tags = [t.strip() for t in re.split(r"[,;|\n]", rec.get("tags", "")) if t.strip()]

        recipes.append(
            {
                "title": rec["title"],
                "description": rec.get("description", ""),
                "servings": rec.get("servings", ""),
                "prepTime": rec.get("prepTime", ""),
                "source": rec.get("source", ""),
                "sourceUrl": sanitize_url(rec.get("sourceUrl", "")),
                "rating": rating,
                "tags": tags,
                "ingredients": ingredients,
                "instructions": instructions,
                "notes": rec.get("notes", ""),
                "youtubeUrl": sanitize_url(rec.get("youtubeUrl", "")),
                "imageUrl": image_url,
                "version": version,
            }
        )

    standalone_tags = []
    for tag_sheet_name in ("Címkék", "Tags"):
        if tag_sheet_name in wb.sheetnames:
            ws_t = wb[tag_sheet_name]
            for row_idx in range(2, ws_t.max_row + 1):
                name = clean_excel_cell(ws_t.cell(row=row_idx, column=1).value)
                if name:
                    standalone_tags.append(name)
            break

    return recipes, standalone_tags, imported_images


def import_database_records(incoming_recipes: list, standalone_tags: list, mode: str):
    valid_recipes = [
        item
        for item in incoming_recipes
        if isinstance(item, dict) and str(item.get("title") or "").strip()
    ]
    if not valid_recipes:
        raise ValueError("Nem található érvényes, címmel rendelkező recept az import fájlban.")

    clean_standalone = [str(t).strip() for t in (standalone_tags or []) if str(t).strip()]
    imported_recipes = 0
    imported_tags = 0

    with get_db() as conn:
        if mode == "replace":
            conn.execute("DELETE FROM recipe_tags")
            conn.execute("DELETE FROM recipes")
            conn.execute("DELETE FROM tags")

        for name in clean_standalone:
            cur = conn.execute("INSERT OR IGNORE INTO tags (name) VALUES (?)", (name,))
            if cur.rowcount > 0:
                imported_tags += 1

        for item in valid_recipes:
            title = str(item.get("title") or "").strip()
            try:
                rating = max(0, min(5, int(round(float(item.get("rating") or 0)))))
            except (ValueError, TypeError):
                rating = 0
            try:
                version = max(1, int(round(float(item.get("version") or 1))))
            except (ValueError, TypeError):
                version = 1

            cur = conn.execute(
                """INSERT INTO recipes (
                    title, image_url, description, servings, prep_time, source, source_url,
                    rating, ingredients_json, instructions_json, notes, youtube_url, version
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    title,
                    sanitize_image_url(item.get("imageUrl", "")),
                    str(item.get("description") or "").strip(),
                    str(item.get("servings") or "").strip(),
                    str(item.get("prepTime") or "").strip(),
                    str(item.get("source") or "").strip(),
                    sanitize_url(item.get("sourceUrl", "")),
                    rating,
                    json.dumps([str(x).strip() for x in (item.get("ingredients") or []) if str(x).strip()]),
                    json.dumps([str(x).strip() for x in (item.get("instructions") or []) if str(x).strip()]),
                    str(item.get("notes") or "").strip(),
                    sanitize_url(item.get("youtubeUrl", "")),
                    version,
                ),
            )
            sync_tags(conn, cur.lastrowid, item.get("tags") or [])
            imported_recipes += 1

        total_recipes = conn.execute("SELECT COUNT(*) AS c FROM recipes").fetchone()["c"]
        total_tags = conn.execute("SELECT COUNT(*) AS c FROM tags").fetchone()["c"]

    return {
        "importedRecipes": imported_recipes,
        "importedTags": imported_tags,
        "mode": mode,
        "totalRecipes": total_recipes,
        "totalTags": total_tags,
    }


def list_all_tags_with_counts(conn):
    rows = conn.execute(
        """SELECT t.id, t.name, COUNT(rt.recipe_id) AS count
           FROM tags t LEFT JOIN recipe_tags rt ON rt.tag_id = t.id
           GROUP BY t.id, t.name ORDER BY t.name COLLATE NOCASE ASC"""
    ).fetchall()
    return [dict(r) for r in rows]


@app.get("/api/export")
@app.get("/api/export/json")
def api_export_json():
    include_images = request.args.get("includeImages", "1") not in ("0", "false", "False")
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM recipes ORDER BY id ASC").fetchall()
        recipes = [row_to_recipe(conn, r) for r in rows]
        tags = list_all_tags_with_counts(conn)

    embedded_count = 0
    if include_images:
        for r in recipes:
            if r.get("imageUrl"):
                loaded = read_local_image_bytes(r["imageUrl"])
                if loaded:
                    raw_bytes, mime, _ = loaded
                    r["imageData"] = f"data:{mime};base64,{base64.b64encode(raw_bytes).decode('ascii')}"
                    embedded_count += 1

    date_tag = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    suffix = "-kepekkel" if include_images else ""
    resp = jsonify(
        {
            "version": 3,
            "appVersion": APP_VERSION,
            "exportedAt": datetime.now(timezone.utc).isoformat(),
            "includesImages": include_images,
            "embeddedImageCount": embedded_count,
            "tags": [t["name"] for t in tags],
            "recipes": recipes,
        }
    )
    resp.headers["Content-Disposition"] = f'attachment; filename="recepttar-adatbazis-{date_tag}{suffix}.json"'
    return resp


@app.get("/api/export/excel")
def api_export_excel():
    include_images = request.args.get("includeImages", "1") not in ("0", "false", "False")
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM recipes ORDER BY id ASC").fetchall()
        recipes = [row_to_recipe(conn, r) for r in rows]
        tags = list_all_tags_with_counts(conn)
    date_tag = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    suffix = "-kepekkel" if include_images else ""
    xlsx_bytes = build_excel_workbook_bytes(recipes, tags, include_images=include_images)
    return send_file(
        io.BytesIO(xlsx_bytes),
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        as_attachment=True,
        download_name=f"recepttar-adatbazis-{date_tag}{suffix}.xlsx",
    )


@app.get("/api/export/excel-template")
def api_export_excel_template():
    sample = {
        "title": "Példa: Házi Palacsinta",
        "description": "Vékony, rugalmas alap palacsintatészta édes vagy sós töltelékhez.",
        "servings": "12 db",
        "prepTime": "30 perc",
        "source": "Családi füzet",
        "sourceUrl": "",
        "rating": 5,
        "ingredients": [
            "200 g finomliszt",
            "2 db tojás",
            "3 dl tej",
            "1,5 dl szénsavas ásványvíz",
            "2 ek étolaj",
            "1 csipet só",
        ],
        "instructions": [
            "Keverd csomómentesre a tojást, lisztet, sót és a tejet.",
            "Add hozzá az ásványvizet és az olajat, majd pihentesd 15 percet.",
            "Forró palacsintasütőben süsd mindkét oldalát aranybarnára.",
        ],
        "notes": "Az első palacsinta előtt kevés olajjal kend ki a serpenyőt.",
        "tags": ["Desszert", "Gyors"],
        "youtubeUrl": "",
        "imageUrl": "",
        "version": 1,
        "createdAt": "",
        "updatedAt": "",
    }
    xlsx_bytes = build_excel_workbook_bytes(
        [sample], [{"name": "Desszert", "count": 1}, {"name": "Gyors", "count": 1}], include_images=True
    )
    return send_file(
        io.BytesIO(xlsx_bytes),
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        as_attachment=True,
        download_name="recepttar-import-sablon.xlsx",
    )


@app.post("/api/import/backup")
@app.post("/api/import/json")
def api_import_json():
    body = request.get_json(silent=True) or {}
    mode = "replace" if (isinstance(body, dict) and body.get("mode") == "replace") else "merge"
    raw_data = body.get("data") if isinstance(body, dict) and "data" in body else body
    incoming = raw_data.get("recipes") if isinstance(raw_data, dict) else raw_data
    standalone_tags = []
    if isinstance(raw_data, dict) and isinstance(raw_data.get("tags"), list):
        standalone_tags = [
            t["name"] if isinstance(t, dict) and "name" in t else str(t)
            for t in raw_data["tags"]
        ]
    if not isinstance(incoming, list) or len(incoming) == 0:
        return jsonify({"error": "Érvénytelen vagy üres mentési JSON fájl."}), 400
    try:
        imported_images = 0
        processed = []
        for item in incoming:
            if not isinstance(item, dict):
                continue
            item_copy = dict(item)
            candidate = item_copy.get("imageData") or (
                item_copy.get("imageUrl")
                if isinstance(item_copy.get("imageUrl"), str)
                and item_copy["imageUrl"].strip().startswith("data:image/")
                else None
            )
            if candidate:
                saved = save_data_url_image(candidate)
                if saved:
                    item_copy["imageUrl"] = saved
                    imported_images += 1
            processed.append(item_copy)

        summary = import_database_records(processed, standalone_tags, mode)
        summary["importedImages"] = imported_images
        return jsonify(summary), 201
    except ValueError as err:
        return jsonify({"error": str(err)}), 400


@app.post("/api/import/excel")
def api_import_excel():
    file = request.files.get("file")
    if not file or not file.filename or not file.filename.lower().endswith(".xlsx"):
        return jsonify({"error": "Csak .xlsx formátumú Excel munkafüzet importálható."}), 400
    mode = "replace" if request.form.get("mode") == "replace" else "merge"
    try:
        recipes, standalone_tags, imported_images = parse_excel_workbook_bytes(file.read())
        summary = import_database_records(recipes, standalone_tags, mode)
        summary["importedImages"] = imported_images
        return jsonify(summary), 201
    except Exception as err:
        return jsonify({"error": str(err) or "Nem sikerült feldolgozni az Excel fájlt."}), 400


@app.get("/", defaults={"path": ""})
@app.get("/<path:path>")
def serve_spa(path):
    target = DIST_DIR / path
    if path and target.exists() and target.is_file():
        return send_from_directory(DIST_DIR, path)
    return send_from_directory(DIST_DIR, "index.html")


if __name__ == "__main__":
    init_db()
    from waitress import serve

    print(f"ReceptTár {APP_VERSION} (Raspberry Pi 4 Python venv) fut: http://0.0.0.0:{PORT}")
    serve(app, host="0.0.0.0", port=PORT)
