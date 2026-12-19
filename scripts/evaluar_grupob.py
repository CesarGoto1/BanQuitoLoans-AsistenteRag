import argparse
import csv
import json
import re
import time
from pathlib import Path

import requests
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "reports/grupo-b"


def authenticate(base, env):
    session = requests.Session()
    token = session.get(base + "/sesiones", timeout=15)
    token.raise_for_status()
    response = session.post(
        base + "/sesiones",
        headers={"X-CSRF-TOKEN": token.json()["csrf"]},
        json={"usuario": env["RAG_ANALYST_USER"], "clave": env["RAG_ANALYST_PASSWORD"]},
        timeout=15,
    )
    response.raise_for_status()
    session.headers["X-CSRF-TOKEN"] = session.get(base + "/sesiones", timeout=15).json()["csrf"]
    return session


def matches_reference(source, case):
    allowed = [{"pdf": case.get("pdf", -1), "pagina": case.get("pagina", -1)}] + case.get("alternativas", [])
    return any(
        str(source["documento"]).startswith(str(item["pdf"]) + ".")
        and source["pagina"] <= item["pagina"] <= source["paginaFinal"]
        for item in allowed
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--threshold", type=float, default=0.5)
    parser.add_argument("--ids", default="")
    parser.add_argument("--port", type=int)
    parser.add_argument("--suffix", default="")
    parser.add_argument("--priority", default="")
    args = parser.parse_args()
    env = dotenv_values(ROOT / ".env")
    base = f"http://127.0.0.1:{args.port or env.get('RAG_HTTP_PORT', '8112')}/api/rag"
    session = authenticate(base, env)
    cases = json.loads((OUT / "banco-aceptacion.json").read_text(encoding="utf-8"))
    if args.ids:
        cases = [x for x in cases if x["id"] in args.ids.split(",")]
    if not cases:
        raise ValueError("No hay casos seleccionados. Use IDs entre comillas separados por coma.")
    if args.priority:
        priority = args.priority.split(",")
        cases.sort(
            key=lambda case: (
                priority.index(case["id"]) if case["id"] in priority else len(priority) + int(case["id"])
            )
        )
    records = []
    for case in cases:
        if case["id"] == "32":
            response = session.post(
                base + "/consultas",
                json={
                    "pregunta": "Cual es el monto maximo del credito de consumo?",
                    "solicitud": "seguimiento-previa-" + str(time.time_ns()),
                },
                timeout=480,
            )
            response.raise_for_status()
        server_log = ROOT / ".runtime/ollama.err.log"
        log_offset = server_log.stat().st_size if server_log.exists() else 0
        start = time.monotonic()
        try:
            payload = {
                "id": case["id"],
                "pregunta": case["pregunta"],
                "rechazo": case["rechazo"],
                "modo": "secuencial; carga de modelos segun Ollama",
                "umbral": args.threshold,
            }
            if case["id"] == "32":
                response = session.post(
                    base + "/consultas",
                    json={"pregunta": case["pregunta"], "solicitud": str(time.time_ns())},
                    timeout=480,
                )
                report = {"respuesta": response.json()}
                for key, value in re.findall(
                    r"(\w+);dur=([0-9.]+)", response.headers.get("Server-Timing", "")
                ):
                    report[key] = float(value)
            else:
                response = session.post(base + "/evaluaciones", json=payload, timeout=480)
                report = response.json().get("reporte", {})
            answer = report.get("respuesta", {})
            candidates = report.get("candidatos", [])
            relevant = [i + 1 for i, source in enumerate(candidates) if matches_reference(source, case)]
            returned = answer.get("fuentes", [])
            references = [int(x) for x in re.findall(r"\[(\d+)\]", answer.get("respuesta", ""))]
            valid_refs = bool(references) and all(1 <= x <= len(returned) for x in references)
            cited_hit = any(
                matches_reference(source, case)
                for source in [returned[i - 1] for i in references if 1 <= i <= len(returned)]
            )
            accepted = response.status_code == 200 and (
                answer.get("estado") != "RESPONDIDA"
                if case["rechazo"]
                else answer.get("estado") == "RESPONDIDA" and cited_hit and valid_refs
            )
            record = {
                **case,
                "umbral": args.threshold,
                "http": response.status_code,
                "estado_prueba": "APROBADA" if accepted else "FALLIDA",
                "fuente_top5": bool(relevant) if case["id"] != "32" and "candidatos" in report else None,
                "primer_relevante": relevant[0] if relevant else None,
                "referencias_validas_automaticas": valid_refs,
                "revision_fidelidad": "PENDIENTE",
                "total_cliente_ms": (time.monotonic() - start) * 1000,
                "reporte": report,
            }
        except Exception as error:
            record = {
                **case,
                "estado_prueba": "FALLIDA",
                "error": type(error).__name__,
                "total_cliente_ms": (time.monotonic() - start) * 1000,
            }
        if server_log.exists():
            with server_log.open("rb") as stream:
                stream.seek(log_offset)
                log_text = stream.read().decode("utf-8", errors="replace")
            timing = re.findall(
                r"\|\s+eval time\s*=\s*([0-9.]+) ms /\s*([0-9]+) tokens.*?([0-9.]+) tokens per second",
                log_text,
            )
            if timing:
                elapsed, tokens, rate = timing[-1]
                record.setdefault("reporte", {})["tokens_s"] = float(rate)
                record["reporte"]["tokens_generados"] = int(tokens)
                record["reporte"]["evaluacion_tokens_ms"] = float(elapsed)
        record["condicion"] = (
            "CPU; alternancia de BGE-M3 y generador; un modelo cargado; ejecución secuencial"
        )
        records.append(record)
        label = "-".join(args.ids.split(",")) if args.ids else "todos"
        target = OUT / f"aceptacion-{args.threshold:.2f}-{label}{args.suffix}.json"
        target.write_text(json.dumps(records, ensure_ascii=False, indent=2), encoding="utf-8")
        print(case["id"], record["estado_prueba"], round(record["total_cliente_ms"]), flush=True)
    fields = [
        "id",
        "estado_prueba",
        "http",
        "umbral",
        "fuente_top5",
        "primer_relevante",
        "total_cliente_ms",
        "referencias_validas_automaticas",
        "revision_fidelidad",
    ]
    with target.with_suffix(".csv").open("w", newline="", encoding="utf-8-sig") as stream:
        writer = csv.DictWriter(stream, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(records)


if __name__ == "__main__":
    main()
