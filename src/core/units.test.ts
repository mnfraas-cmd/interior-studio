import { formatLength, parseLength, snapTo, toUnit } from './units';

describe('eenheden', () => {
  it('rekent meters om naar mm, cm en m', () => {
    expect(toUnit(1.25, 'mm')).toBeCloseTo(1250);
    expect(toUnit(1.25, 'cm')).toBeCloseTo(125);
    expect(toUnit(1.25, 'm')).toBe(1.25);
  });

  it('leest invoer zonder eenheid in de standaardeenheid', () => {
    expect(parseLength('120', 'cm')).toBe(1.2);
    expect(parseLength('2500', 'mm')).toBe(2.5);
    expect(parseLength('2,5', 'm')).toBe(2.5);
  });

  it('leest invoer met expliciete eenheid', () => {
    expect(parseLength('120 cm', 'm')).toBe(1.2);
    expect(parseLength('1,2m', 'mm')).toBe(1.2);
    expect(parseLength('64mm', 'cm')).toBe(0.064);
  });

  it('kent Nederlandse notatie met duizendtalpunt', () => {
    expect(parseLength('1.200 mm', 'cm')).toBe(1.2);
    expect(parseLength('1.234,5', 'mm')).toBe(1.2345);
  });

  it('weigert ongeldige invoer', () => {
    expect(parseLength('', 'cm')).toBeNull();
    expect(parseLength('abc', 'cm')).toBeNull();
    expect(parseLength('12 km', 'cm')).toBeNull();
    expect(parseLength('1.2.3', 'cm')).toBeNull();
  });

  it('toont lengtes zonder drijvende-kommaruis', () => {
    expect(formatLength(0.1 + 0.2, 'cm')).toBe('30 cm');
    expect(formatLength(2.6, 'mm')).toBe('2600 mm');
    expect(formatLength(3.5, 'm')).toBe('3,5 m');
  });

  it('snapt op rasterstappen', () => {
    expect(snapTo(1.234, 0.1)).toBe(1.2);
    expect(snapTo(1.26, 0.25)).toBe(1.25);
    expect(snapTo(-0.07, 0.1)).toBe(-0.1);
  });
});
