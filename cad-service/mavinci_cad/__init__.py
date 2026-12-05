"""Mavinci CAD — konwerter planów sal i eksport sceny wizualizatora.

Moduły:
    dwg        – DWG → DXF przez LibreDWG (dwg2dxf, osobny proces z limitami)
    venue      – odczyt planu sali z DXF (ezdxf), jednostki, warstwy, transformacja
    scene      – model sceny (JSON wspólny dla Maca, iPada, weba i tej usługi)
    layout     – automatyczne rozstawienie stołów okrągłych i prostokątnych z krzesłami
    geometry   – uproszczone bryły 3D elementów (trimesh)
    export_mvr – MVR 1.4 dla Capture (geometria 3DS jak w eksporcie Capture lub GLB)
    export_mapp– DXF 2013 (tylko LINE, metry) + tabela głośników dla MAPP 3D
    export_glb – GLB dla przeglądarki klienta (three.js)
    preview    – rzut z góry PNG

Układ współrzędnych sceny jest taki jak w MAPP 3D: X od sceny w stronę widowni,
Y w lewo patrząc ze sceny (w prawo patrząc z widowni), Z w górę, metry,
0,0,0 = środek przedniej krawędzi sceny na poziomie podłogi sali.
"""

__version__ = "0.1.0"
