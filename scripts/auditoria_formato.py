import ast
import hashlib
import csv
import io
import json
import tokenize
from pathlib import Path
from collections import defaultdict

import tinycss2
import yaml
from lxml import etree, html

ROOT = Path(__file__).resolve().parents[1]
excluded = {
    ".git",
    ".runtime",
    "node_modules",
    "target",
    "dist-app",
    "dist-lib",
    "consumer",
    "reports",
    "data",
    "datos",
    "docs",
    "ejemplos",
    "__pycache__",
}
records = []
for path in ROOT.rglob("*"):
    if not path.is_file() or any(part in excluded for part in path.relative_to(ROOT).parts):
        continue
    relative = path.relative_to(ROOT).as_posix()
    extension = path.suffix.lower()
    if path.name in {"package-lock.json", "mvnw", "mvnw.cmd", "maven-wrapper.jar", ".env"}:
        continue
    code = (
        path.read_text(encoding="utf-8-sig")
        if extension
        in {
            ".py",
            ".css",
            ".xml",
            ".html",
            ".yml",
            ".yaml",
            ".json",
            ".sql",
            ".ps1",
            ".java",
            ".js",
            ".jsx",
            ".mjs",
            ".properties",
        }
        or path.name in {".gitignore", ".env.example", "requirements.txt"}
        else None
    )
    if code is None:
        continue
    comments = None
    if extension == ".py":
        ast.parse(code)
        comments = sum(
            token.type == tokenize.COMMENT for token in tokenize.generate_tokens(io.StringIO(code).readline)
        )
    elif extension == ".xml":
        comments = len(etree.fromstring(code.encode("utf-8")).xpath("//comment()"))
    elif extension == ".html":
        comments = len(html.fromstring(code).xpath("//comment()"))
    elif extension == ".json":
        json.loads(code)
        comments = 0
    elif extension in {".yml", ".yaml"}:
        tokens = list(yaml.scan(code))
        spans = [
            (token.start_mark.index, token.end_mark.index)
            for token in tokens
            if isinstance(token, yaml.ScalarToken)
        ]
        comments = sum(
            char == "#" and not any(start <= offset < end for start, end in spans)
            for offset, char in enumerate(code)
        )
    elif extension == ".css":

        def count(nodes):
            result = 0
            for node in nodes:
                result += node.type == "comment"
                result += count(getattr(node, "content", []) or [])
                result += count(getattr(node, "arguments", []) or [])
            return result

        comments = count(tinycss2.parse_stylesheet(code, skip_comments=False))
    elif extension == ".sql":
        comments = 0
        index = 0
        quoted = False
        while index < len(code):
            if code[index] == "'":
                if quoted and index + 1 < len(code) and code[index + 1] == "'":
                    index += 2
                    continue
                quoted = not quoted
            if not quoted and code.startswith("--", index):
                comments += 1
                ending = code.find("\n", index)
                index = len(code) if ending == -1 else ending
                continue
            if not quoted and code.startswith("/*", index):
                comments += 1
                ending = code.find("*/", index + 2)
                index = len(code) if ending == -1 else ending + 2
                continue
            index += 1
    elif path.name in {".gitignore", ".env.example", "requirements.txt"} or extension == ".properties":
        comments = sum(line.lstrip().startswith(("#", "!")) for line in code.splitlines())
    records.append(
        {
            "archivo": relative,
            "extension": extension or path.name,
            "comentarios_restantes": comments,
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            "exclusion_formato": (
                "Flyway existente: checksum inmutable"
                if "/migration/V1__" in relative or "/migration/V2__" in relative
                else "Wrapper de terceros" if "maven-wrapper.properties" in relative else ""
            ),
        }
    )
(ROOT / "reports/formato/auditoria-final-base.json").write_text(
    json.dumps(records, ensure_ascii=False, indent=2), encoding="utf-8"
)
previous = {
    item["archivo"].replace("\\", "/"): item["sha256"]
    for item in json.loads((ROOT / "reports/formato/inventario-previo.json").read_text(encoding="utf-8-sig"))
}
lexical = {}
removed = defaultdict(int)
for name in ["ultima-fase2.json", "powershell.json"]:
    for item in json.loads((ROOT / "reports/formato" / name).read_text(encoding="utf-8-sig")):
        lexical[item["archivo"].replace("\\", "/")] = item
for name in ["fase2.json", "powershell-inicial.json"]:
    for item in json.loads((ROOT / "reports/formato" / name).read_text(encoding="utf-8-sig")):
        removed[item["archivo"].replace("\\", "/")] += item.get("comentarios", 0)
extensions = defaultdict(
    lambda: {
        "revisados": 0,
        "previos_cambiados": 0,
        "nuevos": 0,
        "comentarios_retirados": 0,
        "comentarios_restantes": 0,
        "exclusiones_formato": 0,
    }
)
for record in records:
    relative = record["archivo"]
    if record["comentarios_restantes"] is None:
        evidence = lexical.get(relative)
        if not evidence or not evidence.get("idempotente") or evidence.get("comentarios") != 0:
            raise ValueError("Falta escaneo léxico final limpio: " + relative)
        record["comentarios_restantes"] = 0
    record["nuevo"] = relative not in previous
    record["cambio_desde_inventario"] = relative in previous and previous[relative] != record["sha256"]
    record["comentarios_retirados"] = removed[relative]
    summary = extensions[record["extension"]]
    summary["revisados"] += 1
    summary["previos_cambiados"] += record["cambio_desde_inventario"]
    summary["nuevos"] += record["nuevo"]
    summary["comentarios_retirados"] += record["comentarios_retirados"]
    summary["comentarios_restantes"] += record["comentarios_restantes"]
    summary["exclusiones_formato"] += bool(record["exclusion_formato"])
    if record["comentarios_restantes"] and not relative.endswith("V2__reanudacion.sql"):
        raise ValueError("Quedan comentarios de autor sin excepción: " + relative)
for name, rows in [
    ("auditoria-final.csv", records),
    ("resumen-extensiones.csv", [{"extension": key, **value} for key, value in sorted(extensions.items())]),
]:
    with (ROOT / "reports/formato" / name).open("w", encoding="utf-8-sig", newline="") as output:
        writer = csv.DictWriter(output, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
(ROOT / "reports/formato/auditoria-final.json").write_text(
    json.dumps(
        {
            "archivos": records,
            "extensiones": extensions,
            "nota": "Los cambios desde el inventario incluyen correcciones funcionales posteriores; no son un diff exclusivo de estilo. V1/V2 Flyway y Maven Wrapper se preservan.",
        },
        ensure_ascii=False,
        indent=2,
    ),
    encoding="utf-8",
)
print(
    "Inventario de código y configuraciones:",
    len(records),
    "archivos; analizadores Java, JS y PowerShell se agregan desde sus reportes.",
)
