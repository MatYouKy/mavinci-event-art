"""Usługa HTTP wizualizatora — działa na serwerze obok CRM (tylko 127.0.0.1, wywołuje ją CRM).

    MAVINCI_CAD_TOKEN=… python -m mavinci_cad serwer --port 8765

* ``GET /v1/zdrowie`` — czy usługa działa i których bibliotek z ``requirements-server.txt`` brakuje (``brak``);
* ``POST /v1/rzut`` — rzut obiektu (DXF, DWG, wektorowy PDF; parametry ``jednostki`` i ``skala`` — N dla PDF 1:N): podsumowanie, części sal
  (``CZESCI_SAL``), ściany przesuwne, podgląd PNG, DXF w metrach (gdy plik był DWG albo PDF);
* ``POST /v1/uklad`` — układ sal albo podział rzutu (ZIP: ``uklad.json`` i rzuty DXF, ``room_layout.py``): rzut obiektu z częściami sal
  i ścianami przesuwnymi jak z ``/v1/rzut`` (DXF, podgląd, linie, raport);
* ``POST /v1/pakiet`` — paczka wizualizacji (ZIP: ``scena.json``, rzut, ``modele/*.glb``): MVR dla Capture, projekt
  MAPP 3D z tabelą głośników, GLB dla przeglądarki, rzut PNG (``package.py``);
* ``POST /v1/model`` — model 3D sprzętu: treść żądania to plik (GLB, OBJ, STL, ZIP …; z ``Content-Length``
  albo strumieniem ``Transfer-Encoding: chunked``), nazwa pliku w nagłówku ``X-Filename`` (URL-encoded), parametry
  w adresie: ``w``, ``d``, ``h`` (wymiary z karty, m), ``jednostka``, ``os``, ``obrot``. Odpowiedź: raport i pliki
  (GLB, USDZ, podgląd PNG) w base64.

Plik trafia od razu na dysk (bez trzymania w pamięci) i jest przetwarzany w osobnym procesie z limitem czasu
i pamięci — plik od producenta może być uszkodzony albo bardzo duży, a usługa ma działać dalej. Jedno zadanie
naraz (kolejne czeka). Dostęp tylko z nagłówkiem ``Authorization: Bearer <MAVINCI_CAD_TOKEN>``.
"""

from __future__ import annotations

import base64
import hmac
import importlib.util
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

from .models import MODEL_FORMATS, PHOTO_FORMATS

VERSION = 1
# Moduły bibliotek z requirements-server.txt (pillow → PIL). Brak którejś wychodzi w ``GET /v1/zdrowie`` (``deploy/install.sh``
# ostrzega przy wdrożeniu), a nie dopiero przy „Przelicz” (u405: brak scipy).
SERVER_MODULES = ("ezdxf", "numpy", "trimesh", "matplotlib", "pdfplumber", "PIL", "lxml", "networkx", "scipy")
MAX_UPLOAD = 250 * 1024 * 1024
CHUNK = 1024 * 1024
JOB_TIMEOUT_S = 300
JOB_MEMORY = 3 * 1024 * 1024 * 1024
PARALLEL_JOBS = 1
QUEUE_WAIT_S = 300
PACKAGE_ROOT = Path(__file__).resolve().parent.parent


# Biblioteki liczące (OpenBLAS, OpenMP) i malloc rezerwują pamięć osobno na każdy wątek procesora — przy limicie pamięci
# zadania (RLIMIT_AS liczy także samą rezerwację) na serwerze z wieloma rdzeniami potrafi to przerwać zadanie, choć
# naprawdę zajęte jest ok. 0,6 GB. Zadanie liczy w jednym wątku.
JOB_THREAD_ENV = {"OMP_NUM_THREADS": "1", "OPENBLAS_NUM_THREADS": "1", "MKL_NUM_THREADS": "1", "MALLOC_ARENA_MAX": "2"}
JOB_SIGNALS = {
    9: "zatrzymane przez system — najczęściej brak pamięci serwera",
    24: "przekroczony limit czasu procesora",
    11: "błąd biblioteki (naruszenie pamięci)",
    6: "przerwane przez bibliotekę",
}


