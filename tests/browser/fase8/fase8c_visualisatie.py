"""Fase 8C browsertest: render → AI-visualisatie (nagebootste fal-dienst) → voor/na → beide opslaan.
TESTINFRASTRUCTUUR: de fal-dienst is nagebootst en geeft de render terug; er gaat niets naar internet."""
import asyncio, json, os, re
from pathlib import Path
from playwright.async_api import async_playwright

HERE = Path(__file__).parent
BASE = os.environ.get("BASE", "http://localhost:4180")
OUT = Path(os.environ.get("OUT", "/tmp/f8c"))
OUT.mkdir(parents=True, exist_ok=True)
FIXTURE = HERE.parent / "testwoning_fase6_ingericht.istudio"

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        pg = await b.new_page(viewport={"width": 1440, "height": 900})
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(BASE)
        await pg.wait_for_timeout(1500)
        await pg.get_by_role("button", name="AI-instellingen").click()
        await pg.get_by_test_id("provider-fal").locator("input[type=password]").fill("fal-test-2222")
        await pg.get_by_test_id("provider-fal").get_by_role("button", name="Opslaan").click()
        await pg.wait_for_timeout(500)
        await pg.get_by_role("button", name="Modellen en kwaliteit").click()
        await pg.get_by_text("FLUX.1 Kontext [pro] (fal)", exact=True).click()
        await pg.keyboard.press("Escape")
        await pg.get_by_role("button", name=re.compile("^Openen")).first.click()
        await pg.wait_for_timeout(300)
        await pg.locator(".dialog input[type=file]").first.set_input_files(str(FIXTURE))
        await pg.wait_for_timeout(3000)
        await pg.get_by_role("button", name="Visualiseren", exact=True).click()
        await pg.locator(".camera-list li", has_text="Woonkamer naar de ramen").get_by_role("button", name="Bekijken").click()
        await pg.wait_for_timeout(3500)
        await pg.get_by_role("button", name="Afbeelding renderen…").click()
        await pg.get_by_label("Resolutie").select_option(index=0)
        await pg.get_by_role("button", name="Concept", exact=True).click()
        await pg.locator(".dialog footer").get_by_role("button", name="Renderen", exact=True).click()
        await pg.get_by_test_id("render-result").wait_for(timeout=600000)
        await pg.get_by_test_id("open-visualise").click()
        await pg.wait_for_timeout(500)
        await pg.screenshot(path=str(OUT / "v01_visualiseren.png"))
        await pg.get_by_text("Professionele interieurfotografie").click()
        await pg.get_by_test_id("visualise-run").click()
        await pg.get_by_test_id("consent-ok").click()
        await pg.get_by_test_id("before-after").wait_for(timeout=60000)
        await pg.wait_for_timeout(800)
        await pg.screenshot(path=str(OUT / "v02_voor_na.png"))
        await pg.get_by_test_id("visualise-save").click()
        await pg.wait_for_timeout(1000)
        await pg.keyboard.press("Escape")
        await pg.wait_for_timeout(500)
        txt = await pg.get_by_test_id("saved-renders").inner_text()
        await pg.screenshot(path=str(OUT / "v03_opgeslagen.png"))
        pj = await pg.evaluate("""async () => { const r = indexedDB.open('interior-studio'); return await new Promise(res => { r.onsuccess = () => { const tx = r.result.transaction('projects'); const g = tx.objectStore('projects').getAll(); g.onsuccess = () => res(g.result.map(p => (p.project || p).renders || [])); }; }); }""")
        log = await (await pg.request.get("http://127.0.0.1:4185/__log")).json() if False else None
        res = {"saved_renders_text": txt, "renders": pj, "errors": errs}
        (OUT / "resultaat_8c_visualisatie.json").write_text(json.dumps(res, indent=2, ensure_ascii=False))
        print(json.dumps({"text": txt, "errors": errs}, ensure_ascii=False))
        await b.close()

asyncio.run(main())
