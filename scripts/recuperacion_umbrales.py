import csv
import json
import time
from pathlib import Path

from dotenv import dotenv_values
from evaluar_grupob import authenticate, matches_reference

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "reports/grupo-b"
env = dotenv_values(ROOT / ".env")
base = f"http://127.0.0.1:{env.get('RAG_HTTP_PORT', '8112')}/api/rag"
session = authenticate(base, env)
before = session.get(base + "/diagnostico", timeout=15).json()
cases = json.loads((OUT / "banco-aceptacion.json").read_text(encoding="utf-8"))
results = []
for threshold in [0.30, 0.50, 0.70, 0.90]:
    for case in cases:
        start = time.monotonic()
        response = session.post(
            base + "/recuperaciones", json={"pregunta": case["pregunta"], "umbral": threshold}, timeout=150
        )
        response.raise_for_status()
        data = response.json()
        selected = data["selected"]
        scores = [source["similitud"] for source in selected]
        valid = (
            len(selected) <= 5
            and all(score >= threshold for score in scores)
            and scores == sorted(scores, reverse=True)
        )
        row = {
            "caso": case["id"],
            "umbral": threshold,
            "resultados": len(selected),
            "estado": "APROBADA" if valid else "FALLIDA",
            "fuente_referencia": (
                any(matches_reference(source, case) for source in selected) if "pdf" in case else None
            ),
            "total_cliente_ms": (time.monotonic() - start) * 1000,
            "candidatos": data["candidates"],
            "seleccionados": selected,
            "metricas": data["metrics"],
            "generacion": "NO INVOCADA: prueba de recuperación real",
        }
        results.append(row)
        (OUT / "recuperacion-umbrales.json").write_text(
            json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8"
        )
    print(threshold, sum(x["resultados"] for x in results if x["umbral"] == threshold), flush=True)
after = session.get(base + "/diagnostico", timeout=15).json()
assert before["k"] == after["k"] == 5
assert before["umbral"] == after["umbral"] == 0.5
(OUT / "configuracion-antes-despues.json").write_text(
    json.dumps({"antes": before, "despues": after}, ensure_ascii=False, indent=2), encoding="utf-8"
)
with (OUT / "recuperacion-umbrales.csv").open("w", newline="", encoding="utf-8-sig") as stream:
    writer = csv.DictWriter(
        stream,
        fieldnames=["caso", "umbral", "resultados", "estado", "fuente_referencia", "total_cliente_ms"],
        extrasaction="ignore",
    )
    writer.writeheader()
    writer.writerows(results)
guarded = sum(bool(row["metricas"].get("fuera_de_alcance")) for row in results)
print(
    f"PAR-15=5 y PAR-16=0.5 conservados; {len(results)} peticiones: {len(results) - guarded} recuperaciones reales y {guarded} rechazos previos de alcance",
    flush=True,
)