def missing_modules() -> list[str]:
    """Biblioteki z requirements-server.txt, których nie da się zaimportować w środowisku usługi."""
    return [name for name in SERVER_MODULES if importlib.util.find_spec(name) is None]


def job_failure(code: int, stderr: list[str], what: str) -> str:
    """Opis zadania przerwanego bez komunikatu „Błąd: …”: sygnał systemu albo ostatni wiersz błędu Pythona — żeby
    w CRM było widać, co się stało, zamiast ogólnego „za mało pamięci albo uszkodzony plik”."""
    if code < 0:
        reason = JOB_SIGNALS.get(-code, f"sygnał {-code}")
    else:
        last = next((line.strip() for line in reversed(stderr) if line.strip()), "")
        reason = "brak pamięci w zadaniu" if "MemoryError" in last.split(":")[0] else (last[:240] or f"kod wyjścia {code}")
    return f"Nie udało się przetworzyć {what}: {reason}."


def _limits() -> None:  # pragma: no cover - wykonywane w procesie potomnym
    import resource

    resource.setrlimit(resource.RLIMIT_AS, (JOB_MEMORY, JOB_MEMORY))
    resource.setrlimit(resource.RLIMIT_CPU, (JOB_TIMEOUT_S, JOB_TIMEOUT_S + 5))


def _number(query: dict, key: str) -> float | None:
    value = (query.get(key) or [""])[0].strip().replace(",", ".")
    if not value:
        return None
    number = float(value)
    if not (0 < number < 1000) and key != "obrot":
        raise ValueError(f"Parametr {key}: poza zakresem.")
    return number


class UploadTooLarge(ValueError):
    pass


PLAN_FORMATS = {".dxf", ".dwg", ".pdf"}
# Zadania: adres → (polecenie CLI, dozwolone rozszerzenia, opis do komunikatów)
JOBS = {
    "/v1/model": ("model", MODEL_FORMATS | PHOTO_FORMATS | {".zip"}, "modelu"),
    "/v1/rzut": ("rzut", PLAN_FORMATS, "rzutu"),
    "/v1/pakiet": ("pakiet", {".zip"}, "wizualizacji"),
    "/v1/uklad": ("uklad", {".zip"}, "układu sal"),
}


def check_name(filename: str, allowed: set[str]) -> str:
    ext = Path(filename).suffix.lower()
    if ext not in allowed:
        raise ValueError(f"Nieobsługiwany format {ext or '(brak)'}. Obsługiwane: " + ", ".join(sorted(allowed)) + ".")
    return ext


def check_model_name(filename: str) -> str:
    return check_name(filename, MODEL_FORMATS | PHOTO_FORMATS | {".zip"})


def _job_args(command: str, query: dict) -> list[str]:
    if command == "model":
        dims = [_number(query, k) for k in ("w", "d", "h")]
        unit = (query.get("jednostka") or [""])[0].strip() or None
        up = (query.get("os") or [""])[0].strip().upper() or None
        if up is not None and up not in ("X", "Y", "Z"):
            raise ValueError("Parametr os: X, Y albo Z.")
        if unit is not None and unit not in ("m", "cm", "mm", "in", "ft"):
            raise ValueError("Parametr jednostka: m, cm, mm, in albo ft.")
        args = ["--obrot", str(_number(query, "obrot") or 0.0)]
        if all(v is not None for v in dims):
            args += ["--wymiary", ",".join(str(v) for v in dims)]
        if unit:
            args += ["--jednostka", unit]
        if up:
            args += ["--os", up]
        return args
    if command == "rzut":
        units = (query.get("jednostki") or [""])[0].strip() or None
        if units is not None and units not in ("mm", "cm", "dm", "m", "in", "ft"):
            raise ValueError("Parametr jednostki: mm, cm, dm, m, in albo ft.")
        args = ["--jednostki", units] if units else []
        raw = (query.get("skala") or [""])[0].strip().replace(" ", "")
        if raw:
            match = re.fullmatch(r"(?:1:)?(\d+(?:[.,]\d+)?)", raw)
            scale = float(match.group(1).replace(",", ".")) if match else 0.0
            if not 5 <= scale <= 5000:
                raise ValueError("Parametr skala: N dla rysunku 1:N, od 5 do 5000 (np. 100).")
            args += ["--skala", f"{scale:g}"]
        return args
    return []


