"""Acceptatietests fase 6B en 6C in een echte browser (WebGL 2 via ANGLE/SwiftShader).

Gebruik: python3 fase6_acceptatie.py [URL] [UITVOERMAP]
Vereist: testwoning.json (python3 maak_testwoning.py), pvc-staal.jpg, behang-2rapporten.png, plank.png.
Schermafbeeldingen van de geslaagde tests komen in de uitvoermap.
"""
import asyncio, json, os, re, sys, time, zipfile
from PIL import Image, ImageStat
from playwright.async_api import async_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4173/"
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "uitvoer")
os.makedirs(OUT, exist_ok=True)
R = []


def check(name, ok, detail=""):
    R.append((name, bool(ok)))
    print(("OK   " if ok else "FOUT ") + name + (f"  [{detail}]" if detail != "" else ""), flush=True)


def shot(name):
    return os.path.join(OUT, name)


async def fill_len(pg, label, value):
    f = pg.get_by_label(label, exact=True)
    await f.fill(value)
    await f.press("Enter")


async def open_project(b, path):
    ctx = await b.new_context(viewport={"width": 1500, "height": 950}, accept_downloads=True)
    pg = await ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    await pg.goto(URL)
    await pg.wait_for_timeout(1500)
    await pg.get_by_role("button", name=re.compile("^Openen")).first.click()
    await pg.wait_for_timeout(300)
    await pg.locator(".dialog input[type=file]").first.set_input_files(path)
    await pg.wait_for_timeout(2000)
    return pg, errs


async def viewport_clip(pg):
    box = await pg.locator("main.viewport canvas").bounding_box()
    return box, {"x": box["x"], "y": box["y"], "width": box["width"], "height": box["height"]}


async def view_camera(pg, name):
    await pg.get_by_role("button", name="Visualiseren", exact=True).click()
    await pg.locator(".camera-list li", has_text=name).get_by_role("button", name="Bekijken").click()
    await pg.wait_for_timeout(3500)


async def set_time(pg, minutes):
    await pg.get_by_role("button", name="Verlichting", exact=True).click()
    await pg.get_by_role("slider", name="Tijd", exact=True).fill(str(minutes))
    await pg.locator("main.viewport").hover()
    await pg.wait_for_timeout(300)


def floor_range(im):
    """Helderheid van het vloerdeel, sterk vervaagd zodat de houtnerf wegvalt en alleen licht/schaduw overblijft."""
    w, h = im.size
    floor = im.crop((int(w * 0.06), int(h * 0.62), int(w * 0.94), int(h * 0.80))).resize((24, 6), Image.BOX)
    px = sorted(floor.getdata())
    return px[int(len(px) * 0.92)], px[int(len(px) * 0.08)]


