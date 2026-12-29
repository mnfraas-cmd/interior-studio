import asyncio, re
from PIL import Image
from playwright.async_api import async_playwright
import os
C = os.path.dirname(os.path.abspath(__file__)) + "/"
FML = os.path.join(C, "../../src/test/fixtures/plattegrond-begane-grond.fml")
R = []
def check(name, ok, detail=""):
    R.append(ok); print(("OK   " if ok else "FOUT ") + name + ("  " + str(detail) if detail else ""))

async def fill_len(pg, label, value):
    f = pg.get_by_label(label, exact=True)
    await f.fill(value); await f.press("Enter")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width": 1500, "height": 950}, accept_downloads=True)
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("http://localhost:4173/"); await pg.wait_for_timeout(1500)
        await pg.keyboard.press("r")
        box = await pg.locator("main.viewport canvas").bounding_box()
        cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        await pg.mouse.click(cx - 330, cy - 230); await pg.mouse.move(cx + 330, cy + 230, steps=4); await pg.mouse.click(cx + 330, cy + 230)
        await pg.keyboard.press("v"); await pg.keyboard.press("f"); await pg.wait_for_timeout(600)
        await pg.screenshot(path=C + "p5m_plan.png")
        im = Image.open(C + "p5m_plan.png").convert("L")
        dark = [y for y in range(int(box["y"]), int(box["y"] + box["height"])) if im.getpixel((int(cx), y)) < 60]
        top = dark[0] + 4
        await pg.keyboard.press("d")
        await pg.mouse.move(cx - 20, top + 20); await pg.mouse.move(cx, top, steps=5); await pg.mouse.click(cx, top); await pg.wait_for_timeout(300)
        await pg.keyboard.press("v")

        # Fineer als materiaal
        await pg.get_by_role("button", name="Materialen").first.click()
        await pg.get_by_role("button", name="Handmatig", exact=True).click()
        await pg.get_by_label("Materiaalcategorie").select_option("veneer")
        await pg.get_by_role("button", name="Naadloze textuur").first.click()
        await pg.locator("label:has-text('Naadloze textuur uploaden') input[type=file]").first.set_input_files(C + "plank.png")
        await pg.wait_for_timeout(600)
        await pg.get_by_role("tab", name="Gegevens").click(); await pg.get_by_label("Materiaalnaam").fill("Eikenfineer")
        await pg.get_by_role("tab", name="Weergave en maten").click()
        await fill_len(pg, "Textuurbreedte", "120"); await fill_len(pg, "Textuurhoogte", "19")
        await pg.get_by_role("button", name="Opslaan in bibliotheek").click(); await pg.wait_for_timeout(400)

        # Deur selecteren via de lijst en kast rondom de opening ontwerpen
        await pg.get_by_role("button", name="Bouwen").click()
        await pg.get_by_role("button", name=re.compile("Ramen en deuren")).click()
        await pg.get_by_role("button", name=re.compile("^Deur")).first.click(); await pg.wait_for_timeout(300)
        btns = await pg.locator("button", has_text="Kast rondom opening").all_inner_texts()
        print("knoppen:", btns)
        await pg.locator("button", has_text="Kast rondom opening · Ruimte").click()
        await pg.get_by_role("button", name=re.compile("Kast rondom deur of doorgang")).click(); await pg.wait_for_timeout(1500)
        check("maatwerkeditor geopend", await pg.locator(".custom-editor").count() == 1)
        txt = await pg.locator(".ce-header").inner_text()
        print("kop:", txt.replace("\n", " | "))
        await pg.screenshot(path=C + "p5m_editor.png")
        await pg.get_by_role("button", name="Hele wand").click(); await pg.wait_for_timeout(500)
        await pg.get_by_role("button", name="Tot het plafond").click(); await pg.wait_for_timeout(500)
        ok_note = await pg.locator(".ce-props .ok").count()
        warns = await pg.locator(".ce-props .warn-note").all_inner_texts()
        check("geen botsingen met muren, de deur of meubels", ok_note == 1 and not warns, warns)
        # Materiaal voor de fronten en nerf verticaal op één deur
        await pg.get_by_role("tab", name="Materialen").click()
        await pg.get_by_label("Materiaal Fronten").select_option(label="Houtfineer · Eikenfineer")
        await pg.get_by_label("Materiaal Korpus").select_option(label="Houtfineer · Eikenfineer")
        await pg.wait_for_timeout(1200)
        # Onderdeel selecteren in het vooraanzicht: klik op een polygon
        poly = pg.locator(".ce-view:nth-child(2) svg polygon.part").last
        await poly.click(force=True); await pg.wait_for_timeout(300)
        await pg.get_by_role("button", name="Verticaal").click(); await pg.wait_for_timeout(800)
        await pg.screenshot(path=C + "p5m_editor_mat.png")
        await pg.get_by_role("tab", name=re.compile("Onderdelen")).click()
        rows = await pg.locator(".ce-props table tbody tr").count()
        check("onderdelenlijst met regels", rows > 3, rows)
        print("onderdelen:", (await pg.locator(".ce-props table").inner_text())[:400].replace("\n", " | "))
        # Undo/redo in de editor
        await pg.get_by_role("button", name="Ongedaan maken", exact=True).click(); await pg.get_by_role("button", name="Opnieuw", exact=True).click()
        await pg.get_by_role("button", name="Opslaan en tegen de muur plaatsen").click(); await pg.wait_for_timeout(800)
        check("opgeslagen en geplaatst", "geplaatst" in " ".join(await pg.locator(".toast").all_inner_texts()), await pg.locator(".toast").all_inner_texts())
        await pg.keyboard.press("3"); await pg.wait_for_timeout(2000)
        await pg.screenshot(path=C + "p5m_3d.png")

        # Vrije meubelbouw
        await pg.get_by_role("button", name="Producten", exact=True).click()
        await pg.get_by_role("button", name="Maatwerk ontwerpen").click()
        await pg.get_by_role("button", name=re.compile("Vrije meubelbouw")).click(); await pg.wait_for_timeout(800)
        await pg.get_by_label("Naam ontwerp").fill("Bijzettafel")
        await pg.locator(".shape-grid button", has_text="Cilinder").click()
        await pg.locator(".shape-grid button", has_text="Plaat").click()
        await pg.locator(".shape-grid button", has_text="Vrije vorm").click()
        await pg.wait_for_timeout(500)
        items = pg.locator(".part-list button")
        print("onderdelen vrij:", await items.count())
        await items.nth(1).click(); await items.nth(2).click(modifiers=["Shift"])
        await pg.get_by_role("button", name="Groeperen").click()
        await pg.get_by_role("button", name="Kwartslag draaien").click()
        await pg.get_by_role("button", name="Spiegelen (links-rechts)").click()
        await items.nth(0).click()
        await fill_len(pg, "Hoogte onderdeel", "45")
        await pg.wait_for_timeout(800)
        await pg.screenshot(path=C + "p5m_free.png")
        badges = await pg.locator(".part-list .badge").count()
        check("groeperen werkt", badges == 2, badges)
        await pg.get_by_role("button", name="Opslaan in bibliotheek").click(); await pg.wait_for_timeout(500)
        cards = await pg.locator(".product-card").all_inner_texts()
        check("ontwerpen staan in de productbibliotheek", any("Bijzettafel" in c for c in cards) and any("Kast rondom" in c for c in cards), [c.split("\n")[0] for c in cards])

        # Dressoir twee keer plaatsen en één exemplaar apart aanpassen
        await pg.get_by_role("button", name="Maatwerk ontwerpen").click()
        await pg.get_by_role("button", name=re.compile("^Dressoir")).click(); await pg.wait_for_timeout(800)
        await pg.get_by_role("button", name="Opslaan in bibliotheek").click(); await pg.wait_for_timeout(500)
        await pg.keyboard.press("2"); await pg.wait_for_timeout(800)
        card = pg.locator(".product-card", has_text="Dressoir")
        await card.drag_to(pg.locator("main.viewport canvas"), target_position={"x": box["width"] / 2 - 150, "y": box["height"] / 2 + 60})
        await card.drag_to(pg.locator("main.viewport canvas"), target_position={"x": box["width"] / 2 + 150, "y": box["height"] / 2 + 60})
        await pg.wait_for_timeout(500)
        await pg.get_by_role("button", name="Alleen dit exemplaar").click(); await pg.wait_for_timeout(800)
        await pg.get_by_label("Grepen", exact=True).select_option("knob")
        await pg.get_by_role("button", name="Opslaan", exact=True).click(); await pg.wait_for_timeout(600)
        await pg.get_by_role("button", name="Bouwen").click()
        names = await pg.locator(".element-list .name").all_inner_texts()
        print("elementen:", names)
        check("alleen het bewerkte exemplaar kreeg een eigen variant", sum("eigen variant" in n for n in names) == 1 and sum(n == "Dressoir" for n in names) == 1, names)
        await pg.keyboard.press("3"); await pg.wait_for_timeout(1500)
        await pg.screenshot(path=C + "p5m_3d_all.png")
        check("geen paginafouten (maatwerk)", not errs, errs[:3])

        # FML-regressie in een nieuwe, lege omgeving
        pg2 = await (await b.new_context(viewport={"width": 1440, "height": 900})).new_page()
        e2 = []
        pg2.on("pageerror", lambda e: e2.append(str(e)))
        await pg2.goto("http://localhost:4173/"); await pg2.wait_for_timeout(1500)
        await pg2.get_by_role("button", name="Floorplanner importeren").click()
        async with pg2.expect_file_chooser() as fc:
            await pg2.get_by_role("button", name="Bestand kiezen").click()
        await (await fc.value).set_files(FML); await pg2.wait_for_timeout(500)
        await pg2.get_by_role("button", name="Importeren", exact=True).click(); await pg2.wait_for_timeout(1500)
        groups = await pg2.locator(".list-group-header").all_inner_texts()
        flat = " ".join(groups).replace("\n", " ")
        check("FML-import: 39 muren, 8 ruimtes, 25 openingen", "Muren 39" in flat and "Ruimtes 8" in flat and "Ramen en deuren 25" in flat, flat)
        await pg2.get_by_role("button", name="Producten", exact=True).click()
        await pg2.get_by_role("button", name="Producteditor (handmatig)").click()
        await pg2.get_by_role("button", name="Handmatig samenstellen").click()
        await pg2.get_by_label("Productnaam").fill("Bank")
        for l, v in [("Productbreedte", "214,5"), ("Productdiepte", "92"), ("Producthoogte", "78")]:
            await fill_len(pg2, l, v)
        await pg2.get_by_role("tab", name="3D-model").click()
        await pg2.get_by_role("button", name="Vereenvoudigd model maken").click(); await pg2.wait_for_timeout(400)
        await pg2.get_by_role("button", name="Opslaan in bibliotheek").click(); await pg2.wait_for_timeout(400)
        cards = await pg2.locator(".product-card").all_inner_texts()
        check("productbibliotheek werkt (decimale maat 214,5 cm)", any("214,5" in c for c in cards), [c.replace("\n", " ") for c in cards])
        await pg2.keyboard.press("3"); await pg2.wait_for_timeout(1500)
        await pg2.screenshot(path=C + "p5m_fml3d.png")
        check("geen paginafouten (FML)", not e2, e2[:3])
        print(f"\n{sum(R)} van {len(R)} controles geslaagd")
        await b.close()

asyncio.run(main())
