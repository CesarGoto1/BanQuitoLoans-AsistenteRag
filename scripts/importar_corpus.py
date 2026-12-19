import argparse
import hashlib
import json
import os
import time
import zipfile
from pathlib import Path
from urllib.parse import urlparse

import requests
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]
ORDER = [14, 10, 11, 12, 13, 9, 2, 4, 5, 6, 7, 8, 3, 1]


def save(path, value):
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")
    temporary.replace(path)


def corpus_directory(configured):
    directory = Path(configured or "datos/corpus/BanQuito-AsistenteVirtual-GrupoB")
    if not directory.is_absolute():
        directory = ROOT / directory
    directory = directory.resolve()
    if not list(directory.glob("*.pdf")):
        archives = list((ROOT / "datos/corpus").glob("BanQuito-AsistenteVirtual-GrupoB*.zip"))
        if len(archives) == 1:
            directory.mkdir(parents=True, exist_ok=True)
            with zipfile.ZipFile(archives[0]) as archive:
                manifest = json.loads((ROOT / "scripts/corpus-grupo-b.json").read_text(encoding="utf-8"))
                expected = {x["numero"]: x for x in manifest}
                for member in archive.infolist():
                    relative = Path(member.filename)
                    if relative.is_absolute() or ".." in relative.parts or relative.suffix.lower() != ".pdf":
                        continue
                    try:
                        number = int(relative.name.split(".")[0])
                    except ValueError:
                        continue
                    if number not in expected:
                        continue
                    data = archive.read(member)
                    if hashlib.sha256(data).hexdigest() != expected[number]["sha256"]:
                        raise ValueError("SHA-256 inesperado en ZIP")
                    target = directory / expected[number]["nombre"]
                    if target.exists() and target.read_bytes() != data:
                        raise ValueError("Se conserva el archivo diferente: " + str(target))
                    if not target.exists():
                        target.write_bytes(data)
    return directory


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=["Simular", "Ejecutar", "Reanudar"], default="Simular")
    parser.add_argument("--batch", choices=["Corto", "Productos", "Completo"], default="Completo")
    parser.add_argument("--corpus", default=os.environ.get("RAG_CORPUS_DIR"))
    args = parser.parse_args()
    directory = corpus_directory(args.corpus)
    env = {**dotenv_values(ROOT / ".env"), **os.environ}
    base = f"http://127.0.0.1:{env.get('RAG_HTTP_PORT', '8112')}/api/rag"
    if urlparse(base).hostname != "127.0.0.1":
        raise ValueError("La API debe ser local")
    session = requests.Session()
    csrf = session.get(base + "/sesiones", timeout=15)
    csrf.raise_for_status()
    login = session.post(
        base + "/sesiones",
        headers={"X-CSRF-TOKEN": csrf.json()["csrf"]},
        json={"usuario": env["RAG_ANALYST_USER"], "clave": env["RAG_ANALYST_PASSWORD"]},
        timeout=15,
    )
    login.raise_for_status()
    state = session.get(base + "/sesiones", timeout=15)
    state.raise_for_status()
    headers = {"X-CSRF-TOKEN": state.json()["csrf"]}
    manifest = json.loads((ROOT / "scripts/corpus-grupo-b.json").read_text(encoding="utf-8"))
    indexed = {x["numero"]: x for x in manifest}
    numbers = ORDER[:1] if args.batch == "Corto" else ORDER[:6] if args.batch == "Productos" else ORDER
    output = ROOT / "reports/grupo-b"
    output.mkdir(parents=True, exist_ok=True)
    checkpoint = output / "ingesta.json"
    records = json.loads(checkpoint.read_text(encoding="utf-8")) if checkpoint.exists() else {}
    dry = []
    problems = []
    for number in numbers:
        expected = indexed[number]
        path = directory / expected["nombre"]
        if not path.is_file():
            print("FALTA " + expected["nombre"], flush=True)
            problems.append(expected["nombre"])
            continue
        actual = hashlib.sha256(path.read_bytes()).hexdigest()
        if actual != expected["sha256"]:
            print(
                "DIFIERE " + expected["nombre"] + " SHA256=" + actual + " esperado=" + expected["sha256"],
                flush=True,
            )
            problems.append(expected["nombre"])
            continue
        metadata = {
            "titulo": path.stem,
            "categoria": (
                "Política BanQuito"
                if number >= 10
                else (
                    "Tarifario de referencia · Banco Pichincha"
                    if number == 9
                    else "Normativa y circulares de referencia"
                )
            ),
            "version": "copia-grupo-b",
            "visibilidad": "PUBLICO",
        }
        with path.open("rb") as stream:
            preview = session.post(
                base + "/documentos/simulacion",
                headers=headers,
                data=metadata,
                files={"archivo": (path.name, stream, "application/pdf")},
                timeout=1800,
            )
        preview.raise_for_status()
        parsed = preview.json()
        if parsed["pages"] != expected["paginas"]:
            raise ValueError("Páginas diferentes: " + path.name)
        summary = {
            **expected,
            "tokens_estimados": parsed["tokens"],
            "fragmentos": len(parsed["fragments"]),
            "cobertura": parsed.get("coverage", []),
            "vector_bytes_estimados": len(parsed["fragments"]) * 4096,
        }
        dry.append(summary)
        save(output / "simulacion-api.json", dry)
        print(f"{number}: {parsed['pages']} páginas, {len(parsed['fragments'])} fragmentos", flush=True)
        if args.mode == "Simular":
            continue
        with path.open("rb") as stream:
            response = session.post(
                base + "/documentos",
                headers=headers,
                data=metadata,
                files={"archivo": (path.name, stream, "application/pdf")},
                timeout=1800,
            )
        response.raise_for_status()
        result = response.json()
        records[str(number)] = {**expected, **result}
        save(checkpoint, records)
        job_path = base + "/trabajos/" + result["trabajo"]
        last = None
        retries = 0
        deadline = time.monotonic() + 86400
        while time.monotonic() < deadline:
            response = session.get(job_path, timeout=30)
            response.raise_for_status()
            job = response.json()
            progress = (job["state"], job["progress"], job["total"])
            records[str(number)]["estado"] = job
            save(checkpoint, records)
            if progress != last:
                print(f"{number}: {progress}", flush=True)
                last = progress
            if job["state"] == "COMPLETADO":
                break
            if job["state"] == "ERROR":
                if retries == 2:
                    raise RuntimeError(job["error"])
                time.sleep(5)
                retry = session.post(job_path + "/reintentos", headers=headers, timeout=30)
                retry.raise_for_status()
                retries += 1
            time.sleep(3)
        else:
            raise TimeoutError("Reanude el lote: progreso persistido")
    print(
        "Lote terminado" if not problems else "Lote parcial: faltan archivos o difieren del manifiesto",
        flush=True,
    )
    if problems:
        raise SystemExit(2)


if __name__ == "__main__":
    main()
