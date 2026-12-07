"""Wiersz poleceń: python -m mavinci_cad <polecenie> …"""

from __future__ import annotations

import argparse
import json
import sys
import tempfile
from pathlib import Path

from .dwg import DwgError, dwg_to_dxf
from .venue import VenueTransform, read_venue


def _venue_from(path: Path, units: str | None, transform: VenueTransform | None, workdir: Path):
    if path.suffix.lower() == ".pdf":
        from .pdf_plan import pdf_to_dxf

        info = pdf_to_dxf(path, workdir / (path.stem + ".dxf"))
        venue = read_venue(workdir / (path.stem + ".dxf"), transform=transform)
        venue.source = path.name
        venue.warnings[:0] = [f"PDF: skala {info['skala']['skala_na_papierze']} z opisów wymiarów; warstwy = style kresek."]
        return venue, info
    if path.suffix.lower() == ".dwg":
        conv = dwg_to_dxf(path, workdir / (path.stem + ".dxf"))
        venue = read_venue(conv.dxf_path, units=units, transform=transform)
        venue.source = path.name
        venue.warnings[:0] = [f"DWG {conv.version_name} odczytany przez LibreDWG."]
        return venue, conv
    return read_venue(path, units=units, transform=transform), None


def _transform(args) -> VenueTransform | None:
    if args.punkt_zero is None:
        return None
    x, y = (float(v) for v in args.punkt_zero.split(","))
    return VenueTransform(origin=(x, y), audience_deg=float(args.kierunek_widowni))


