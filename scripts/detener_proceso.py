import argparse
import json
import re
from datetime import datetime
from pathlib import Path

import psutil


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("record")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    record = Path(args.record).resolve()
    if record.parent != root / ".runtime" or record.stem not in {"demo", "api", "worker", "web", "ciclo"}:
        raise ValueError("Registro no autorizado")
    saved = json.loads(record.read_text(encoding="utf-8-sig"))
    if Path(saved["Root"]).resolve() != root:
        raise ValueError("Directorio de proceso diferente")
    try:
        process = psutil.Process(saved["Pid"])
        iso = re.sub(r"(\.\d{6})\d+", r"\1", saved["Started"].replace("Z", "+00:00"))
        started = datetime.fromisoformat(iso).timestamp()
        if abs(process.create_time() - started) > 0.1:
            raise ValueError("El PID fue reutilizado")
        if str(root).casefold() not in " ".join(process.cmdline()).casefold():
            raise ValueError("El proceso no pertenece al proyecto")
        process.terminate()
        process.wait(15)
    except psutil.NoSuchProcess:
        pass
    record.unlink()


if __name__ == "__main__":
    main()
