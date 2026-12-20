import { parseUnit, UnitConverter } from './health-units.js';

describe('parseUnit', () => {
  it('maps canonical names and provider aliases', () => {
    expect(parseUnit('km')).toBe('km');
    expect(parseUnit('m')).toBe('meters');
    expect(parseUnit('mile')).toBe('mi');
    expect(parseUnit('lbs')).toBe('lb');
    expect(parseUnit('L')).toBe('liters');
    expect(parseUnit('l')).toBe('liters');
    expect(parseUnit('litre')).toBe('liters');
    expect(parseUnit('Cal')).toBe('kcal');
    expect(parseUnit('cal')).toBe('cal');
    expect(parseUnit('kJ')).toBe('kj');
    expect(parseUnit('km/hr')).toBe('km_per_h');
    expect(parseUnit('mph')).toBe('mi_per_h');
    expect(parseUnit('degF')).toBe('fahrenheit');
    expect(parseUnit('mg/dL')).toBe('mg_dl');
  });

  it('maps Apple mmol units with an embedded molar mass', () => {
    expect(parseUnit('mmol<180.15588000005408>/L')).toBe('mmol_l');
  });

  it('returns null for missing or unknown units', () => {
    expect(parseUnit(null)).toBeNull();
    expect(parseUnit(undefined)).toBeNull();
    expect(parseUnit('   ')).toBeNull();
    expect(parseUnit('banana')).toBeNull();
  });
});

describe('UnitConverter', () => {
  it('converts length exactly', () => {
    expect(UnitConverter.length('1', 'mi', 'meters')).toBe('1609.344');
    expect(UnitConverter.length(1, 'in', 'cm')).toBe('2.54');
    expect(UnitConverter.length('1', 'ft', 'in')).toBe('12');
    expect(UnitConverter.length('1', 'km', 'meters')).toBe('1000');
  });

  it('converts mass exactly', () => {
    expect(UnitConverter.mass('1', 'lb', 'kg')).toBe('0.45359237');
    expect(UnitConverter.mass('1', 'st', 'lb')).toBe('14');
    expect(UnitConverter.mass('1', 'oz', 'g')).toBe('28.349523125');
    expect(UnitConverter.mass('500', 'mg', 'g')).toBe('0.5');
  });

  it('converts volume exactly', () => {
    expect(UnitConverter.volume('1', 'cup_us', 'mL')).toBe('236.5882365');
    expect(UnitConverter.volume('1', 'fl_oz_imp', 'mL')).toBe('28.4130625');
    expect(UnitConverter.volume('1', 'liters', 'mL')).toBe('1000');
  });

  it('converts energy and speed exactly', () => {
    expect(UnitConverter.energy('1', 'kcal', 'kj')).toBe('4.184');
    expect(UnitConverter.energy('1', 'cal', 'j')).toBe('4.184');
    expect(UnitConverter.speed('1', 'm_per_s', 'km_per_h')).toBe('3.6');
    expect(UnitConverter.speed('60', 'mi_per_h', 'km_per_h')).toBe('96.56064');
  });

  it('converts temperature affinely with Decimal precision', () => {
    expect(UnitConverter.temperature('0', 'celsius', 'fahrenheit')).toBe('32');
    expect(UnitConverter.temperature('100', 'celsius', 'fahrenheit')).toBe(
      '212',
    );
    expect(UnitConverter.temperature('32', 'fahrenheit', 'celsius')).toBe('0');
    expect(UnitConverter.temperature('273.15', 'kelvin', 'celsius')).toBe('0');
    expect(UnitConverter.temperature('100', 'fahrenheit', 'celsius')).toBe(
      '37.77777777777777777777777778',
    );
  });

  it('converts blood glucose and rejects cross-quantity conversions', () => {
    expect(UnitConverter.bloodGlucose('1', 'mmol_l', 'mg_dl')).toBe('18.0182');
    expect(UnitConverter.convert('1', 'kg', 'km')).toBeNull();
    expect(UnitConverter.convert('1', 'kg', 'g')).toBe('1000');
  });

  it('converts raw provider units and rejects unknown ones', () => {
    expect(UnitConverter.convertRaw('1', 'lbs', 'kg')).toBe('0.45359237');
    expect(UnitConverter.convertRaw('100', 'Cal', 'kj')).toBe('418.4');
    expect(UnitConverter.convertRaw('1', 'banana', 'kg')).toBeNull();
    expect(UnitConverter.convertRaw('1', 'ml', 'kg')).toBeNull();
  });
});