def run_job(path: str, source: Path | bytes, filename: str, query: dict) -> dict:
    """Zadanie w procesie potomnym (``python -m mavinci_cad <polecenie>``); ``source`` — plik na dysku (albo bajty).
    Zwraca raport polecenia i pliki wyniku w base64."""
    command, allowed, what = JOBS[path]
    ext = check_name(filename, allowed)
    extra = _job_args(command, query)
    with tempfile.TemporaryDirectory(prefix="mavinci-cad-job-") as tmp:
        src = Path(tmp) / f"zrodlo{ext}"
        if isinstance(source, bytes):
            src.write_bytes(source)
        else:
            os.replace(source, src)
        out = Path(tmp) / "wynik"
        name = {"model": "model", "rzut": "rzut", "uklad": "rzut", "pakiet": "wizualizacja"}[command]
        cmd = [sys.executable, "-m", "mavinci_cad", command, str(src), "--wyjscie", str(out), "--nazwa", name, *extra]
        env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "MPLBACKEND": "Agg", "MPLCONFIGDIR": tmp,
               "HOME": tmp, "LANG": "C.UTF-8", **JOB_THREAD_ENV}
        if os.environ.get("MAVINCI_DWG2DXF"):
            env["MAVINCI_DWG2DXF"] = os.environ["MAVINCI_DWG2DXF"]
        try:
            proc = subprocess.run(cmd, cwd=PACKAGE_ROOT, env=env, capture_output=True, timeout=JOB_TIMEOUT_S,
                                  preexec_fn=_limits if os.name == "posix" else None, check=False)
        except subprocess.TimeoutExpired as exc:
            raise TimeoutError(f"Przetwarzanie {what} trwało za długo — uprość plik.") from exc
        if proc.returncode != 0:
            message = proc.stderr.decode("utf-8", "replace").strip().splitlines()
            text = next((line[len("Błąd: "):] for line in reversed(message) if line.startswith("Błąd: ")), None)
            if text is None:
                # Przerwane zadanie: koniec błędu do logu usługi (pm2 logs mavinci-cad) i przyczyna do CRM.
                sys.stderr.write(f"[zadanie {command}] kod {proc.returncode}\n" + "\n".join(message[-40:]) + "\n")
                text = job_failure(proc.returncode, message, what)
            raise ValueError(text)
        report = json.loads(proc.stdout.decode("utf-8"))
        report["zrodlo"] = Path(filename).name
        files = {key: base64.b64encode((out / file).read_bytes()).decode("ascii")
                 for key, file in report["pliki"].items()}
    return {"raport": report, "pliki": files}


def run_model_job(source: Path | bytes, filename: str, query: dict) -> dict:
    return run_job("/v1/model", source, filename, query)


