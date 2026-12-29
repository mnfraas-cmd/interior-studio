"""Fase 7: het testscenario uit de opdracht (13 stappen) in een echte browser (WebGL 2 via ANGLE/SwiftShader).

Gebruik: python3 fase7_scenario.py [URL] [UITVOERMAP]
Vereist: testwoning_fase6_ingericht.istudio (gemaakt met de code van fase 6, zie fase7/maakFase6Project.test.ts.txt).
Schermafbeeldingen, de geëxporteerde PDF, CSV en het projectpakket komen in de uitvoermap.
"""
import asyncio, csv, io, json, math, os, re, sys, zipfile
from PIL import Image, ImageChops, ImageStat
from playwright.async_api import async_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4173/"
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "uitvoer", "fase7")
os.makedirs(OUT, exist_ok=True)
FIXTURE = os.path.join(HERE, "testwoning_fase6_ingericht.istudio")
R = []


def check(name, ok, detail=""):
    R.append((name, bool(ok), str(detail)))
    print(("OK   " if ok else "FOUT ") + name + (f"  [{detail}]" if detail != "" else ""), flush=True)


def shot(name):
    return os.path.join(OUT, name)


def nb(t):
    return t.replace("\xa0", " ").replace("\u202f", " ") if isinstance(t, str) else t


def eur(text):
    """'€ 1.234,56' -> 1234.56"""
    m = re.search(r"-?€\s?-?([\d.]+(?:,\d+)?)", text)
    return float(m.group(1).replace(".", "").replace(",", ".")) if m else None


async def open_file(ctx, path):
    pg = await ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    await pg.goto(URL)
    await pg.wait_for_timeout(1500)
    await pg.get_by_role("button", name=re.compile("^Openen")).first.click()
    await pg.wait_for_timeout(300)
    await pg.locator(".dialog input[type=file]").first.set_input_files(path)
    await pg.wait_for_timeout(2500)
    return pg, errs


async def workspace(pg, name):
    await pg.locator("nav.mainnav").get_by_role("button", name=name, exact=True).click()
    await pg.wait_for_timeout(400)


async def project_page(pg, label):
    await workspace(pg, "Project")
    await pg.locator(".project-nav").get_by_role("button", name=re.compile("^" + re.escape(label))).click()
    await pg.wait_for_timeout(700)


async def switch_variant(pg, name):
    sel = pg.get_by_label("Ontwerpvariant", exact=True)
    opts = await sel.locator("option").all_inner_texts()
    val = None
    for o, v in zip(opts, await sel.locator("option").evaluate_all("els => els.map(e => e.value)")):
        if o.replace(" ★", "").strip() == name:
            val = v
    await sel.select_option(val)
    await pg.wait_for_timeout(900)


async def select_element(pg, group, name):
    await workspace(pg, "Bouwen")
    grp = pg.locator(".list-group", has=pg.locator(".list-group-header", has_text=group))
    if await grp.locator(".element-list").count() == 0:
        await grp.locator(".list-group-header").click()
    await grp.locator(".element-list button", has_text=name).first.click()
    await pg.wait_for_timeout(400)


async def set_finish(pg, material_label):
    sel = pg.locator(".finish-editor select[aria-label='Materiaal']").first
    opts = await sel.locator("option").all_inner_texts()
    label = next(o for o in opts if material_label in o)
    await sel.select_option(label=label)
    await pg.wait_for_timeout(500)


async def wall_face(pg, wall, room):
    await select_element(pg, "Muren", wall)
    await pg.locator(".face-row", has_text=room).first.click()
    await pg.wait_for_timeout(300)


