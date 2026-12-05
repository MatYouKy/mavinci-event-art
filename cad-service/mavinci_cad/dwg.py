"""DWG → DXF przez LibreDWG (program ``dwg2dxf``).

LibreDWG (GPLv3) jest uruchamiany jako osobny program, nie jako biblioteka
w procesie Pythona. Plik DWG pochodzi od klienta lub obiektu, więc konwersja
ma limit czasu, pamięci i rozmiaru wyniku.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path

# Kody wersji z nagłówka DWG → nazwa formatu AutoCAD.
DWG_VERSIONS = {
    b"AC1012": "R13",
    b"AC1014": "R14",
    b"AC1015": "AutoCAD 2000",
    b"AC1018": "AutoCAD 2004",
    b"AC1021": "AutoCAD 2007",
    b"AC1024": "AutoCAD 2010",
    b"AC1027": "AutoCAD 2013",
    b"AC1032": "AutoCAD 2018",
}

MAX_INPUT_BYTES = 200 * 1024 * 1024
MAX_OUTPUT_BYTES = 1024 * 1024 * 1024


class DwgError(RuntimeError):
    """Błąd konwersji DWG z komunikatem dla użytkownika."""


@dataclass
class DwgConversion:
    dxf_path: Path
    version_code: str
    version_name: str
    warnings: list[str] = field(default_factory=list)


def find_dwg2dxf() -> str:
    """Ścieżka do dwg2dxf: zmienna MAVINCI_DWG2DXF albo PATH."""
    explicit = os.environ.get("MAVINCI_DWG2DXF")
    if explicit:
        if os.path.isfile(explicit) and os.access(explicit, os.X_OK):
            return explicit
        raise DwgError("MAVINCI_DWG2DXF nie wskazuje uruchamialnego programu dwg2dxf.")
    found = shutil.which("dwg2dxf")
    if not found:
        raise DwgError(
            "Brak programu dwg2dxf (LibreDWG). Zainstaluj LibreDWG według README "
            "albo ustaw MAVINCI_DWG2DXF."
        )
    return found


def sniff_dwg(path: Path) -> tuple[str, str]:
    """Sprawdza nagłówek pliku. Zwraca (kod wersji, nazwa)."""
    with open(path, "rb") as fh:
        head = fh.read(6)
    if not head.startswith(b"AC"):
        raise DwgError("To nie jest plik DWG (brak nagłówka ACxxxx).")
    name = DWG_VERSIONS.get(head)
    if name is None:
        if head.startswith((b"AC1.", b"AC2.")) or (head.startswith(b"AC10") and head < b"AC1012"):
            raise DwgError(
                f"Wersja {head.decode('ascii', 'replace')} jest starsza niż R13 — "
                "zapisz plik w AutoCAD jako DWG 2000 lub nowszy albo jako DXF."
            )
        raise DwgError(f"Nieznana wersja DWG {head.decode('ascii', 'replace')}.")
    return head.decode("ascii"), name


def _limits(mem_mb: int, cpu_s: int):  # pragma: no cover - działa w procesie potomnym
    def apply() -> None:
        try:
            import resource

            resource.setrlimit(resource.RLIMIT_CPU, (cpu_s, cpu_s + 5))
            resource.setrlimit(resource.RLIMIT_FSIZE, (MAX_OUTPUT_BYTES, MAX_OUTPUT_BYTES))
            if sys.platform.startswith("linux"):
                limit = mem_mb * 1024 * 1024
                resource.setrlimit(resource.RLIMIT_AS, (limit, limit))
        except (ImportError, ValueError, OSError):
            pass

    return apply


def dwg_to_dxf(
    src: Path,
    dst: Path,
    *,
    timeout_s: int = 180,
    mem_mb: int = 3072,
    binary: str | None = None,
) -> DwgConversion:
    """Konwertuje DWG do DXF. Wynik w tej samej wersji co źródło."""
    src = Path(src)
    dst = Path(dst)
    size = src.stat().st_size
    if size == 0:
        raise DwgError("Plik DWG jest pusty.")
    if size > MAX_INPUT_BYTES:
        raise DwgError("Plik DWG jest większy niż 200 MB.")
    code, name = sniff_dwg(src)
    exe = binary or find_dwg2dxf()
    if dst.exists():
        dst.unlink()
    cmd = [exe, "-y", "-o", str(dst), str(src)]
    try:
        proc = subprocess.run(
            cmd,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            timeout=timeout_s,
            preexec_fn=_limits(mem_mb, timeout_s) if os.name == "posix" else None,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise DwgError(f"Konwersja DWG przekroczyła {timeout_s} s.") from exc
    log = (proc.stderr or b"").decode("utf-8", "replace").splitlines()
    log += (proc.stdout or b"").decode("utf-8", "replace").splitlines()
    warnings = _summarize_log(log)
    if proc.returncode != 0 or not dst.exists() or dst.stat().st_size == 0:
        detail = "; ".join(warnings[-3:]) or f"kod {proc.returncode}"
        raise DwgError(f"LibreDWG nie przekonwertował pliku ({detail}).")
    return DwgConversion(dxf_path=dst, version_code=code, version_name=name, warnings=warnings)


def _summarize_log(lines: list[str]) -> list[str]:
    """Zostawia ostrzeżenia i błędy, bez powtórzeń, maks. 50 linii."""
    out: list[str] = []
    seen: set[str] = set()
    for line in lines:
        text = line.strip()
        if not text or text.startswith(("Reading DWG", "Writing DXF")):
            continue
        if text in seen:
            continue
        seen.add(text)
        out.append(text[:300])
        if len(out) >= 50:
            break
    return out
