"""Fase 6A in een echte browser (WebGL 2): 3D-import met ingebedde texturen, fluweel, glas, OBJ+MTL,
Draco, Meshopt, externe texturen, vertexkleuren; plaatsen, opslaan, exporteren, opnieuw importeren."""
import asyncio, json, os, re, sys, zipfile
from PIL import Image
from playwright.async_api import async_playwright
C = os.path.join(os.path.dirname(os.path.abspath(__file__)), "uitvoer") + "/"
M = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../src/test/fixtures/models") + "/"
URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4173/"
TAG = sys.argv[2] if len(sys.argv) > 2 else "p6a"
os.makedirs(C, exist_ok=True)
R = []
def check(name, ok, detail=""):
    R.append(ok); print(("OK   " if ok else "FOUT ") + name + ("  " + str(detail) if detail else ""))

def avg_color(path, box, bg=(243, 242, 239)):
    im = Image.open(path).convert("RGB")
    x0, y0, x1, y1 = [int(v) for v in box]
    px = [im.getpixel((x, y)) for x in range(x0, x1, 2) for y in range(y0, y1, 2)]
    fg = [p for p in px if sum(abs(a - b) for a, b in zip(p, bg)) > 40 and not (abs(p[0] - p[1]) < 6 and abs(p[1] - p[2]) < 6 and p[0] > 150)]
    if not fg: return None, 0
    return tuple(sum(c[i] for c in fg) // len(fg) for i in range(3)), len(fg) / len(px)

def brown(c):
    return c and c[0] > c[1] + 12 and c[1] > c[2] + 5 and c[0] < 200

async def import_model(pg, files, name, shot):
    await pg.get_by_role("button", name="Producteditor (handmatig)").click()
    await pg.get_by_role("button", name=re.compile("Bestaand 3D-model")).click()
    await pg.wait_for_timeout(300)
    await pg.locator(".model-import input[type=file]").first.set_input_files(files)
    await pg.wait_for_timeout(2500)
    report = await pg.locator(".import-report").inner_text() if await pg.locator(".import-report").count() else ""
    prev = await pg.locator(".model-preview canvas").bounding_box()
    await pg.screenshot(path=C + shot)
    return report, prev

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width": 1500, "height": 950}, accept_downloads=True)
        pg = await ctx.new_page()
        errs, reqs = [], []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("request", lambda r: reqs.append(r.url) if not r.url.startswith(("http://localhost", "blob:", "data:")) else None)
        await pg.goto(URL); await pg.wait_for_timeout(1500)
        await pg.get_by_role("button", name="Producten", exact=True).click()

        # 1. Fluwelen bank (GLB, ingebedde texturen, sheen)
        report, prev = await import_model(pg, [M + "velvet-bank.glb"], "Velvet", f"{TAG}_velvet_import.png")
        print(report.replace("\n", " | ")[:700])
        col, cover = avg_color(C + f"{TAG}_velvet_import.png", (prev["x"], prev["y"], prev["x"] + prev["width"], prev["y"] + prev["height"]))
        check("GLB met ingebedde texturen: importvoorbeeld is bruin fluweel, niet wit", brown(col), f"gem. kleur {col}, dekking {cover:.0%}")
        check("importoverzicht: volledig geladen, 2 texturen, fluweel herkend", "Volledig geladen" in report and "2 geladen" in report and "fluweel" in report, "")
        await pg.get_by_label("Productnaam").fill("Velvet bank") if await pg.get_by_label("Productnaam").count() else None
        await pg.get_by_role("button", name="Model gebruiken").click(); await pg.wait_for_timeout(600)
        await pg.get_by_role("tab", name="Gegevens").click()
        await pg.get_by_label("Productnaam").fill("Velvet bank")
        await pg.get_by_role("button", name="Opslaan in bibliotheek").click(); await pg.wait_for_timeout(500)

        # 2. Draco en Meshopt
        for f, label in [("velvet-bank-draco.glb", "Draco"), ("velvet-bank-meshopt.glb", "Meshopt")]:
            report, prev = await import_model(pg, [M + f], label, f"{TAG}_{label.lower()}.png")
            col, _ = avg_color(C + f"{TAG}_{label.lower()}.png", (prev["x"], prev["y"], prev["x"] + prev["width"], prev["y"] + prev["height"]))
            check(f"{label}-compressie: geladen met textuur", label in report and "Volledig geladen" in report and brown(col), f"{col}")
            await pg.get_by_role("button", name="Annuleren").first.click(); await pg.wait_for_timeout(200)
            await pg.keyboard.press("Escape"); await pg.wait_for_timeout(200)

        # 3. Glas, hout met textuurtransformatie, messing
        report, prev = await import_model(pg, [M + "vitrinekast-glas.glb"], "Vitrine", f"{TAG}_vitrine.png")
        check("glas, hout en metaal herkend", "glas (transmissie)" in report and "textuurtransformatie" in report and "Messing" in report, report.replace("\n", " | ")[:300])
        await pg.get_by_role("button", name="Annuleren").first.click(); await pg.keyboard.press("Escape"); await pg.wait_for_timeout(200)

        # 4. glTF met losse .bin en textuur: eerst zonder textuur, daarna toevoegen
        report, prev = await import_model(pg, [M + "vitrinekast-los/vitrinekast.gltf", M + "vitrinekast-los/vitrinekast.bin"], "Los", f"{TAG}_los_zonder.png")
        check("ontbrekende textuur gemeld, niet als geslaagd getoond", "Deels geladen" in report and "eiken.png" in report, report.replace("\n", " | ")[:300])
        await pg.locator(".model-import input[type=file]").first.set_input_files([M + "vitrinekast-los/eiken.png"]); await pg.wait_for_timeout(2000)
        report = await pg.locator(".import-report").inner_text()
        check("na toevoegen van de textuur: volledig geladen", "Volledig geladen" in report, report.replace("\n", " | ")[:200])
        await pg.get_by_role("button", name="Annuleren").first.click(); await pg.keyboard.press("Escape"); await pg.wait_for_timeout(200)

        # 5. Externe verwijzing geblokkeerd
        report, prev = await import_model(pg, [M + "extern/vitrinekast-extern.gltf", M + "extern/vitrinekast.bin", M + "extern/eiken.png"], "Extern", f"{TAG}_extern.png")
        check("externe textuur geblokkeerd en gemeld", "example.com" in report and "Geblokkeerde externe" in report, report.replace("\n", " | ")[:300])
        await pg.get_by_role("button", name="Annuleren").first.click(); await pg.keyboard.press("Escape"); await pg.wait_for_timeout(200)

        # 6. OBJ + MTL + textuur, twee materialen in één mesh
        report, prev = await import_model(pg, [M + "obj/kastje.obj", M + "obj/kastje.mtl", M + "obj/hout.png"], "OBJ", f"{TAG}_obj.png")
        check("OBJ met MTL en textuur, twee materialen", "Hout" in report and "Groen_lak" in report and "✓ basiskleur" in report, report.replace("\n", " | ")[:300])
        await pg.get_by_role("button", name="Annuleren").first.click(); await pg.keyboard.press("Escape"); await pg.wait_for_timeout(200)

        # 7. Vertexkleuren
        report, prev = await import_model(pg, [M + "hocker-vertexkleuren.glb"], "Hocker", f"{TAG}_vertex.png")
        check("vertexkleuren herkend", "vertexkleuren" in report, "")
        await pg.get_by_role("button", name="Annuleren").first.click(); await pg.keyboard.press("Escape"); await pg.wait_for_timeout(200)

        # 8. Plaatsen, opslaan, exporteren, opnieuw importeren
        await pg.keyboard.press("r")
        box = await pg.locator("main.viewport canvas").bounding_box()
        cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        await pg.mouse.click(cx - 300, cy - 220); await pg.mouse.move(cx + 300, cy + 220, steps=3); await pg.mouse.click(cx + 300, cy + 220)
        await pg.keyboard.press("v"); await pg.keyboard.press("f"); await pg.wait_for_timeout(500)
        card = pg.locator(".product-card", has_text="Velvet bank")
        await card.drag_to(pg.locator("main.viewport canvas"), target_position={"x": box["width"] / 2 - 100, "y": box["height"] / 2})
        await card.drag_to(pg.locator("main.viewport canvas"), target_position={"x": box["width"] / 2 + 150, "y": box["height"] / 2 + 100})
        await pg.wait_for_timeout(800)
        await pg.keyboard.press("3"); await pg.wait_for_timeout(2500)
        await pg.screenshot(path=C + f"{TAG}_placed_3d.png")
        col, cover = avg_color(C + f"{TAG}_placed_3d.png", (box["x"] + box["width"] * 0.3, box["y"] + box["height"] * 0.3, box["x"] + box["width"] * 0.75, box["y"] + box["height"] * 0.75), bg=(236, 233, 226))
        print("3D-kleur:", col, cover)
        # Kleur van het tweede exemplaar aanpassen (alleen dat exemplaar)
        sel = pg.locator(".slot-block").first
        if await sel.count():
            await pg.get_by_label("Glans Velvet bruin").select_option("Hoogglans"); await pg.wait_for_timeout(300)
            badge = await pg.locator(".slot-head .badge").first.inner_text()
            check("materiaalslot aanpassen per exemplaar (badge 'aangepast')", badge == "aangepast", badge)
            await pg.get_by_role("button", name="Origineel herstellen").first.click(); await pg.wait_for_timeout(300)
            check("origineel materiaal herstellen", (await pg.locator(".slot-head .badge").first.inner_text()) == "origineel")
        await pg.wait_for_timeout(1500)
        async with pg.expect_download() as dl:
            await pg.get_by_role("button", name="Exporteren").first.click()
        d = await dl.value; path = C + f"{TAG}.istudio"; await d.save_as(path)
        z = zipfile.ZipFile(path); proj = json.loads(z.read("project.json"))
        glbs = [n for n in z.namelist() if n.endswith(".glb") or "velvet" in n.lower()]
        check("export bevat het originele GLB-bestand", any(n.startswith("assets/") for n in z.namelist()) and len(proj["products"]) == 1, z.namelist())
        # Nieuwe, lege omgeving: importeren en visualiseren
        pg2 = await (await b.new_context(viewport={"width": 1500, "height": 950})).new_page()
        pg2.on("pageerror", lambda e: errs.append("2: " + str(e)))
        await pg2.goto(URL); await pg2.wait_for_timeout(1500)
        await pg2.get_by_role("button", name=re.compile("^Openen")).first.click(); await pg2.wait_for_timeout(300)
        await pg2.locator(".dialog input[type=file]").first.set_input_files(path); await pg2.wait_for_timeout(3000)
        await pg2.keyboard.press("3"); await pg2.wait_for_timeout(3000)
        await pg2.screenshot(path=C + f"{TAG}_reimport_3d.png")
        col2, cover2 = avg_color(C + f"{TAG}_reimport_3d.png", (box["x"] + box["width"] * 0.3, box["y"] + box["height"] * 0.3, box["x"] + box["width"] * 0.75, box["y"] + box["height"] * 0.75), bg=(236, 233, 226))
        print("na opnieuw importeren:", col2, cover2)
        check("geen externe netwerkverzoeken", not reqs, reqs[:3])
        check("geen paginafouten", not errs, errs[:3])
        print(f"\n{sum(R)} van {len(R)} controles geslaagd")
        await b.close()

if __name__ == "__main__":
    asyncio.run(main())
