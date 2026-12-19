import csv
import hashlib
import json
import re
from pathlib import Path

import psutil
import psycopg2
import requests
from dotenv import dotenv_values
from psycopg2.extras import RealDictCursor

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "reports/grupo-b"
env = dotenv_values(ROOT / ".env")
connection = psycopg2.connect(
    host="127.0.0.1",
    port=env["RAG_DB_PORT"],
    dbname=env["RAG_DB_NAME"],
    user="rag",
    password=env["RAG_DB_PASSWORD"],
)
with connection.cursor() as cursor:
    cursor.execute("SELECT current_setting('data_directory')")
    assert Path(cursor.fetchone()[0]).resolve() == (ROOT / ".runtime/pg-grupo-b").resolve()
with connection.cursor(cursor_factory=RealDictCursor) as cursor:
    cursor.execute(
        "SELECT d.id,d.title,d.category,d.visibility,d.institution AS namespace,v.id AS version_id,v.label,v.hash,v.pages,v.fingerprint,v.digest,j.state AS trabajo,(SELECT count(*) FROM chunks c WHERE c.version_id=v.id) AS fragmentos FROM documents d JOIN versions v ON v.id=d.active_version JOIN jobs j ON j.version_id=v.id ORDER BY d.title"
    )
    documents = [dict(row) for row in cursor.fetchall()]
    cursor.execute(
        "SELECT version_id,page,printed_page,useful_characters,method,status FROM source_pages ORDER BY version_id,page"
    )
    pages = [dict(row) for row in cursor.fetchall()]
    cursor.execute("SELECT version_id,content FROM chunks WHERE ordinal=0")
    headers = {str(row["version_id"]): row["content"] for row in cursor.fetchall()}
    cursor.execute(
        "SELECT count(*) AS vectores,min(vector_dims(embedding)) AS dimension_min,max(vector_dims(embedding)) AS dimension_max,min(vector_norm(embedding)) AS norma_min,max(vector_norm(embedding)) AS norma_max FROM chunks"
    )
    vectors = dict(cursor.fetchone())
    cursor.execute(
        "SELECT count(*) AS recuperables FROM chunks c WHERE NOT EXISTS(SELECT 1 FROM source_pages p WHERE p.version_id=c.version_id AND p.page BETWEEN c.page_start AND c.page_end AND p.status IN ('OCR_PENDIENTE','OCR_REVISION_REQUERIDA'))"
    )
    vectors.update(dict(cursor.fetchone()))
    cursor.execute("SELECT count(*) AS provisionales FROM staged_chunks")
    vectors.update(dict(cursor.fetchone()))
    cursor.execute(
        "SELECT current_setting('server_version') AS postgres,(SELECT extversion FROM pg_extension WHERE extname='vector') AS pgvector,pg_database_size(current_database()) AS bytes_base"
    )
    engine = dict(cursor.fetchone())
manifest = json.loads((ROOT / "scripts/corpus-grupo-b.json").read_text(encoding="utf-8"))
for item in manifest:
    path = ROOT / "datos/corpus/BanQuito-AsistenteVirtual-GrupoB" / item["nombre"]
    document = next(x for x in documents if x["hash"] == item["sha256"])
    coverage = [x for x in pages if str(x["version_id"]) == str(document["version_id"])]
    document.update(item)
    document["hash_original_verificado"] = hashlib.sha256(path.read_bytes()).hexdigest() == item["sha256"]
    document["paginas_cubiertas"] = len(coverage)
    document["paginas_ocr"] = [x["page"] for x in coverage if x["method"] == "OCR_SPA"]
    document["paginas_pendientes_revision"] = [x["page"] for x in coverage if x["status"] != "RECUPERADA"]
    document["cobertura"] = (
        "COMPLETA"
        if not document["paginas_pendientes_revision"] and len(coverage) == item["paginas"]
        else "PARCIAL"
    )
    header = headers.get(str(document["version_id"]), "")
    version = re.search(r"Versi[oó]n\s+([0-9.]+)", header)
    date = re.search(r"Vigente desde el\s+([0-9]+ de \w+ de [0-9]{4})", header)
    document["version_declarada_en_texto"] = version.group(1) if version else "No identificada en cabecera"
    document["fecha_declarada_en_texto"] = date.group(1) if date else "No identificada en cabecera"
summary = {
    "documentos": documents,
    "paginas_registradas": len(pages),
    "paginas_ocr": sum(x["method"] == "OCR_SPA" for x in pages),
    "paginas_pendientes_revision": sum(x["status"] != "RECUPERADA" for x in pages),
    "vectores": vectors,
    "motor": engine,
    "ollama": requests.get("http://127.0.0.1:11434/api/version", timeout=10).json(),
    "modelos": requests.get("http://127.0.0.1:11434/api/tags", timeout=10).json()["models"],
    "hardware": {
        "ram_total": psutil.virtual_memory().total,
        "ram_disponible_muestra": psutil.virtual_memory().available,
        "cpu_logicos": psutil.cpu_count(),
        "cpu_fisicos": psutil.cpu_count(logical=False),
        "ejecucion": "CPU",
        "gpu_identificada": "Intel Iris Xe integrada, no utilizada por Ollama",
    },
}
(OUT / "estado-db.json").write_text(
    json.dumps(summary, ensure_ascii=False, indent=2, default=str), encoding="utf-8"
)
for name, rows, fields in [
    (
        "inventario-final-pdf.csv",
        documents,
        [
            "numero",
            "nombre",
            "paginas",
            "hash",
            "hash_original_verificado",
            "fragmentos",
            "paginas_ocr",
            "paginas_pendientes_revision",
            "cobertura",
            "version_declarada_en_texto",
            "fecha_declarada_en_texto",
        ],
    ),
    (
        "inventario-final-paginas.csv",
        pages,
        ["version_id", "page", "printed_page", "useful_characters", "method", "status"],
    ),
]:
    with (OUT / name).open("w", newline="", encoding="utf-8-sig") as output:
        writer = csv.DictWriter(output, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)
print(len(documents), "documentos", len(pages), "páginas", vectors, flush=True)
