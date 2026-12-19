import hashlib
import json
import subprocess
import time
import uuid
from pathlib import Path

import psutil
import requests
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "reports/grupo-b"
BASE = "http://127.0.0.1:8113/api/rag"
ENV = dotenv_values(ROOT / ".env")
RUN = "CICLO-" + uuid.uuid4().hex[:10]
RESULTS = []
PROGRESS = []


def save():
    (OUT / "ciclo-real.json").write_text(
        json.dumps({"pruebas": RESULTS, "progreso": PROGRESS}, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def passed(name, detail="API y PostgreSQL reales; BGE-M3 real"):
    RESULTS.append({"id": name, "estado": "APROBADA", "tipo": detail})
    save()
    print(name, "APROBADA", flush=True)


def start(mode):
    with (OUT / "arranques-auxiliares.log").open("a", encoding="utf-8") as output:
        result = subprocess.run(
            [
                "powershell.exe",
                "-NoProfile",
                "-File",
                str(ROOT / "scripts/iniciar-pruebas.ps1"),
                "-Modo",
                mode,
            ],
            cwd=ROOT,
            stdout=output,
            stderr=subprocess.STDOUT,
            timeout=100,
        )
    if result.returncode:
        raise RuntimeError("Arranque auxiliar: " + mode + " exit=" + str(result.returncode))


def login(client=False):
    session = requests.Session()
    token = session.get(BASE + "/sesiones", timeout=15).json()["csrf"]
    role = "CLIENT" if client else "ANALYST"
    response = session.post(
        BASE + "/sesiones",
        headers={"X-CSRF-TOKEN": token},
        json={"usuario": ENV["RAG_" + role + "_USER"], "clave": ENV["RAG_" + role + "_PASSWORD"]},
        timeout=15,
    )
    response.raise_for_status()
    session.headers["X-CSRF-TOKEN"] = session.get(BASE + "/sesiones", timeout=15).json()["csrf"]
    return session


def upload(session, path, title, visibility="PUBLICO", document=None, version="1"):
    endpoint = "/documentos" if document is None else f"/documentos/{document}/versiones"
    with path.open("rb") as stream:
        response = session.post(
            BASE + endpoint,
            data={
                "titulo": title,
                "version": version,
                "categoria": "Política BanQuito",
                "visibilidad": visibility,
            },
            files={"archivo": (path.name, stream, "application/pdf")},
            timeout=90,
        )
    response.raise_for_status()
    return response.json()


def wait(session, work, expected="COMPLETADO"):
    deadline = time.monotonic() + 240
    previous = None
    while time.monotonic() < deadline:
        response = session.get(BASE + "/trabajos/" + work["trabajo"], timeout=15)
        response.raise_for_status()
        job = response.json()
        mark = (job["state"], job["progress"], job["total"])
        if mark != previous:
            PROGRESS.append(
                {
                    "trabajo": work["trabajo"],
                    "estado": job["state"],
                    "progreso": job["progress"],
                    "total": job["total"],
                }
            )
            save()
            previous = mark
        if job["state"] == expected:
            return job
        if job["state"] == "ERROR" and expected != "ERROR":
            raise RuntimeError("Trabajo fallido: " + str(job.get("error")))
        time.sleep(0.5)
    raise TimeoutError("No terminó la ingesta auxiliar")


def request(session, method, path, **kwargs):
    response = session.request(method, BASE + path, timeout=180, **kwargs)
    response.raise_for_status()
    return response


def main():
    corpus = ROOT / "datos/corpus/BanQuito-AsistenteVirtual-GrupoB"
    pdf = next(corpus.glob("14.*"))
    update = next(corpus.glob("13.*"))
    before = hashlib.sha256(pdf.read_bytes()).hexdigest()
    admin = login()
    client = login(True)
    title = RUN + "-Interno"
    private = upload(admin, pdf, title, "INTERNO")
    wait(admin, private)
    passed("API-INGESTA-REAL-PRIVADA")
    duplicate = upload(admin, pdf, title, "INTERNO")
    assert duplicate["duplicado"] and duplicate["trabajo"] == private["trabajo"]
    passed("API-IDEMPOTENCIA")
    assert client.get(BASE + "/documentos", timeout=10).status_code == 403
    assert (
        client.patch(
            BASE + "/documentos/" + private["documento"], json={"enabled": False}, timeout=10
        ).status_code
        == 403
    )
    source = request(admin, "GET", "/documentos/" + private["documento"] + "/fragmentos").json()[0]["id"]
    assert client.get(BASE + "/fuentes/" + source, timeout=15).status_code == 404
    assert request(admin, "GET", "/fuentes/" + source).status_code == 200
    log = ROOT / ".runtime/ollama.log"
    calls = log.read_text(encoding="utf-8", errors="replace").count('"/api/chat"')
    answer = request(
        client,
        "POST",
        "/consultas",
        json={"pregunta": "Hasta cuanto presta BanQuito para consumo?", "solicitud": str(uuid.uuid4())},
    ).json()
    assert answer["estado"] == "SIN_EVIDENCIA" and not answer["fuentes"]
    assert log.read_text(encoding="utf-8", errors="replace").count('"/api/chat"') == calls
    passed("API-CLIENTE-NO-RECUPERA-INTERNO-SIN-GENERACION")
    assert requests.get(BASE + "/documentos", timeout=10).status_code == 401
    passed("API-SESION-INVALIDA")
    public = upload(admin, pdf, RUN + "-Publico")
    wait(admin, public)
    request(admin, "PATCH", "/documentos/" + public["documento"], json={"enabled": False})
    disabled = request(
        client,
        "POST",
        "/consultas",
        json={"pregunta": "Monto de consumo BanQuito?", "solicitud": str(uuid.uuid4())},
    ).json()
    assert disabled["estado"] == "SIN_EVIDENCIA"
    request(admin, "PATCH", "/documentos/" + public["documento"], json={"enabled": True})
    passed("API-DESACTIVACION-REACTIVACION")
    start("sin-ollama")
    admin = login()
    assert not request(admin, "GET", "/diagnostico").json()["ollama"]["disponible"]
    assert len(request(admin, "GET", "/documentos").json()) == 2
    failed = upload(admin, update, RUN + "-Publico", document=public["documento"], version="2")
    wait(admin, failed, "ERROR")
    old = request(admin, "GET", "/documentos/" + public["documento"]).json()
    assert old["active_version"] == public["version"]
    passed(
        "FALLO-OLLAMA-INGESTA-ATOMICA",
        "Simulación de caída por URL auxiliar sin servidor; PostgreSQL y trabajos reales",
    )
    start("normal")
    admin = login()
    request(admin, "POST", "/trabajos/" + failed["trabajo"] + "/reintentos")
    wait(admin, failed)
    detail = request(admin, "GET", "/documentos/" + public["documento"]).json()
    assert detail["active_version"] == failed["version"]
    assert any(v["id"] == public["version"] and v["state"] == "RETIRADA" for v in detail["versiones"])
    passed("API-ACTUALIZACION-REINTENTO-Y-RECUPERACION")
    start("sin-generador")
    admin = login()
    response = admin.post(
        BASE + "/consultas",
        json={"pregunta": "Como se aplican los pagos de cuotas de BanQuito?", "solicitud": str(uuid.uuid4())},
        timeout=180,
    )
    assert response.status_code == 503
    passed(
        "FALLO-MODELO-AUSENTE",
        "Modelo inexistente configurado solo en instancia auxiliar; adaptador Ollama real",
    )
    start("sin-base")
    record = json.loads((ROOT / ".runtime/ciclo.json").read_text(encoding="utf-8-sig"))
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline and psutil.pid_exists(record["Pid"]):
        time.sleep(1)
    assert not psutil.pid_exists(record["Pid"])
    assert requests.get("http://127.0.0.1:8112/api/rag/estado", timeout=10).status_code == 200
    passed(
        "FALLO-BASE-AUXILIAR", "Puerto sin PostgreSQL en instancia auxiliar; no se detuvo la base principal"
    )
    start("normal")
    admin = login()
    assert (
        request(admin, "GET", "/documentos/" + public["documento"]).json()["active_version"]
        == failed["version"]
    )
    passed("API-RECUPERACION-BASE")
    for document in [private["documento"], public["documento"]]:
        detail = request(admin, "GET", "/documentos/" + document).json()
        assert detail["title"].startswith(RUN)
        request(admin, "DELETE", "/documentos/" + document)
        assert admin.get(BASE + "/documentos/" + document, timeout=10).status_code == 404
    assert hashlib.sha256(pdf.read_bytes()).hexdigest() == before
    passed("API-BORRADO-SOLO-COPIAS-NUEVAS")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        RESULTS.append(
            {"id": "CICLO-ERROR", "estado": "FALLIDA", "error": type(error).__name__ + ": " + str(error)}
        )
        save()
        raise
