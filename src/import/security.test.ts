// @ts-expect-error -- JavaScript-module zonder typen (draait in Node)
import { checkTarget, isBlockedAddress, isLocalRequest } from '../../server/productProxy.mjs';
import { parseDecimalCandidates, parseLength, parseProductHtml } from './productLink';

describe('webshopproxy: bestemmingen controleren', () => {
  it('blokkeert private, lokale en gereserveerde adressen (IPv4 en IPv6)', () => {
    for (const ip of ['127.0.0.1', '10.0.0.5', '172.16.3.1', '172.31.255.1', '192.168.1.10', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:192.168.0.1', '::ffff:127.0.0.1']) {
      expect(isBlockedAddress(ip)).toBe(true);
    }
    for (const ip of ['93.184.216.34', '172.32.0.1', '2a00:1450:4001::200e']) expect(isBlockedAddress(ip)).toBe(false);
  });

  it('weigert andere protocollen, poorten, inloggegevens en lokale namen', () => {
    for (const u of ['file:///etc/passwd', 'ftp://shop.nl/x', 'http://localhost/x', 'http://intranet.local/', 'http://127.0.0.1/', 'http://[::1]/', 'http://2130706433/', 'http://0x7f.0.0.1/', 'https://shop.nl:8443/', 'https://user:pw@shop.nl/', 'http://192.168.1.1/']) {
      expect(() => checkTarget(u)).toThrow();
    }
    expect(checkTarget('https://www.shop.nl/product?id=1').hostname).toBe('www.shop.nl');
  });

  it('alleen de app zelf mag de proxy gebruiken', () => {
    expect(isLocalRequest({ headers: { host: 'localhost:4321' } })).toBe(true);
    expect(isLocalRequest({ headers: { host: '127.0.0.1:5173', origin: 'http://127.0.0.1:5173', 'sec-fetch-site': 'same-origin' } })).toBe(true);
    expect(isLocalRequest({ headers: { host: 'evil.example' } })).toBe(false);
    expect(isLocalRequest({ headers: { host: 'localhost:4321', origin: 'https://evil.example' } })).toBe(false);
    expect(isLocalRequest({ headers: { host: 'localhost:4321', 'sec-fetch-site': 'cross-site' } })).toBe(false);
  });
});

describe('productmaten: decimale en internationale notaties', () => {
  it('leest decimalen in verschillende notaties', () => {
    expect(parseLength('80,5 cm')).toBe(0.805);
    expect(parseLength('80.5 cm')).toBe(0.805);
    expect(parseLength('1,2 m')).toBe(1.2);
    expect(parseLength('1.25m')).toBe(1.25);
    expect(parseLength('2 140 mm')).toBe(2.14);
    expect(parseLength('1.234,5 mm')).toBe(1.2345);
    expect(parseLength('1,234.5 mm')).toBe(1.2345);
    expect(parseLength({ value: '214,5', unitCode: 'CMT' })).toBe(2.145);
    expect(parseLength({ value: 0.95, unitText: 'm' })).toBe(0.95);
  });

  it('kiest bij drie cijfers achter het scheidingsteken de realistische lezing', () => {
    expect(parseDecimalCandidates('1.200')).toEqual([1.2, 1200]);
    expect(parseLength('1.200 mm')).toBe(1.2); // 1,2 mm is onrealistisch; 1200 mm niet
    expect(parseLength('1,200 m')).toBe(1.2); // 1200 m is onrealistisch
    expect(parseLength('2.140 cm')).toBe(0.0214); // beide lezingen mogelijk: decimaal wint
  });

  it('wijst onrealistische productmaten af in plaats van ze over te nemen', () => {
    const html = `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Kast', width: { value: 120, unitCode: 'MTR' }, height: { value: 0.2, unitCode: 'MMT' }, depth: { value: 45, unitCode: 'CMT' } })}</script>`;
    const d = parseProductHtml(html, 'https://shop.nl/kast');
    expect(d.width).toBeUndefined();
    expect(d.height).toBeUndefined();
    expect(d.depth).toBe(0.45);
    expect(d.rejected!.map((r) => r.field).sort()).toEqual(['height', 'width']);
  });

  it('behandelt externe HTML als data: geen scripts, alleen http(s)-afbeeldingen', () => {
    const html = `<script>window.__hacked = true</script><script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Behang', image: ['javascript:alert(1)', 'data:image/png;base64,AAA', '/img/a.jpg'] })}</script><img src=x onerror="window.__hacked=true">`;
    const d = parseProductHtml(html, 'https://shop.nl/behang');
    expect((window as unknown as { __hacked?: boolean }).__hacked).toBeUndefined();
    expect(d.images).toEqual(['https://shop.nl/img/a.jpg']);
  });
});
