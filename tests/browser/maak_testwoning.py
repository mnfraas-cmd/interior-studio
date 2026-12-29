"""Maakt testwoning.json: woonkamer en keuken met ramen op het zuiden, een deur ertussen,
lampen en een opgeslagen camera. Gebruikt door de browsertests van fase 6."""
import json, os
F = {"materialId": None, "offsetU": 0, "offsetV": 0, "rotation": 0, "stripStart": 0, "continuous": False, "muralX": 0, "muralY": 0, "muralScale": 1}
def wall(i, a, b, t=0.2):
    return {"id": i, "name": i, "floorId": "f1", "type": "wall", "a": {"x": a[0], "z": a[1]}, "b": {"x": b[0], "z": b[1]}, "thickness": t, "height": 2.6, "faces": {"left": dict(F), "right": dict(F)}}
def opening(i, w, kind, offset, width, height, sill, name):
    return {"id": i, "name": name, "floorId": "f1", "type": "opening", "wallId": w, "kind": kind, "offset": offset, "width": width, "height": height, "sill": sill, "hingeAtEnd": False, "opensToRight": False}
def area(i, name, x0, z0, x1, z1):
    return {"id": i, "name": name, "floorId": "f1", "type": "area", "points": [{"x": x0, "z": z0}, {"x": x1, "z": z0}, {"x": x1, "z": z1}, {"x": x0, "z": z1}], "finish": dict(F)}
spec = lambda kind, lumen, k, beam=120, pitch=-90, shadow=True: {"kind": kind, "lumen": lumen, "kelvin": k, "color": None, "beamAngle": beam, "pitch": pitch, "yaw": 0, "castShadow": shadow, "on": True, "length": 0}
p = {
    "schemaVersion": 5, "id": "project-testwoning", "name": "Testwoning fase 6", "createdAt": "2026-12-29T10:00:00Z", "updatedAt": "2026-12-29T10:00:00Z",
    "floors": [{"id": "f1", "name": "Begane grond", "elevation": 0, "height": 2.6}],
    "elements": [
        wall("w-noord", (0, 0), (9, 0)), wall("w-oost", (9, 0), (9, 4.6)), wall("w-zuid", (9, 4.6), (0, 4.6)), wall("w-west", (0, 4.6), (0, 0)),
        wall("w-binnen", (6, 0), (6, 4.6), 0.1),
        opening("o-raam1", "w-zuid", "window", 4.5, 1.6, 1.6, 0.5, "Raam woonkamer 1"),
        opening("o-raam2", "w-zuid", "window", 7.2, 1.6, 1.6, 0.5, "Raam woonkamer 2"),
        opening("o-raam3", "w-zuid", "window", 1.5, 1.2, 1.3, 0.9, "Raam keuken"),
        opening("o-raam4", "w-west", "window", 2.3, 1.2, 1.5, 0.6, "Raam west"),
        opening("o-deur", "w-binnen", "door", 1.0, 0.88, 2.1, 0, "Deur keuken"),
        area("a-woon", "Woonkamer", 0.1, 0.1, 5.95, 4.5),
        area("a-keuken", "Keuken", 6.05, 0.1, 8.9, 4.5),
    ],
    "underlays": [], "assets": [], "products": [], "materials": [],
    "lights": [
        {"id": "l-hang", "name": "Hanglamp eettafel", "floorId": "f1", "position": {"x": 4.2, "z": 2.0}, "elevation": 1.75, "spec": spec("pendant", 800, 2700), "furnitureId": None},
        {"id": "l-vloer", "name": "Vloerlamp hoek", "floorId": "f1", "position": {"x": 0.6, "z": 0.7}, "elevation": 1.5, "spec": spec("floor", 700, 2200), "furnitureId": None},
        {"id": "l-spot", "name": "Spot keuken", "floorId": "f1", "position": {"x": 7.5, "z": 2.2}, "elevation": 2.5, "spec": spec("spot", 450, 3000, 36), "furnitureId": None},
    ],
    "cameras": [
        {"id": "cam-ramen", "name": "Woonkamer naar de ramen", "floorId": "f1", "position": [3.0, 1.45, 0.9], "yaw": 180, "pitch": -14, "focalLength": 20, "aspect": "16:9", "verticalCorrection": True},
        {"id": "cam-kast", "name": "Woonkamer naar de keukenwand", "floorId": "f1", "position": [1.5, 1.5, 3.4], "yaw": 66, "pitch": -8, "focalLength": 20, "aspect": "16:9", "verticalCorrection": True},
        {"id": "cam-overzicht", "name": "Overzicht vanuit de hoek", "floorId": "f1", "position": [0.45, 1.6, 4.15], "yaw": 52, "pitch": -12, "focalLength": 18, "aspect": "3:2", "verticalCorrection": False},
    ],
    "sun": {"enabled": True, "northAngle": 0, "date": "2027-03-21", "time": "14:00", "latitude": 52.1, "longitude": 5.1, "sky": "sunny", "strength": 1},
    "settings": {"displayUnit": "cm", "gridSize": 0.1, "autosave": True, "transitionProfiles": True},
}
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "testwoning.json")
json.dump(p, open(out, "w"), indent=1)
print(out)