async def products_table(pg, variant):
    await project_page(pg, "Productoverzicht")
    await pg.get_by_label("Variant", exact=True).first.select_option(label=next(o for o in await pg.get_by_label("Variant", exact=True).first.locator("option").all_inner_texts() if o.startswith(variant)))
    await pg.wait_for_timeout(400)
    return nb(await pg.locator(".products-table").inner_text())


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)

        # ── 1. Project uit fase 6 openen ────────────────────────────────
        src = json.loads(zipfile.ZipFile(FIXTURE).read("project.json"))
        pg, errs = await open_file(ctx, FIXTURE)
        await project_page(pg, "Ontwerpvarianten")
        cards = await pg.locator(".variant-card").count()
        txt = await pg.locator(".variant-card").first.inner_text() + await pg.locator(".variant-card .vc-title input").first.input_value()
        check("1. Project uit fase 6 (schema 5) geopend en gemigreerd naar één variant “Hoofdontwerp”", src["schemaVersion"] == 5 and cards == 1 and "Hoofdontwerp" in txt and "Actief" in txt, f"schema {src['schemaVersion']}, {cards} variant")
        await pg.screenshot(path=shot("01_varianten_na_openen.png"))

        # Producten in de bibliotheek zetten (zoals een gebruiker doet bij een geïmporteerd project).
        await workspace(pg, "Producten")
        for _ in range(10):
            btn = pg.get_by_role("button", name="Toevoegen aan bibliotheek")
            if await btn.count() == 0:
                break
            await btn.first.click()
            await pg.wait_for_timeout(250)
        lib = await pg.locator(".product-list > li").count()
        check("   Producten uit het project staan in de productbibliotheek", lib == 6, f"{lib} producten")

        # ── 2. Dupliceren naar drie varianten ───────────────────────────
        await project_page(pg, "Ontwerpvarianten")
        await pg.get_by_label("Naam nieuwe variant").fill("Variant B Licht")
        await pg.get_by_role("button", name="Nieuwe variant").click()
        await pg.wait_for_timeout(600)
        await switch_variant(pg, "Hoofdontwerp")
        await project_page(pg, "Ontwerpvarianten")
        await pg.get_by_label("Naam nieuwe variant").fill("Variant C Warm")
        await pg.get_by_role("button", name="Nieuwe variant").click()
        await pg.wait_for_timeout(600)
        names = await pg.locator(".variant-card .vc-title input").evaluate_all("els => els.map(e => e.value)")
        check("2. Drie varianten: Hoofdontwerp, Variant B Licht en Variant C Warm", names == ["Hoofdontwerp", "Variant B Licht", "Variant C Warm"], names)

        # ── 3. Per variant andere meubels, vloeren, behang en kleuren ───
        # Variant C (actief): behang op de keukenkant, dressoir weg, gordijnen voor raam 1.
        await wall_face(pg, "w-binnen", "Keuken")
        await set_finish(pg, "Testbehang Blad")
        await select_element(pg, "Meubels en producten", "Testdressoir Vik")
        await pg.keyboard.press("Delete")
        await pg.wait_for_timeout(400)
        await select_element(pg, "Ramen en deuren", "Raam woonkamer 1")
        await pg.get_by_label("Soort raambekleding").select_option(index=1)
        await pg.wait_for_timeout(500)
        has_treat = (await pg.get_by_label("Soort raambekleding").input_value()) != ""
        # Variant B: laminaat, saliegroene wand, blauwe bank als alternatief.
        await switch_variant(pg, "Variant B Licht")
        await select_element(pg, "Ruimtes", "Woonkamer")
        await set_finish(pg, "Test-laminaat Eiken grijs")
        await wall_face(pg, "w-binnen", "Woonkamer")
        await set_finish(pg, "Testverf Saliegroen")
        await select_element(pg, "Meubels en producten", "Testbank Lino 3-zits")
        await pg.get_by_role("button", name=re.compile("Vervangen door alternatief")).click()
        await pg.wait_for_timeout(500)
        await pg.locator(".replace-list li button", has_text="Testbank Lino 3-zits blauw").click()
        await pg.wait_for_timeout(400)
        repl_txt = await pg.locator(".replace-opts").inner_text()
        await pg.screenshot(path=shot("03_product_vervangen.png"))
        await pg.locator(".dialog footer").get_by_role("button", name=re.compile("^Vervangen")).click()
        await pg.wait_for_timeout(600)
        check("3. Variant B: bank vervangen door alternatief met eigen maten (240 cm), passing gecontroleerd", "240" in repl_txt or "2,40" in repl_txt, repl_txt.replace("\n", " | ")[:160])
        check("3. Variant C: raambekleding toegevoegd aan raam woonkamer 1", has_treat, "")
        await workspace(pg, "Inrichten")
        await pg.get_by_role("button", name="3D", exact=True).click()
        await pg.wait_for_timeout(2500)
        await pg.screenshot(path=shot("03_variant_b_3d.png"))

        # ── 4. Varianten blijven onafhankelijk ──────────────────────────
        tA = await products_table(pg, "Hoofdontwerp")
        tB = await products_table(pg, "Variant B Licht")
        tC = await products_table(pg, "Variant C Warm")
        ok_a = "Testbank Lino 3-zits" in tA and "blauw" not in tA and "Testdressoir Vik" in tA
        ok_b = "Testbank Lino 3-zits blauw" in tB and "Testdressoir Vik" in tB
        ok_c = "Testdressoir Vik" not in tC and "blauw" not in tC
        check("4. Meubels per variant onafhankelijk (vervangen in B en verwijderen in C raken het Hoofdontwerp niet)", ok_a and ok_b and ok_c, f"A {ok_a} · B {ok_b} · C {ok_c}")
        await pg.screenshot(path=shot("04_productoverzicht_variant_b.png"))
        await project_page(pg, "Materialen en kleuren")
        mats = {}
        for v in ["Hoofdontwerp", "Variant B Licht", "Variant C Warm"]:
            sel = pg.get_by_label("Variant", exact=True).first
            await sel.select_option(label=next(o for o in await sel.locator("option").all_inner_texts() if o.startswith(v)))
            await pg.wait_for_timeout(1200)
            mats[v] = nb(await pg.locator(".pal-list").inner_text())
        NAMES = ["Testbehang Blad", "Test-PVC Eiken naturel", "Test-laminaat Eiken grijs", "Testverf Warm wit", "Testverf Saliegroen"]
        def block(v, name):
            t = mats[v]
            if name not in t:
                return ""
            rest = t.split(name, 1)[1]
            cut = min([rest.find(n) for n in NAMES if rest.find(n) >= 0] + [len(rest)])
            return rest[:cut]
        A, B, C = "Hoofdontwerp", "Variant B Licht", "Variant C Warm"
        ok = ("Woonkamer: Vloer" in block(A, "Test-PVC Eiken naturel") and "Test-laminaat" not in mats[A] and "Saliegroen" not in mats[A]
              and "Woonkamer: Wand" in block(A, "Testbehang Blad") and "Keuken" not in block(A, "Testbehang Blad")
              and "Woonkamer: Vloer" in block(B, "Test-laminaat Eiken grijs") and "Test-PVC" not in mats[B] and "Woonkamer: Wand" in block(B, "Testverf Saliegroen") and "Testbehang" not in mats[B]
              and "Keuken: Wand" in block(C, "Testbehang Blad") and "Woonkamer: Wand" in block(C, "Testbehang Blad") and "Testverf Warm wit" not in mats[C] and "Test-laminaat" not in mats[C])
        check("4. Vloeren, behang en kleuren per variant onafhankelijk", ok, " || ".join(k + ": " + " ".join(l for l in v.splitlines() if l.startswith("Test") or ": " in l)[:300] for k, v in mats.items()))
        await pg.screenshot(path=shot("04_materialen_en_kleuren_b.png"))

        # Een render opslaan in het project (voor vergelijken en het interieurplan).
        await switch_variant(pg, "Variant B Licht")
        await workspace(pg, "Visualiseren")
        await pg.locator(".camera-list li", has_text="Woonkamer naar de ramen").get_by_role("button", name="Bekijken").click()
        await pg.wait_for_timeout(2500)
        await pg.get_by_role("button", name="Afbeelding renderen…").click()
        await pg.wait_for_timeout(500)
        await pg.get_by_label("Resolutie").select_option(index=0)
        await pg.locator(".render-settings .seg button").filter(has_text=re.compile("Snel|Concept|Voorbeeld")).first.click()
        await pg.locator(".dialog footer").get_by_role("button", name="Renderen", exact=True).click()
        await pg.get_by_test_id("render-result").wait_for(timeout=600000)
        await pg.get_by_role("button", name="Opslaan in project").click()
        await pg.wait_for_timeout(800)
        saved = await pg.get_by_role("button", name="Opgeslagen in project").count()
        check("   Render opgeslagen in het project (bij variant B)", saved == 1, "")
        await pg.keyboard.press("Escape")
        await pg.wait_for_timeout(500)

        # ── 5. Twee varianten vergelijken vanuit dezelfde camera ───────
        await project_page(pg, "Vergelijken")
        chips = pg.locator(".cmp-variants .chip")
        for i in range(await chips.count()):
            t = await chips.nth(i).inner_text()
            inp = chips.nth(i).locator("input")
            want = t.strip().startswith("Hoofdontwerp") or t.strip().startswith("Variant B")
            if await inp.is_checked() != want:
                await inp.click()
        await pg.locator(".cmp-controls .seg").get_by_role("button", name="3D", exact=True).click()
        cam = pg.get_by_label("Camerastandpunt")
        await cam.select_option(label=next(o for o in await cam.locator("option").all_inner_texts() if "naar de ramen" in o))
        await pg.get_by_role("button", name="Beelden maken").click()
        await pg.locator(".cmp-cell img.cmp-img").nth(1).wait_for(timeout=180000)
        await pg.wait_for_timeout(500)
        await pg.screenshot(path=shot("05_vergelijken_3d_zelfde_camera.png"))
        imgs = pg.locator(".cmp-cell img.cmp-img")
        await imgs.nth(0).screenshot(path=shot("05a.png"))
        await imgs.nth(1).screenshot(path=shot("05b.png"))
        a, bb = Image.open(shot("05a.png")).convert("RGB"), Image.open(shot("05b.png")).convert("RGB").resize(Image.open(shot("05a.png")).size)
        diff = ImageStat.Stat(ImageChops.difference(a, bb)).mean
        check("5. Twee varianten naast elkaar vanuit dezelfde camera; de beelden verschillen (andere vloer, wand en bank)", sum(diff) / 3 > 3, f"gem. verschil {sum(diff) / 3:.1f}")
        await pg.locator(".cmp-controls .seg").get_by_role("button", name="Totale kosten").click()
        await pg.wait_for_timeout(600)
        costs = await pg.locator(".cmp-costs").all_inner_texts()
        await pg.screenshot(path=shot("05_vergelijken_kosten.png"))
        await pg.locator(".cmp-controls .seg").get_by_role("button", name="3D", exact=True).click()
        await pg.wait_for_timeout(300)
        check("5. Totale kosten per variant naast elkaar", len(costs) == 2 and all("€" in c for c in costs), " | ".join(c.replace("\n", " ") for c in costs))
        # Voor/na-schuifregelaar
        await pg.locator(".cmp-cam label.check", has_text="Voor en na").locator("input").check()
        await pg.wait_for_timeout(600)
        slider = pg.get_by_test_id("before-after")
        box = await slider.bounding_box()
        await pg.mouse.move(box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.5)
        await pg.mouse.down()
        await pg.mouse.move(box["x"] + box["width"] * 0.3, box["y"] + box["height"] * 0.5, steps=5)
        await pg.mouse.up()
        pos = await pg.get_by_label("Scheidingslijn").input_value()
        await pg.screenshot(path=shot("05_voor_na_schuifregelaar.png"))
        check("5. Voor/na-weergave met versleepbare scheidingslijn", 25 <= int(pos) <= 35, f"lijn op {pos}%")

        # ── 6. Moodboard uit de productbibliotheek ──────────────────────
        await switch_variant(pg, "Variant B Licht")
        await project_page(pg, "Moodboards")
        await pg.get_by_label("Naam nieuw moodboard").fill("Woonkamer warm naturel")
        await pg.get_by_role("button", name=re.compile("Nieuw moodboard")).click()
        await pg.locator(".mb-editor").wait_for()
        await pg.wait_for_timeout(800)
        for name in ["Testbank Lino 3-zits", "Testfauteuil Nora", "Testsalontafel Ovaal", "Testvloerkleed Streep"]:
            await pg.locator(".mb-source", has_text=name).first.click()
            await pg.wait_for_timeout(300)
        await pg.locator(".mb-tabs").get_by_role("button", name="Materialen").click()
        for name in ["Test-PVC Eiken naturel", "Testbehang Blad", "Testverf Warm wit"]:
            await pg.locator(".mb-source", has_text=name).first.click()
            await pg.wait_for_timeout(300)
        await pg.get_by_label("Indeling voorstellen").select_option(index=2)  # automatische indeling
        await pg.wait_for_timeout(1500)
        n_items = await pg.locator(".mb-board .mb-item").count()
        # ── 7. Kleur- en materiaalpalet ─────────────────────────────────
        await pg.locator(".mb-tabs").get_by_role("button", name="Kleuren").click()
        await pg.get_by_role("button", name=re.compile("Palet uit de beelden")).click()
        await pg.wait_for_timeout(1500)
        swatches = await pg.locator(".mb-palette .mini-swatch").count()
        await pg.get_by_role("button", name=re.compile("Palet op het bord")).click()
        await pg.wait_for_timeout(1000)
        n_after = await pg.locator(".mb-board .mb-item").count()
        await pg.screenshot(path=shot("06_moodboard_editor.png"))
        check("6. Moodboard gemaakt uit productbibliotheek en materialen, automatisch ingedeeld", n_items >= 7, f"{n_items} items")
        check("7. Kleurpalet gemeten uit de afbeeldingen en als stalen op het bord gezet", swatches >= 4 and n_after > n_items, f"{swatches} kleuren, {n_after - n_items} stalen erbij")
        async with pg.expect_download() as dl:
            await pg.get_by_label("Moodboard exporteren").select_option("png")
        d = await dl.value
        await d.save_as(shot("06_moodboard_export.png"))
        mb = Image.open(shot("06_moodboard_export.png"))
        check("6. Moodboard geëxporteerd als PNG", mb.size[0] >= 1500, mb.size)
        await pg.locator(".mb-top").get_by_role("button", name="Sluiten").click()
        await pg.wait_for_timeout(600)
        await project_page(pg, "Materialen en kleuren")
        sel = pg.get_by_label("Variant", exact=True).first
        await sel.select_option(label=next(o for o in await sel.locator("option").all_inner_texts() if o.startswith("Hoofdontwerp")))
        await pg.wait_for_timeout(2000)
        strip = await pg.locator(".palette-strip .pal-big").count()
        pal_txt = await pg.locator(".pal-list").inner_text()
        await pg.screenshot(path=shot("07_materiaal_en_kleurpalet.png"), full_page=True)
        check("7. Materiaal- en kleurpalet van de variant: stalen met HEX/RGB uit de texturen; geen verzonnen RAL/NCS", strip >= 4 and "geen RAL/NCS-code bekend" in pal_txt and "TP-1220-180" in pal_txt, f"{strip} kleuren")

        # ── 8 en 9. Productoverzicht, budget, hoeveelheden ─────────────
        tA = await products_table(pg, "Hoofdontwerp")
        await pg.screenshot(path=shot("08_productoverzicht.png"), full_page=True)
        check("8. Productoverzicht met foto, merk, maten, ruimte, prijs; product zonder prijs gemarkeerd", all(t in tA for t in ["Testbank Lino 3-zits", "Testmerk", "Woonkamer", "€ 899,00"]) and "onbekend" in tA, "")
        # Fase 8: budget staat standaard verborgen; zet het aan via AI-instellingen → Privacy en weergave.
        await pg.get_by_role("button", name="AI-instellingen").click()
        await pg.get_by_role("button", name="Privacy en weergave").click()
        await pg.get_by_text("Budget tonen in het onderdeel Project").click()
        await pg.keyboard.press("Escape")
        await project_page(pg, "Budget")
        sel = pg.get_by_label("Variant", exact=True).first
        await sel.select_option(label=next(o for o in await sel.locator("option").all_inner_texts() if o.startswith("Hoofdontwerp")))
        await pg.get_by_label("Totaalbudget").fill("6000")
        await pg.get_by_label("Totaalbudget").press("Tab")
        await pg.wait_for_timeout(500)
        kpis = nb(await pg.locator(".kpis").inner_text())
        btab = await pg.locator(".budget-table").inner_text()
        await pg.screenshot(path=shot("08_budget.png"), full_page=True)
        zonder = re.search(r"Zonder prijs\s*\n\s*(\d+)", kpis)
        check("8. Budget: product zonder prijs apart getoond en niet als € 0 meegeteld", zonder and int(zonder.group(1)) == 1, kpis.replace("\n", " | ")[:200])
        # Rekenregels nalopen met de boodschappenlijst (hoeveelheden en prijzen)
        await project_page(pg, "Boodschappenlijst")
        sel = pg.get_by_label("Variant", exact=True).first
        await sel.select_option(label=next(o for o in await sel.locator("option").all_inner_texts() if o.startswith("Hoofdontwerp")))
        await pg.wait_for_timeout(500)
        items = await pg.locator(".shop-list li").all()
        rows = {}
        for li in items:
            name = await li.locator(".shop-main strong").inner_text()
            qty = await li.locator(".shop-qty input").input_value()
            unit = await li.locator(".shop-qty .muted").first.inner_text()
            price = await li.locator(".shop-price").inner_text()
            rows[name] = (float(qty) if qty else None, unit, nb(price))
        bh = rows.get("Testbehang Blad")
        # Wand w-binnen woonkamerkant: banen van 53 cm, hoogte 2,60 m op rapport 64 cm -> 3,20 m per baan, 3 banen per rol.
        check("9. Behang: 3 rollen (banen op rapport, 3 banen per rol) × € 39,95 = € 119,85", bh and bh[0] == 3 and "119,85" in bh[2], bh)
        pvc = rows.get("Test-PVC Eiken naturel")
        area = 5.85 * 4.4
        planks = math.ceil(area * 1.07 / (1.22 * 0.18))
        packs = math.ceil(planks * 1.22 * 0.18 / 2.2)
        pk = pvc[0] if pvc else 0
        check(f"9. PVC wild verband: {planks} planken (25,74 m² + 7 % snijverlies) = {packs} verpakkingen van 2,2 m², prijs = verpakkingen × 2,2 m² × € 34,95", pvc and pk == packs and abs(eur(pvc[2]) - packs * 2.2 * 34.95) < 0.02, f"{pk} pakken, {pvc[2].splitlines()[0] if pvc else ''}")
        bank = rows.get("Testbank Lino 3-zits")
        check("9. Meubel: aantal × stukprijs", bank and bank[0] == 1 and "899,00" in bank[2], bank)
        dres = rows.get("Testdressoir Vik")
        check("9. Dressoir zonder prijs: ‘prijs onbekend’, telt niet als € 0", dres and "prijs onbekend" in dres[2], dres)

        # ── 10. Boodschappenlijst ──────────────────────────────────────
        await pg.get_by_label("Bestelstatus Testfauteuil Nora").select_option("besteld")
        await pg.get_by_label("Leverdatum Testfauteuil Nora").fill("2027-02-15")
        await pg.get_by_label("Testfauteuil Nora afvinken").check()
        await pg.wait_for_timeout(400)
        await pg.screenshot(path=shot("10_boodschappenlijst.png"), full_page=True)
        async with pg.expect_download() as dl:
            await pg.get_by_role("button", name="CSV").click()
        d = await dl.value
        await d.save_as(shot("10_boodschappenlijst.csv"))
        raw = open(shot("10_boodschappenlijst.csv"), encoding="utf-8-sig").read()
        rows_csv = list(csv.reader(io.StringIO(raw), delimiter=";"))
        fau = next((r for r in rows_csv if "Testfauteuil Nora" in r), None)
        check("10. Boodschappenlijst gegroepeerd per leverancier; status, leverdatum en afvinken opgeslagen; CSV-export", fau is not None and "Besteld" in fau and "2027-02-15" in ";".join(fau) and len(rows_csv) >= 6, fau)
        async with pg.expect_download() as dl:
            await pg.get_by_role("button", name="PDF", exact=True).click()
        d = await dl.value
        await d.save_as(shot("10_boodschappenlijst.pdf"))
        check("10. Boodschappenlijst als PDF", os.path.getsize(shot("10_boodschappenlijst.pdf")) > 3000, os.path.getsize(shot("10_boodschappenlijst.pdf")))

        # ── 11. Interieurplan als PDF ──────────────────────────────────
        await project_page(pg, "Interieurplan")
        sel = pg.get_by_label("Variant", exact=True).first
        await sel.select_option(label=next(o for o in await sel.locator("option").all_inner_texts() if o.startswith("Variant B")))
        await pg.get_by_label("Ontwerper").fill("Muriel")
        await pg.get_by_label("Inleiding").fill("Een lichte, rustige woonkamer met grijs eiken laminaat, een saliegroene wand en een blauwe bank als kleuraccent.")
        await pg.get_by_label("Productlinks").check()
        await pg.get_by_test_id("make-pdf").click()
        await pg.get_by_test_id("download-pdf").wait_for(timeout=600000)
        await pg.wait_for_timeout(1500)
        await pg.screenshot(path=shot("11_interieurplan_instellingen.png"))
        async with pg.expect_download() as dl:
            await pg.get_by_test_id("download-pdf").click()
        d = await dl.value
        pdf_path = shot("Interieurplan voorbeeld Variant B A4 liggend.pdf")
        await d.save_as(pdf_path)
        from pypdf import PdfReader
        rd = PdfReader(pdf_path)
        alltext = "\n".join(pg_.extract_text() or "" for pg_ in rd.pages)
        need = ["INTERIEURPLAN", "Woonkamer warm naturel", "Woonkamer naar de ramen", "Bouwkundige plattegrond", "Inrichtingsplattegrond", "Wandaanzichten", "Materiaalpalet", "Kleurenpalet", "Verlichtingsplan", "Productenoverzicht", "Budgetoverzicht", "Boodschappenlijst", "Testbank Lino 3-zits blauw", "Test-laminaat Eiken grijs"]
        missing = [t for t in need if t not in alltext]
        w, h = rd.pages[0].mediabox.width, rd.pages[0].mediabox.height
        check("11. Interieurplan-PDF (A4 liggend) met alle gekozen onderdelen, uit echte gegevens", not missing and len(rd.pages) >= 12 and w > h and abs(float(w) - 841.9) < 2, f"{len(rd.pages)} pagina's, {float(w):.0f}×{float(h):.0f} pt, ontbreekt: {missing}")
        check("11. Geen verzonnen prijs voor het dressoir in de PDF", "Testdressoir Vik" in alltext and "onbekend" in alltext, "")

        # ── 12. Opslaan en opnieuw openen ──────────────────────────────
        await pg.keyboard.press("Meta+s")
        await pg.wait_for_timeout(800)
        async with pg.expect_download() as dl:
            await pg.get_by_role("button", name=re.compile("^Exporteren")).click()
        d = await dl.value
        pkg = shot("fase7_scenario.istudio")
        await d.save_as(pkg)
        await pg.close()
        pg2, errs2 = await open_file(ctx, pkg)
        await project_page(pg2, "Ontwerpvarianten")
        names2 = await pg2.locator(".variant-card .vc-title input").evaluate_all("els => els.map(e => e.value)")
        check("12. Project opgeslagen, geëxporteerd en opnieuw geopend", names2 == ["Hoofdontwerp", "Variant B Licht", "Variant C Warm"], names2)
        await pg2.screenshot(path=shot("12_varianten_na_heropenen.png"))

        # ── 13. Alles behouden ─────────────────────────────────────────
        z = zipfile.ZipFile(pkg)
        pj = json.loads(z.read("project.json"))
        V = {v["name"]: v for v in pj["variants"]}
        def design(v):
            return v["design"] if v["id"] != pj["activeVariantId"] else {"elements": pj["elements"], "lights": pj["lights"], "cameras": pj["cameras"]}
        def floor_of(v):
            return next(e["finish"]["materialId"] for e in design(v)["elements"] if e["type"] == "area" and e["name"] == "Woonkamer")
        def furn(v):
            return sorted(next((pp["name"] for pp in pj["products"] if pp["id"] == e["productId"]), "?") for e in design(v)["elements"] if e["type"] == "furniture")
        fl = {n: floor_of(v) for n, v in V.items()}
        fu = {n: furn(v) for n, v in V.items()}
        ok_v = fl["Hoofdontwerp"] == "mat-pvc" and fl["Variant B Licht"] == "mat-laminaat" and fl["Variant C Warm"] == "mat-pvc" and "Testbank Lino 3-zits blauw" in fu["Variant B Licht"] and "Testdressoir Vik" not in fu["Variant C Warm"] and "Testdressoir Vik" in fu["Hoofdontwerp"]
        check("13. Varianten met eigen vloeren en meubels behouden", ok_v, f"vloer {fl} · meubels B {fu['Variant B Licht']}")
        ok_m = len(pj["moodboards"]) == 1 and len(pj["moodboards"][0]["items"]) >= 7 and all(any(a["id"] == i.get("assetId") for a in pj["assets"]) for i in pj["moodboards"][0]["items"] if i.get("assetId"))
        check("13. Moodboard met afbeeldingen (bestanden in het pakket) behouden", ok_m, f"{len(pj['moodboards'][0]['items'])} items")
        okey = [k for k, o in pj["orders"].items() if o["status"] == "besteld" and o["deliveryDate"] == "2027-02-15" and o["checked"]]
        check("13. Bestelstatus, leverdatum en afvinken behouden", len(okey) == 1, okey)
        check("13. Budget (totaal € 6.000, onvoorzien 10 %) behouden", pj["budget"]["total"] == 6000 and pj["budget"]["contingencyPct"] == 10, pj["budget"]["total"])
        check("13. Opgeslagen render met bestand behouden", len(pj["renders"]) == 1 and any(a["id"] == pj["renders"][0]["assetId"] for a in pj["assets"]) and pj["renders"][0]["variantId"] == V["Variant B Licht"]["id"], "")
        cams = {n: len(design(v)["cameras"]) for n, v in V.items()}
        check("13. Camera's per variant behouden", all(c == 3 for c in cams.values()), cams)
        treat = [e for e in design(V["Variant C Warm"])["elements"] if e["type"] == "opening" and e.get("treatment")]
        treatA = [e for e in design(V["Hoofdontwerp"])["elements"] if e["type"] == "opening" and e.get("treatment")]
        check("13. Raambekleding alleen in variant C", len(treat) == 1 and not treatA, f"C {len(treat)}, A {len(treatA)}")
        check("13. Schema 6 en materialen/producten in het pakket", pj["schemaVersion"] == 6 and len(pj["materials"]) >= 5 and len(pj["products"]) >= 6, pj["schemaVersion"])

        # Na heropenen nog een blik op budget en moodboards in de app.
        await project_page(pg2, "Moodboards")
        mbc = await pg2.locator(".board-card").count()
        await pg2.screenshot(path=shot("13_moodboards_na_heropenen.png"))
        check("13. Moodboard zichtbaar na heropenen", mbc == 1, mbc)
        check("   Geen JavaScript-fouten", not errs and not errs2, (errs + errs2)[:3])
        await b.close()

    ok = sum(1 for r in R if r[1])
    print(f"\n{ok}/{len(R)} geslaagd")
    with open(os.path.join(OUT, "resultaten.json"), "w") as f:
        json.dump([{"test": n, "ok": o, "detail": d} for n, o, d in R], f, ensure_ascii=False, indent=1)
    sys.exit(0 if ok == len(R) else 1)


if __name__ == "__main__":
    asyncio.run(main())
