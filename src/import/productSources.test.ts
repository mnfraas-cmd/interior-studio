import { describe, expect, it } from 'vitest';
import { extractFromHtml, extractMaterialSpecs, extractShopifyProduct, mergeCandidates, parseSpecLine } from './productSources';

describe('universele productherkenning', () => {
  it('leest maten met een expliciete volgorde, ook als de volgorde H × B × D is', () => {
    expect(parseSpecLine('Afmetingen', '74 × 320 × 176 cm (H × B × D)').dims).toEqual({ height: 0.74, width: 3.2, depth: 1.76 });
    expect(parseSpecLine('Afmetingen (b x d x h)', '220 x 95 x 82 cm').dims).toEqual({ width: 2.2, depth: 0.95, height: 0.82 });
    expect(parseSpecLine('Breedte', '320 cm').dims).toEqual({ width: 3.2 });
    expect(parseSpecLine('Zithoogte', '43 cm').dims).toEqual({ seatHeight: 0.43 });
  });

  it('wijst geen maten toe als de volgorde niet vermeld staat', () => {
    const r = parseSpecLine('Afmetingen', '220 x 95 x 82 cm');
    expect(r.dims).toEqual({});
    expect(r.hint).toContain('volgorde niet vermeld');
  });

  it('combineert specificatietabel, Open Graph en model-links, zonder merkregels', () => {
    const html = `<html><head><meta property="og:title" content="Ronde bank"><meta property="og:site_name" content="Een winkel">
      <meta property="product:price:amount" content="1.299,00"><meta property="og:image" content="/img/bank.jpg"></head><body>
      <table><tr><th>Breedte</th><td>250 cm</td></tr><tr><th>Diepte</th><td>110 cm</td></tr><tr><th>Hoogte</th><td>80 cm</td></tr><tr><th>Artikelnummer</th><td>AB-123</td></tr><tr><th>Bekleding</th><td>Velvet, 100% polyester</td></tr></table>
      <model-viewer src="/3d/bank.glb" ios-src="/3d/bank.usdz"></model-viewer>
      <a href="/files/bank-cad.zip">Download 3D-model</a><a href="/files/brochure.zip">Brochure</a>
      <script>var x = "Afmetingen: 1 x 2 x 3 cm"</script></body></html>`;
    const c = extractFromHtml(html, 'https://winkel.example/p/bank');
    expect(c.fields.name).toMatchObject({ value: 'Ronde bank', source: 'Open Graph' });
    expect(c.fields.width).toMatchObject({ value: 2.5, confidence: 'zeker', evidence: 'Breedte: 250 cm' });
    expect(c.fields.depth?.value).toBe(1.1);
    expect(c.fields.height?.value).toBe(0.8);
    expect(c.fields.sku?.value).toBe('AB-123');
    expect(c.fields.materials?.value).toContain('Velvet');
    expect(c.fields.price?.value).toBe(1299);
    expect(c.images).toEqual(['https://winkel.example/img/bank.jpg']);
    expect(c.models.map((m) => m.url)).toEqual(['https://winkel.example/3d/bank.glb', 'https://winkel.example/3d/bank.usdz', 'https://winkel.example/files/bank-cad.zip']);
    expect(c.text).not.toContain('var x');
  });

  it('herkent een Shopify-winkel aan de pagina en leest de openbare productfeed', () => {
    const html = '<html><body><img src="https://winkel.nl/cdn/shop/files/a.png"></body></html>';
    const c = extractFromHtml(html, 'https://winkel.nl/products/ronde-bank?variant=2');
    expect(c.platformFeed).toEqual({ platform: 'shopify', url: 'https://winkel.nl/products/ronde-bank.js' });
    const feed = extractShopifyProduct(
      {
        title: 'Ronde bank velvet',
        vendor: 'Merk',
        price: 234900,
        images: ['//winkel.nl/cdn/shop/files/a.png'],
        variants: [
          { id: 1, title: 'Bruin', sku: 'X-1', barcode: '8714713229505', price: 234900, available: true },
          { id: 2, title: 'Zand', sku: 'X-2', price: 234900, available: false },
        ],
        media: [{ media_type: 'model', sources: [{ url: 'https://cdn.shopify.com/3d/model.glb', format: 'glb' }] }],
        description: '<p>Breedte: 320 cm</p><p>Hoogte: 74 cm</p>',
      },
      'https://winkel.nl/products/ronde-bank?variant=2',
    );
    expect(feed.fields.price?.value).toBe(2349);
    expect(feed.fields.sku?.value).toBe('X-2');
    expect(feed.fields.brand?.confidence).toBe('controleren');
    expect(feed.variants).toHaveLength(2);
    expect(feed.images).toEqual(['https://winkel.nl/cdn/shop/files/a.png']);
    expect(feed.models[0]).toMatchObject({ url: 'https://cdn.shopify.com/3d/model.glb', format: 'glb' });
    expect(feed.fields.width?.value).toBe(3.2);
    const merged = mergeCandidates(c, feed);
    expect(merged.fields.name?.value).toBe('Ronde bank velvet');
  });

  it('leest rolbreedte, rollengte, rapport en verspringing van behang', () => {
    const doc = new DOMParser().parseFromString('<dl><dt>Rolbreedte</dt><dd>52 cm</dd><dt>Rollengte</dt><dd>10 m</dd><dt>Patroonrapport</dt><dd>64 cm</dd><dt>Aanzet</dt><dd>Verspringende aanzet 32 cm</dd></dl>', 'text/html');
    const s = extractMaterialSpecs(doc);
    expect(s.rollWidth?.value).toBe(0.52);
    expect(s.rollLength?.value).toBe(10);
    expect(s.patternRepeat?.value).toBe(0.64);
    expect(s.match?.value).toBe('offset');
    expect(s.offset?.value).toBe(0.32);
  });
});