def region_stats(path, box):
    im = Image.open(path).convert("RGB").crop(tuple(int(v) for v in box))
    st = ImageStat.Stat(im)
    return st.mean, st.stddev


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        pg, errs = await open_project(b, os.path.join(HERE, "testwoning.json"))
        box, clip = await viewport_clip(pg)

        # ── 2. PVC-staal met alleen plankmaten ───────────────────────────
        await pg.get_by_role("button", name="Materialen", exact=True).click()
        await pg.get_by_role("button", name="Vloer uit staal").click()
        await pg.get_by_label("Vloerstaal kiezen").set_input_files(os.path.join(HERE, "pvc-staal.jpg"))
        await pg.wait_for_timeout(1200)
        await pg.get_by_role("button", name="Volgende").click()
        await pg.get_by_role("button", name="PVC", exact=True).click()
        await pg.get_by_label("Naam van de vloer").fill("PVC Eiken naturel")
        await pg.get_by_role("button", name="Volgende").click()
        await pg.get_by_label("Lengte plank in mm").fill("1220")
        await pg.get_by_label("Breedte plank in mm").fill("180")
        await pg.get_by_label("Vellingkant").select_option("v")
        await pg.get_by_role("button", name="Volgende").click()
        await pg.get_by_role("button", name="Wildverband", exact=True).click()
        await pg.get_by_role("button", name="Volgende").click()
        await pg.get_by_test_id("wizard-report").wait_for(timeout=60000)
        await pg.wait_for_timeout(3500)
        rep = await pg.get_by_test_id("wizard-report").inner_text()
        m = re.search(r"Nerfrichting: ([\-\d,]+)°", rep)
        ang = float(m.group(1).replace(",", ".")) if m else None
        check("2. PVC: nerfrichting herkend (staal 6° scheef gefotografeerd) en rechtgezet", ang is not None and abs(ang - 6) < 1.5 and "rechtgezet" in rep, ang)
        check("2. PVC: randen weggesneden, 4 plankvariaties, benadering en voorbeeldschaal gemeld", all(t in rep for t in ["Randen weggesneden", "4 plankvariaties", "Benadering", "voorbeeldschaal"]), rep.replace("\n", " | ")[:200])
        await pg.screenshot(path=shot("02_pvc_wizard_bovenaanzicht.png"))
        await pg.get_by_role("button", name="Perspectief").click()
        await pg.wait_for_timeout(2500)
        await pg.screenshot(path=shot("02_pvc_wizard_perspectief.png"))
        await pg.get_by_role("button", name="Opslaan en toepassen…").click()
        await pg.wait_for_timeout(600)

        # ── 3. Doorlopend PVC over meerdere ruimtes ──────────────────────
        await pg.get_by_label("Hele verdieping").check()
        note = await pg.locator(".apply-floor").inner_text()
        check("3. Toepassen: hele verdieping gekozen, geen overgang nodig bij dezelfde vloer", "nergens twee verschillende vloeren" in note, "")
        await pg.get_by_role("button", name="Vloer leggen").click()
        await pg.wait_for_timeout(800)
        toast = " ".join(await pg.locator(".toast").all_inner_texts())
        check("3. PVC gelegd in 2 ruimtes met doorlopend patroon", "2 ruimtes" in toast and "doorlopend" in toast, toast)
        await pg.get_by_role("button", name="3D", exact=True).click()
        await pg.wait_for_timeout(1200)
        await pg.get_by_role("button", name="Laag").click()
        await pg.wait_for_timeout(2500)
        await pg.screenshot(path=shot("03_pvc_doorlopend_3d.png"), clip=clip)
        await pg.get_by_role("button", name="Volledig").click()

        # ── 4. Behang met rapport en verspringende aansluiting ──────────
        await pg.get_by_role("button", name="Materialen", exact=True).click()
        await pg.get_by_role("button", name="Behang-wizard").click()
        await pg.get_by_label("Behangafbeelding kiezen").set_input_files(os.path.join(HERE, "behang-2rapporten.png"))
        await pg.wait_for_timeout(1000)
        await pg.get_by_label("Naam van het behang").fill("Testbehang verspringend")
        await pg.get_by_role("button", name="Volgende").click()
        await pg.get_by_label("Rolbreedte in cm").fill("53")
        await pg.get_by_label("Rollengte in meter").fill("10,05")
        await pg.get_by_label("Aansluiting").select_option("offset")
        await pg.get_by_label("Patroonrapport in cm").fill("64")
        await pg.get_by_role("button", name="Volgende").click()
        await pg.wait_for_timeout(500)
        crop_txt = await pg.locator(".wiz-step").inner_text()
        check("4. Behang: afbeelding met 2 rapporten herkend, uitsnede van één rapport voorgesteld", "Eén rapport (voorstel)" in crop_txt and "1 × 2" in crop_txt, crop_txt[:160].replace("\n", " | "))
        check("4. Behang: geen vervormingswaarschuwing bij de voorgestelde uitsnede", "uitgerekt" not in crop_txt, "")
        await pg.screenshot(path=shot("04_behang_wizard_uitsnede.png"))
        await pg.get_by_role("button", name="Volgende").click()
        await pg.wait_for_timeout(2500)
        sumtxt = await pg.locator(".wiz-step").inner_text()
        check("4. Behang: één rapport 53 × 64 cm, rol 53 cm, verspringend", bool(re.search(r"53(,0)? × 64(,0)? cm", sumtxt)) and "verspringende" in sumtxt, sumtxt[:120].replace("\n", " | "))
        await pg.screenshot(path=shot("04_behang_wizard_controle.png"))
        await pg.get_by_role("button", name="Opslaan in bibliotheek").click()
        await pg.wait_for_timeout(500)
        # Aanbrengen op de zuidwand tussen de ramen (in de camerablik).
        await view_camera(pg, "Woonkamer naar de ramen")
        await pg.get_by_role("button", name="Materialen", exact=True).click()
        card = pg.locator(".material-list > li", has_text="Testbehang verspringend").first
        await card.get_by_role("button", name=re.compile("Toepassen")).click()
        await pg.mouse.click(box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.42)
        await pg.wait_for_timeout(600)
        toast = " ".join(await pg.locator(".toast").all_inner_texts())
        check("4. Behang aangebracht op een wandzijde", "Testbehang" in toast and "toegepast" in toast, toast)
        await pg.keyboard.press("Escape")
        await pg.wait_for_timeout(2500)
        await pg.screenshot(path=shot("04_behang_op_wand.png"), clip=clip)

        # ── 6. Daglicht door de ramen (realistisch) ─────────────────────
        await set_time(pg, 14 * 60)
        await pg.get_by_role("button", name="Realistisch").click()
        await view_camera(pg, "Woonkamer naar de ramen")
        await pg.wait_for_timeout(2000)
        await pg.screenshot(path=shot("06_daglicht_door_ramen.png"), clip=clip)
        im = Image.open(shot("06_daglicht_door_ramen.png")).convert("L")
        w, h = im.size
        hi, lo = floor_range(im)
        check("6. Zonvlekken op de vloer: duidelijk licht/schaduw-contrast (zon alleen door de ramen)", hi - lo > 40, f"helder {hi}, schaduw {lo} (vervaagd: houtnerf telt niet mee)")

        # Geen zon door muren of plafond: met de ramen dicht (zon op het noorden, achter de muur) is de vloer egaal.
        await pg.get_by_role("button", name="Verlichting", exact=True).click()
        await pg.get_by_role("slider", name="Noordrichting in graden").fill("180")
        await pg.locator("main.viewport").hover()
        await view_camera(pg, "Woonkamer naar de ramen")
        await pg.wait_for_timeout(1500)
        await pg.screenshot(path=shot("06b_zon_achter_de_muur.png"), clip=clip)
        im2 = Image.open(shot("06b_zon_achter_de_muur.png")).convert("L")
        hi2, lo2 = floor_range(im2)
        check("6. Zon achter de muur (noorden gedraaid): geen zonvlekken, dus geen licht door muren of plafond", hi2 - lo2 < 0.6 * (hi - lo) and hi2 < hi - 25, f"helder {hi2}, donker {lo2}")
        await pg.get_by_role("button", name="Verlichting", exact=True).click()
        await pg.get_by_role("slider", name="Noordrichting in graden").fill("0")

        # ── 7. Avond met warm licht ─────────────────────────────────────
        await set_time(pg, 21 * 60 + 30)
        info = await pg.get_by_test_id("sun-info").inner_text()
        await view_camera(pg, "Overzicht vanuit de hoek")
        await pg.wait_for_timeout(1500)
        await pg.screenshot(path=shot("07_avond_warm_licht.png"), clip=clip)
        (r, g, bb), _ = region_stats(shot("07_avond_warm_licht.png"), (box["width"] * 0.1, box["height"] * 0.2, box["width"] * 0.9, box["height"] * 0.9))
        check("7. Avond: zon onder de horizon, lampen 2200–2700 K geven warm licht (rood > blauw)", "onder de horizon" in info and r > bb * 1.25, f"{info[:40]} · gem. RGB {int(r)},{int(g)},{int(bb)}")

        # ── 8. Opgeslagen camera opnieuw openen ─────────────────────────
        await view_camera(pg, "Woonkamer naar de keukenwand")
        await pg.screenshot(path=shot("08a_camera.png"), clip=clip)
        await pg.get_by_role("button", name="Terug naar vrije weergave").click()
        await pg.wait_for_timeout(1500)
        await pg.screenshot(path=shot("08b_vrije_weergave.png"), clip=clip)
        await view_camera(pg, "Woonkamer naar de keukenwand")
        await pg.screenshot(path=shot("08c_camera_heropend.png"), clip=clip)
        a = Image.open(shot("08a_camera.png")).convert("L").resize((240, 135))
        c = Image.open(shot("08c_camera_heropend.png")).convert("L").resize((240, 135))
        diff = sum(abs(x - y) for x, y in zip(a.getdata(), c.getdata())) / (240 * 135)
        free = Image.open(shot("08b_vrije_weergave.png")).convert("L").resize((240, 135))
        diff_free = sum(abs(x - y) for x, y in zip(a.getdata(), free.getdata())) / (240 * 135)
        check("8. Camera heropend: zelfde beeld als eerst, ander beeld dan de vrije weergave", diff < 3 and diff_free > 10, f"verschil {diff:.1f} / vrij {diff_free:.1f}")

        # Nieuwe camera vanuit rondlopen, met botsing tegen een muur.
        await pg.get_by_role("button", name="Terug naar vrije weergave").click()
        await pg.get_by_role("button", name="Bouwen").click()
        await pg.locator(".element-list button", has_text="Woonkamer").first.click()
        await pg.get_by_role("button", name="Visualiseren", exact=True).click()
        await pg.get_by_role("button", name="Rondlopen starten").click()
        await pg.wait_for_timeout(1500)
        await pg.keyboard.down("w")
        await pg.wait_for_timeout(6000)
        await pg.keyboard.up("w")
        await pg.wait_for_timeout(800)
        await pg.screenshot(path=shot("08d_rondlopen_tegen_muur.png"), clip=clip)
        await pg.get_by_role("button", name="Deze plek als camera opslaan").click()
        await pg.wait_for_timeout(500)
        xs = await pg.get_by_label("Camerapositie X").input_value()
        zs = await pg.get_by_label("Camerapositie Z").input_value()
        x = float(xs.replace(",", ".")) / 100
        z = float(zs.replace(",", ".")) / 100
        check("8. Rondlopen: 6 s vooruit lopen stopt bij de muur (blijft binnen de woonkamer)", 0.1 < x < 5.95 and 0.1 < z < 4.5, f"x {x:.2f} m, z {z:.2f} m")
        await pg.keyboard.press("Escape")

        # ── 5. Maatwerkkast met realistisch hout ────────────────────────
        await pg.get_by_role("button", name="Materialen", exact=True).click()
        await pg.get_by_role("button", name="Handmatig", exact=True).click()
        await pg.get_by_label("Materiaalcategorie").select_option("veneer")
        await pg.get_by_role("button", name="Naadloze textuur").first.click()
        await pg.locator("label:has-text('Naadloze textuur uploaden') input[type=file]").first.set_input_files(os.path.join(HERE, "plank.png"))
        await pg.wait_for_timeout(600)
        await pg.get_by_role("tab", name="Gegevens").click()
        await pg.get_by_label("Materiaalnaam").fill("Eikenfineer")
        await pg.get_by_role("tab", name="Weergave en maten").click()
        await fill_len(pg, "Textuurbreedte", "120")
        await fill_len(pg, "Textuurhoogte", "19")
        await pg.get_by_role("button", name="Opslaan in bibliotheek").click()
        await pg.wait_for_timeout(400)
        await pg.get_by_role("button", name="Bouwen").click()
        await pg.get_by_role("button", name=re.compile("Ramen en deuren")).click()
        await pg.locator(".element-list button", has_text="Deur keuken").click()
        await pg.wait_for_timeout(300)
        await pg.locator("button", has_text="Kast rondom opening · Woonkamer").click()
        await pg.get_by_role("button", name=re.compile("Kast rondom deur of doorgang")).click()
        await pg.wait_for_timeout(1500)
        await pg.get_by_role("button", name="Hele wand").click()
        await pg.wait_for_timeout(500)
        await pg.get_by_role("tab", name="Materialen").click()
        await pg.get_by_label("Materiaal Fronten").select_option(label="Houtfineer · Eikenfineer")
        await pg.get_by_label("Materiaal Korpus").select_option(label="Houtfineer · Eikenfineer")
        await pg.wait_for_timeout(800)
        await pg.get_by_role("button", name="Opslaan en tegen de muur plaatsen").click()
        await pg.wait_for_timeout(1000)
        placed = " ".join(await pg.locator(".toast").all_inner_texts())
        check("5. Maatwerkkast rondom de deur ontworpen in eikenfineer en tegen de muur geplaatst", "geplaatst" in placed, placed[:120])
        await set_time(pg, 15 * 60)
        await view_camera(pg, "Woonkamer naar de keukenwand")
        await pg.wait_for_timeout(2500)
        await pg.screenshot(path=shot("05_maatwerkkast_hout_realistisch.png"), clip=clip)
        (r5, g5, b5), sd5 = region_stats(shot("05_maatwerkkast_hout_realistisch.png"), (box["width"] * 0.25, box["height"] * 0.2, box["width"] * 0.95, box["height"] * 0.75))
        check("5. Kast toont houttextuur (bruin, met nerfvariatie)", r5 > b5 + 15 and sd5[0] > 8, f"RGB {int(r5)},{int(g5)},{int(b5)} · variatie {sd5[0]:.1f}")

        # ── Lamp uit de bibliotheek koppelen aan een werkend licht ─────
        await pg.get_by_role("button", name="Terug naar vrije weergave").click()
        await pg.get_by_role("button", name="Producten", exact=True).click()
        await pg.get_by_role("button", name="Producteditor (handmatig)").click()
        await pg.get_by_role("button", name="Handmatig samenstellen").click()
        await pg.get_by_label("Productnaam").fill("Tafellamp Globe")
        for l, v in [("Productbreedte", "30"), ("Productdiepte", "30"), ("Producthoogte", "55")]:
            await fill_len(pg, l, v)
        await pg.get_by_role("tab", name="3D-model").click()
        await pg.get_by_role("button", name="Vereenvoudigd model maken").click()
        await pg.wait_for_timeout(400)
        await pg.get_by_role("button", name="Opslaan in bibliotheek").click()
        await pg.wait_for_timeout(500)
        await pg.get_by_role("button", name="2D", exact=True).click()
        await pg.wait_for_timeout(1200)
        await pg.locator(".product-card", has_text="Tafellamp Globe").drag_to(pg.locator("main.viewport canvas"), target_position={"x": box["width"] * 0.35, "y": box["height"] * 0.5})
        await pg.wait_for_timeout(800)
        await pg.get_by_role("button", name="Werkend licht toevoegen").click()
        await pg.wait_for_timeout(500)
        props = await pg.locator(".light-props").inner_text()
        check("Lamp uit de bibliotheek gekoppeld aan een werkend licht (soort herkend: tafellamp)", "Gekoppeld aan Tafellamp Globe" in props and "Tafellamp" in props, props[:80].replace("\n", " | "))

        # ── 9. Render op hoge resolutie ────────────────────────────────
        await set_time(pg, 14 * 60)
        await view_camera(pg, "Woonkamer naar de ramen")
        await pg.get_by_role("button", name="Afbeelding renderen…").click()
        await pg.wait_for_timeout(400)
        await pg.get_by_label("Resolutie").select_option(index=2)
        await pg.get_by_role("button", name="Concept", exact=True).click()
        t = time.time()
        await pg.locator(".dialog footer").get_by_role("button", name="Renderen", exact=True).click()
        await pg.wait_for_timeout(1500)
        prog = await pg.locator(".render-progress").count()
        await pg.get_by_test_id("render-result").wait_for(timeout=600000)
        secs = time.time() - t
        meta = await pg.locator(".render-meta").inner_text()
        async with pg.expect_download() as dl:
            await pg.get_by_role("button", name=re.compile("Opslaan als PNG")).click()
        d = await dl.value
        rpath = shot("09_render_2560x1440.png")
        await d.save_as(rpath)
        rim = Image.open(rpath)
        check("9. Render 2560 × 1440 als PNG met voortgang, opgeslagen als bestand", rim.size == (2560, 1440) and prog == 1, f"{rim.size} · {meta} · {secs:.0f} s")
        await pg.screenshot(path=shot("09_renderpaneel.png"))
        # Annuleren werkt
        await pg.get_by_label("Resolutie").select_option(index=3)
        await pg.get_by_role("button", name="Maximaal", exact=True).click()
        await pg.locator(".dialog footer").get_by_role("button", name="Renderen", exact=True).click()
        await pg.wait_for_timeout(2500)
        await pg.get_by_role("button", name="Annuleren").click(timeout=180000)
        await pg.locator(".dialog footer", has_text="Geannuleerd").wait_for(timeout=120000)
        foot = await pg.locator(".dialog footer").inner_text()
        check("9. Een lange render (4K, 256 samples) is te annuleren", "Geannuleerd" in foot, foot[:80])
        await pg.locator(".dialog header button").click()

        # ── 10. Volledig project exporteren en importeren ──────────────
        async with pg.expect_download() as dl:
            await pg.get_by_role("button", name="Exporteren").first.click()
        exp = await dl.value
        epath = shot("testwoning_fase6.istudio")
        await exp.save_as(epath)
        z = zipfile.ZipFile(epath)
        proj = json.loads(z.read("project.json"))
        n_assets = len([n for n in z.namelist() if n.startswith("assets/")])
        mats = [m["name"] for m in proj["materials"]]
        check("10. Export bevat lampen, camera's, daglicht, materialen en hun bestanden", len(proj["lights"]) == 4 and any(l["furnitureId"] for l in proj["lights"]) and len(proj["cameras"]) >= 4 and proj["sun"]["date"] == "2027-03-21" and "PVC Eiken naturel" in mats and "Testbehang verspringend" in mats and n_assets >= 6, f"{len(proj['lights'])} lampen, {len(proj['cameras'])} camera's, materialen {mats}, {n_assets} bestanden")
        print("fouten tot nu toe:", errs[:3])
        pg2, errs2 = await open_project(b, epath)
        await pg2.get_by_role("button", name="3D", exact=True).click()
        await pg2.wait_for_timeout(800)
        await pg2.get_by_role("button", name="Realistisch").click()
        await view_camera(pg2, "Woonkamer naar de keukenwand")
        await pg2.wait_for_timeout(3000)
        await pg2.screenshot(path=shot("10_heropend_na_import.png"), clip=clip)
        lights_txt = ""
        await pg2.get_by_role("button", name="Verlichting", exact=True).click()
        lights_txt = " ".join(await pg2.locator(".light-list li").all_inner_texts())
        check("10. Na importeren: 4 lampen terug (ook de gekoppelde), camera opnieuw te openen", lights_txt.count(" lm ") == 4 and "Hanglamp eettafel" in lights_txt and "gekoppeld" in lights_txt, lights_txt[:100])
        a5 = Image.open(shot("05_maatwerkkast_hout_realistisch.png")).convert("L").resize((240, 135))
        a10 = Image.open(shot("10_heropend_na_import.png")).convert("L").resize((240, 135))
        diff10 = sum(abs(x - y) for x, y in zip(a5.getdata(), a10.getdata())) / (240 * 135)
        check("10. Zelfde beeld na importeren (kast, hout, behang, vloer, licht)", diff10 < 12, f"gem. verschil {diff10:.1f}")

        check("geen paginafouten", not errs and not errs2, (errs + errs2)[:3])
        ok = sum(1 for _, v in R if v)
        print(f"\n{ok} van {len(R)} controles geslaagd")
        json.dump([{"test": n, "ok": v} for n, v in R], open(os.path.join(OUT, "resultaten.json"), "w"), indent=1, ensure_ascii=False)
        await b.close()


asyncio.run(main())