class Handler(BaseHTTPRequestHandler):
    server_version = "MavinciCAD/1"
    token: str | None = None
    jobs = threading.BoundedSemaphore(PARALLEL_JOBS)

    def log_message(self, fmt, *args):  # bez treści żądań w logach — tylko metoda, ścieżka i kod
        sys.stderr.write("%s %s\n" % (self.log_date_time_string(), fmt % args))

    def _send(self, code: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _authorized(self) -> bool:
        if self.token is None:
            return True
        given = self.headers.get("Authorization", "")
        return hmac.compare_digest(given.encode(), f"Bearer {self.token}".encode())

    def do_GET(self):  # noqa: N802 - nazwa z BaseHTTPRequestHandler
        if urlparse(self.path).path == "/v1/zdrowie":
            return self._send(200, {"ok": True, "wersja": VERSION, "brak": missing_modules()})
        return self._send(404, {"blad": "Nie ma takiego adresu."})

    def _receive(self, target: Path) -> int:
        """Treść żądania prosto do pliku (``Content-Length`` albo ``chunked``), z limitem rozmiaru."""
        total = 0
        with open(target, "wb") as out:
            if "chunked" in self.headers.get("Transfer-Encoding", "").lower():
                while True:
                    size = int(self.rfile.readline().split(b";")[0].strip() or b"0", 16)
                    if size == 0:
                        while self.rfile.readline() not in (b"\r\n", b"\n", b""):
                            pass
                        break
                    total += size
                    if total > MAX_UPLOAD:
                        raise UploadTooLarge()
                    remaining = size
                    while remaining:
                        part = self.rfile.read(min(CHUNK, remaining))
                        if not part:
                            raise ValueError("Przerwane przesyłanie pliku.")
                        out.write(part)
                        remaining -= len(part)
                    self.rfile.readline()  # CRLF po kawałku
                return total
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                length = 0
            if length > MAX_UPLOAD:
                raise UploadTooLarge()
            while total < length:
                part = self.rfile.read(min(CHUNK, length - total))
                if not part:
                    raise ValueError("Przerwane przesyłanie pliku.")
                out.write(part)
                total += len(part)
        return total

    def do_POST(self):  # noqa: N802
        url = urlparse(self.path)
        if url.path not in JOBS:
            return self._send(404, {"blad": "Nie ma takiego adresu."})
        if not self._authorized():
            return self._send(401, {"blad": "Brak dostępu."})
        filename = unquote(self.headers.get("X-Filename", "")).strip()
        filename = re.sub(r"[\\/\x00-\x1f]", "_", filename)[-200:] or "plik"
        try:
            check_name(filename, JOBS[url.path][1])
        except ValueError as exc:
            self.close_connection = True
            return self._send(400, {"blad": str(exc)})
        with tempfile.TemporaryDirectory(prefix="mavinci-cad-upload-") as tmp:
            upload = Path(tmp) / "plik"
            try:
                size = self._receive(upload)
            except UploadTooLarge:
                self.close_connection = True
                return self._send(413, {"blad": f"Plik jest za duży (limit {MAX_UPLOAD // (1024 * 1024)} MB)."})
            except ValueError as exc:
                self.close_connection = True
                return self._send(400, {"blad": str(exc)})
            if size <= 0:
                return self._send(400, {"blad": "Brak pliku."})
            if not self.jobs.acquire(timeout=QUEUE_WAIT_S):
                return self._send(503, {"blad": "Wizualizator jest zajęty — spróbuj za chwilę."})
            try:
                result = run_job(url.path, upload, filename, parse_qs(url.query))
            except ValueError as exc:
                return self._send(400, {"blad": str(exc)})
            except TimeoutError as exc:
                return self._send(504, {"blad": str(exc)})
            finally:
                self.jobs.release()
        return self._send(200, result)


def make_server(host: str, port: int, token: str | None) -> ThreadingHTTPServer:
    handler = type("MavinciHandler", (Handler,), {"token": token})
    server = ThreadingHTTPServer((host, port), handler)
    server.daemon_threads = True
    return server


def serve(host: str, port: int, *, require_token: bool = True) -> None:
    token = os.environ.get("MAVINCI_CAD_TOKEN") or None
    if require_token and not token:
        raise ValueError("Brak MAVINCI_CAD_TOKEN — usługa wymaga tokenu (lokalnie: --bez-tokenu).")
    if host not in ("127.0.0.1", "localhost", "::1"):
        sys.stderr.write("Uwaga: usługa nasłuchuje poza localhost.\n")
    server = make_server(host, port, token)
    sys.stderr.write(f"Wizualizator: http://{host}:{port}/v1/zdrowie\n")
    try:
        server.serve_forever()
    finally:
        server.server_close()