def _parts(text: str | None) -> list[str] | None:
    parts = [p.strip() for p in (text or "").split(",") if p.strip()]
    return parts or None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="mavinci_cad", description="Konwerter planów sal i eksport sceny.")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("dwg2dxf", help="Zamień DWG na DXF (LibreDWG).")
    p.add_argument("plik")
    p.add_argument("-o", "--wynik")

    p = sub.add_parser("pdf2dxf", help="Zamień wektorowy PDF z rzutem na DXF w metrach (skala z opisów wymiarów).")
    p.add_argument("plik")
    p.add_argument("-o", "--wynik")
    p.add_argument("--strona", type=int, default=1)
    p.add_argument("--obszar", help="Przycięcie x0,y0,x1,y1 w pt od lewego górnego rogu strony (np. bez tabelki).")
    p.add_argument("--pomin", help="Warstwy (style kresek) do pominięcia, po przecinku — np. kreskowanie.")
    p.add_argument("--jednostka-wymiarow", default="cm", choices=["cm", "mm", "m"])
    p.add_argument("--m-na-pt", type=float, help="Skala ręcznie: metrów na punkt PDF (bez odczytu z wymiarów).")
    p.add_argument("--podglad", help="PNG z podglądem każdej warstwy osobno.")

    p = sub.add_parser("sala", help="Odczytaj plan sali (DWG, DXF albo wektorowy PDF) i pokaż podsumowanie.")
    p.add_argument("plik")
    p.add_argument("--jednostki", help="Wymuś jednostki rysunku: mm, cm, dm, m, in, ft.")
    p.add_argument("--punkt-zero", help="Środek przedniej krawędzi sceny na rysunku, w metrach: x,y.")
    p.add_argument("--kierunek-widowni", default="0", help="Kierunek od sceny do widowni na rysunku [°].")

    p = sub.add_parser("obiekt", help="Sale łączone: które ściany przesuwne są otwarte dla wybranych części sal.")
    p.add_argument("opis", help="Rzut DXF z częściami sal (warstwy CZESCI_SAL i PODZIAL*) albo JSON mavinci-obiekt.")
    p.add_argument("--czesci", help="Części sal po przecinku, np. \"Nautica 3,Concordia\" (bez — wszystkie).")
    p.add_argument("--punkt-zero", default="0,0", help="Środek przedniej krawędzi sceny na rysunku, w metrach: x,y.")
    p.add_argument("--kierunek-widowni", default="0", help="Kierunek od sceny do widowni na rysunku [°].")

    p = sub.add_parser("buduj", help="Zbuduj eksporty ze sceny JSON (i opcjonalnie planu sali).")
    p.add_argument("scena")
    p.add_argument("--sala", help="Plik DWG, DXF albo wektorowy PDF z planem sali.")
    p.add_argument("--obiekt", help="Sale łączone: rzut DXF z częściami sal albo JSON mavinci-obiekt (plan z opisu, jeśli bez --sala).")
    p.add_argument("--czesci", help="Z --obiekt: części sal po przecinku (bez — wszystkie połączone).")
    p.add_argument("--jednostki")
    p.add_argument("--wyjscie", default="wynik")
    p.add_argument("--nazwa", default="scena")
    p.add_argument("--bez-glb-w-mvr", action="store_true", help="Nie twórz drugiego MVR z geometrią GLB.")

    p = sub.add_parser("demo", help="Scena testowa w syntetycznej sali (z próbą DXF → DWG → DXF).")
    p.add_argument("--wyjscie", default="wynik-testu")
    p.add_argument("--bez-dwg", action="store_true")

    p = sub.add_parser("model", help="Model 3D sprzętu: GLB, USDZ i podgląd PNG dopasowane do wymiarów z karty.")
    p.add_argument("plik", help="GLB, glTF, OBJ, STL, PLY, 3MF, OFF, 3DXML albo ZIP (np. OBJ + MTL + tekstury).")
    p.add_argument("--wymiary", help="Wymiary z karty w metrach: szerokość,głębokość,wysokość.")
    p.add_argument("--jednostka", choices=["m", "cm", "mm", "in", "ft"], help="Jednostka modelu (bez — z wymiarów).")
    p.add_argument("--os", choices=["X", "Y", "Z"], help="Oś modelu skierowana w górę (bez — z wymiarów).")
    p.add_argument("--obrot", type=float, default=0.0, help="Obrót wokół pionu [°], np. 180, gdy przód jest z tyłu.")
    p.add_argument("--wyjscie", default="model")
    p.add_argument("--nazwa", default="model")

    p = sub.add_parser("rzut", help="Rzut obiektu dla lokalizacji: podsumowanie, części sal i podgląd PNG (DWG, DXF, PDF).")
    p.add_argument("plik")
    p.add_argument("--jednostki", help="Wymuś jednostki rysunku: mm, cm, dm, m, in, ft.")
    p.add_argument("--skala", type=float, help="PDF bez opisanych wymiarów: skala rysunku N (dla 1:N).")
    p.add_argument("--wyjscie", default="rzut")
    p.add_argument("--nazwa", default="rzut")

    p = sub.add_parser("uklad", help="Układ sal albo podział rzutu (ZIP: uklad.json, rzuty DXF) → rzut obiektu z częściami sal.")
    p.add_argument("plik")
    p.add_argument("--wyjscie", default="rzut")
    p.add_argument("--nazwa", default="rzut")

    p = sub.add_parser("pakiet", help="Paczka wizualizacji (ZIP: scena.json, rzut, modele) → Capture, MAPP 3D, GLB, rzut PNG.")
    p.add_argument("plik")
    p.add_argument("--wyjscie", default="wizualizacja")
    p.add_argument("--nazwa", default="wizualizacja")

    p = sub.add_parser("serwer", help="Usługa HTTP dla CRM (token w MAVINCI_CAD_TOKEN).")
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=8765)
    p.add_argument("--bez-tokenu", action="store_true", help="Tylko do prób na własnym komputerze.")

    p = sub.add_parser("sprawdz", help="Sprawdź plik .mvr, .dxf lub .mapp (MAPP 3D) albo .glb.")
    p.add_argument("pliki", nargs="+")

    args = parser.parse_args(argv)
    try:
        if args.cmd == "dwg2dxf":
            src = Path(args.plik)
            dst = Path(args.wynik) if args.wynik else src.with_suffix(".dxf")
            conv = dwg_to_dxf(src, dst)
            print(json.dumps({"dxf": str(conv.dxf_path), "wersja": conv.version_name,
                              "ostrzezenia": conv.warnings[:10]}, ensure_ascii=False, indent=2))
        elif args.cmd == "pdf2dxf":
            from .pdf_plan import pdf_to_dxf, style_sheet

            src = Path(args.plik)
            dst = Path(args.wynik) if args.wynik else src.with_suffix(".dxf")
            crop = tuple(float(v) for v in args.obszar.split(",")) if args.obszar else None
            if crop is not None and len(crop) != 4:
                raise ValueError("--obszar: podaj cztery liczby x0,y0,x1,y1.")
            info = pdf_to_dxf(src, dst, page=args.strona, m_per_pt=args.m_na_pt, unit=args.jednostka_wymiarow,
                              crop=crop, skip_layers=[v.strip() for v in (args.pomin or "").split(",") if v.strip()])
            if args.podglad:
                style_sheet(info, dst, args.podglad)
            print(json.dumps(info, ensure_ascii=False, indent=2))
        elif args.cmd == "sala":
            with tempfile.TemporaryDirectory(prefix="mavinci-cad-") as tmp:
                venue, _ = _venue_from(Path(args.plik), args.jednostki, _transform(args), Path(tmp))
            print(json.dumps(venue.summary(), ensure_ascii=False, indent=2))
        elif args.cmd == "obiekt":
            from .rooms import load_object, venue_for

            data = load_object(args.opis)
            print(json.dumps(venue_for(data, _parts(args.czesci), _transform(args)), ensure_ascii=False, indent=2))
        elif args.cmd == "buduj":
            from .build import build_outputs
            from .scene import Scene

            scene = Scene.load(args.scena)
            out = Path(args.wyjscie)
            out.mkdir(parents=True, exist_ok=True)
            venue = None
            plan = Path(args.sala) if args.sala else None
            if args.czesci and not args.obiekt:
                raise ValueError("--czesci działa tylko z --obiekt.")
            if args.obiekt:
                from .rooms import load_object, venue_for

                data = load_object(args.obiekt, units=args.jednostki)
                if not (scene.venue or {}).get("transform"):
                    raise ValueError("Scena nie ma ustawionego punktu zero sali (venue.transform).")
                transform = VenueTransform.from_json(scene.venue["transform"])
                plan = plan or Path(args.obiekt).parent / data["plan"]
                scene.venue = {**(scene.venue or {}),
                               **venue_for(data, _parts(args.czesci), transform, plan_file=plan.name)}
            if plan is not None:
                transform = VenueTransform.from_json((scene.venue or {}).get("transform"))
                venue, _ = _venue_from(plan, args.jednostki, transform, out)
            report = build_outputs(scene, venue, out, args.nazwa, glb_variant=not args.bez_glb_w_mvr)
            print(json.dumps({k: v for k, v in report.items() if k not in ("sala",)}, ensure_ascii=False,
                             indent=2, default=str))
        elif args.cmd == "demo":
            from .demo import run_demo

            report = run_demo(args.wyjscie, via_dwg=not args.bez_dwg)
            print(json.dumps({"kroki": report["kroki"], "kontrola": report["kontrola"]}, ensure_ascii=False,
                             indent=2, default=str))
        elif args.cmd == "model":
            from .models import convert_model

            dims = None
            if args.wymiary:
                dims = tuple(float(v.replace(" ", "")) for v in args.wymiary.split(","))
                if len(dims) != 3:
                    raise ValueError("--wymiary: podaj szerokość,głębokość,wysokość.")
            report = convert_model(Path(args.plik), Path(args.wyjscie), args.nazwa, dims_m=dims,
                                   unit=args.jednostka, up=args.os, rotation_deg=args.obrot)
            print(json.dumps(report, ensure_ascii=False, indent=2))
        elif args.cmd == "rzut":
            from .plans import process_plan

            report = process_plan(Path(args.plik), Path(args.wyjscie), args.nazwa, units=args.jednostki,
                                  scale=args.skala)
            print(json.dumps(report, ensure_ascii=False, indent=2, default=str))
        elif args.cmd == "uklad":
            from .room_layout import compose_layout

            report = compose_layout(Path(args.plik), Path(args.wyjscie), args.nazwa)
            print(json.dumps(report, ensure_ascii=False, indent=2, default=str))
        elif args.cmd == "pakiet":
            from .package import build_package

            report = build_package(Path(args.plik), Path(args.wyjscie), args.nazwa)
            print(json.dumps(report, ensure_ascii=False, indent=2, default=str))
        elif args.cmd == "serwer":
            from .server import serve

            serve(args.host, args.port, require_token=not args.bez_tokenu)
        elif args.cmd == "sprawdz":
            from .validate import validate_file

            out = {name: validate_file(name) for name in args.pliki}
            print(json.dumps(out, ensure_ascii=False, indent=2, default=str))
    except (DwgError, ValueError, KeyError, FileNotFoundError) as exc:
        print(f"Błąd: {exc}", file=sys.stderr)
        return 2
    return 0
