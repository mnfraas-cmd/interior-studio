import { parseLength, parsePrice, parseProductHtml } from './productLink';

const page = (head: string, body = '') => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;

describe('productgegevens uit een webshoplink', () => {
  it('leest schema.org Product uit JSON-LD, inclusief maten met eenheid', () => {
    const html = page(`<script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'WebPage', name: 'pagina' },
        {
          '@type': 'Product',
          name: 'Bank Oslo 3-zits',
          brand: { '@type': 'Brand', name: 'Nordform' },
          color: 'Olijf',
          material: 'Bouclé',
          width: { '@type': 'QuantitativeValue', value: 214, unitCode: 'CMT' },
          depth: { '@type': 'QuantitativeValue', value: 92, unitCode: 'CMT' },
          height: { '@type': 'QuantitativeValue', value: 780, unitCode: 'MMT' },
          image: ['/img/oslo-voor.jpg', { url: 'https://cdn.example.com/oslo-zij.jpg' }],
          offers: { '@type': 'Offer', price: '1299.00', priceCurrency: 'EUR' },
        },
      ],
    })}</script>`);
    const d = parseProductHtml(html, 'https://www.example.nl/bank/oslo');
    expect(d).toMatchObject({ name: 'Bank Oslo 3-zits', brand: 'Nordform', color: 'Olijf', material: 'Bouclé', price: 1299, currency: 'EUR', width: 2.14, depth: 0.92, height: 0.78, shop: 'example.nl' });
    expect(d.images).toEqual(['https://www.example.nl/img/oslo-voor.jpg', 'https://cdn.example.com/oslo-zij.jpg']);
  });

  it('valt terug op Open Graph-metatags', () => {
    const html = page(`
      <meta property="og:title" content="Eettafel Rond Eiken">
      <meta property="og:site_name" content="Woonwinkel">
      <meta property="og:image" content="https://img.example.com/tafel.webp">
      <meta property="product:price:amount" content="749,95">
      <meta property="product:price:currency" content="EUR">`);
    const d = parseProductHtml(html, 'https://woonwinkel.nl/tafel');
    expect(d).toMatchObject({ name: 'Eettafel Rond Eiken', shop: 'Woonwinkel', price: 749.95, currency: 'EUR' });
    expect(d.images).toEqual(['https://img.example.com/tafel.webp']);
  });

  it('verzint niets: ontbrekende gegevens blijven leeg', () => {
    const html = page('<title>Bank</title>', '<p>Afmetingen: 220 x 95 x 82 cm. Prijs € 999</p>');
    const d = parseProductHtml(html, 'https://shop.nl/bank');
    expect(d.found).toEqual([]);
    expect(d.width).toBeUndefined();
    expect(d.price).toBeUndefined();
    expect(d.name).toBeUndefined();
  });

  it('accepteert geen maten zonder eenheid', () => {
    expect(parseLength({ value: 80 })).toBeUndefined();
    expect(parseLength('80')).toBeUndefined();
    expect(parseLength('80 cm')).toBe(0.8);
    expect(parseLength({ value: '1.200', unitCode: 'MMT' })).toBe(1.2);
  });

  it('leest prijzen in verschillende notaties', () => {
    expect(parsePrice('1.299,00')).toBe(1299);
    expect(parsePrice('€ 1.299,-')).toBe(1299);
    expect(parsePrice('1299.00')).toBe(1299);
    expect(parsePrice(89.5)).toBe(89.5);
    expect(parsePrice('op aanvraag')).toBeUndefined();
  });
});
