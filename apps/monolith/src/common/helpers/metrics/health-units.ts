/**
 * Ported from the-momentum/open-wearables (MIT License).
 * Source: backend/app/utils/units.py
 * Commit: 8211379 (https://github.com/the-momentum/open-wearables/commit/8211379)
 * Copyright (c) 2025 Momentum
 *
 * Adapted for Lucent: StrEnum classes become string unions + const tables; the
 * SeriesType lookup is omitted because Lucent has no series-unit enum; decimal
 * arithmetic uses a small BigInt rational helper with 28-significant-digit
 * round-half-even formatting, matching Python's Decimal default precision.
 */

export type LengthUnit =
  'mm' | 'cm' | 'meters' | 'km' | 'in' | 'ft' | 'yd' | 'mi';
export type MassUnit = 'mcg' | 'mg' | 'g' | 'kg' | 'oz' | 'lb' | 'st';
export type VolumeUnit = 'mL' | 'liters' | 'fl_oz_us' | 'fl_oz_imp' | 'cup_us';
export type EnergyUnit = 'j' | 'cal' | 'kj' | 'kcal';
export type SpeedUnit = 'm_per_s' | 'km_per_h' | 'mi_per_h' | 'ft_per_s';
export type TemperatureUnit = 'celsius' | 'fahrenheit' | 'kelvin';
export type BloodGlucoseUnit = 'mg_dl' | 'mmol_l';

export type Unit =
  | LengthUnit
  | MassUnit
  | VolumeUnit
  | EnergyUnit
  | SpeedUnit
  | TemperatureUnit
  | BloodGlucoseUnit;

export type DecimalInput = string | number;

interface Rational {
  readonly num: bigint;
  readonly den: bigint;
}

interface ScaleTable<T extends string> {
  readonly factors: ReadonlyMap<T, Rational>;
}

const DECIMAL_PRECISION = 28;
const DECIMAL_RADIX = 10;
const DECIMAL_MAX_DIGIT = 9;
const FAHRENHEIT_OFFSET = 32;
const BIGINT_ZERO = 0n;
const BIGINT_ONE = 1n;
const BIGINT_TWO = 2n;
const BIGINT_TEN = 10n;

function parseDecimal(value: string): Rational | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(trimmed);
  if (match == null) return null;
  const [, signText, intPartText = '', fracPart = '', exponentText = '0'] =
    match;
  if (intPartText.length === 0 && fracPart.length === 0) return null;
  const sign = signText === '-' ? -BIGINT_ONE : BIGINT_ONE;
  const digits = `${intPartText}${fracPart}`.replace(/^0+(?=\d)/, '');
  const unscaled = BigInt(digits.length === 0 ? '0' : digits) * sign;
  const exponent = Number.parseInt(exponentText, DECIMAL_RADIX);
  if (!Number.isSafeInteger(exponent)) return null;
  const power = exponent - fracPart.length;
  return power >= 0
    ? { num: unscaled * BIGINT_TEN ** BigInt(power), den: BIGINT_ONE }
    : { num: unscaled, den: BIGINT_TEN ** BigInt(-power) };
}

function rationalFrom(value: DecimalInput): Rational | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    return parseDecimal(String(value));
  }
  return parseDecimal(value);
}

function gcd(a: bigint, b: bigint): bigint {
  let x = a < BIGINT_ZERO ? -a : a;
  let y = b < BIGINT_ZERO ? -b : b;
  while (y !== BIGINT_ZERO) {
    const next = x % y;
    x = y;
    y = next;
  }
  return x === BIGINT_ZERO ? BIGINT_ONE : x;
}

function multiply(a: Rational, b: Rational): Rational {
  const g1 = gcd(a.num, b.den);
  const g2 = gcd(b.num, a.den);
  return {
    num: (a.num / g1) * (b.num / g2),
    den: (a.den / g2) * (b.den / g1),
  };
}

function divide(a: Rational, b: Rational): Rational | null {
  if (b.num === BIGINT_ZERO) return null;
  return multiply(a, { num: b.den, den: b.num });
}

function add(a: Rational, b: Rational): Rational {
  return {
    num: a.num * b.den + b.num * a.den,
    den: a.den * b.den,
  };
}

function subtract(a: Rational, b: Rational): Rational {
  return {
    num: a.num * b.den - b.num * a.den,
    den: a.den * b.den,
  };
}

function fromInteger(value: number): Rational {
  return { num: BigInt(value), den: BIGINT_ONE };
}

function formatRational(value: Rational): string {
  if (value.num === BIGINT_ZERO) return '0';
  const negative = value.num < BIGINT_ZERO;
  const absNum = negative ? -value.num : value.num;
  const sign = negative ? '-' : '';
  const integer = absNum / value.den;
  let remainder = absNum % value.den;
  if (remainder === BIGINT_ZERO) return `${sign}${integer.toString()}`;

  const integerDigits = integer === BIGINT_ZERO ? '' : integer.toString();
  const significantIntegerDigits = integerDigits.replace(/^0+/, '').length;
  if (significantIntegerDigits >= DECIMAL_PRECISION) {
    const drop = significantIntegerDigits - DECIMAL_PRECISION;
    const factor = BIGINT_TEN ** BigInt(drop);
    const divisor = value.den * factor;
    let rounded = absNum / divisor;
    const rem = absNum % divisor;
    const twice = rem * BIGINT_TWO;
    if (
      twice > divisor ||
      (twice === divisor && rounded % BIGINT_TWO === BIGINT_ONE)
    ) {
      rounded += BIGINT_ONE;
    }
    return `${sign}${rounded.toString()}${'0'.repeat(drop)}`;
  }

  let integerText = integerDigits;
  let fraction = '';
  let significant = significantIntegerDigits;
  let started = significant > 0;
  let lastDigit = 0;
  let roundUp = false;

  while (remainder !== BIGINT_ZERO) {
    if (started && significant === DECIMAL_PRECISION) {
      const twice = remainder * BIGINT_TWO;
      roundUp =
        twice > value.den ||
        (twice === value.den && BigInt(lastDigit) % BIGINT_TWO === BIGINT_ONE);
      break;
    }
    remainder *= BIGINT_TEN;
    const digit = Number(remainder / value.den);
    remainder %= value.den;
    fraction += digit.toString();
    if (started || digit !== 0) {
      started = true;
      significant += 1;
      lastDigit = digit;
    }
  }

  if (roundUp) {
    const chars = fraction.split('');
    let index = chars.length - 1;
    while (index >= 0) {
      const current = Number(chars[index] ?? '0');
      if (current < DECIMAL_MAX_DIGIT) {
        chars[index] = (current + 1).toString();
        roundUp = false;
        break;
      }
      chars[index] = '0';
      index -= 1;
    }
    fraction = chars.join('');
    if (roundUp) {
      const nextInteger =
        (integerText.length === 0 ? BIGINT_ZERO : BigInt(integerText)) +
        BIGINT_ONE;
      integerText = nextInteger.toString();
      roundUp = false;
    }
  }

  fraction = fraction.replace(/0+$/, '');
  return fraction.length === 0
    ? `${sign}${integerText.length === 0 ? '0' : integerText}`
    : `${sign}${integerText.length === 0 ? '0' : integerText}.${fraction}`;
}

function scale(
  value: Rational,
  fromUnit: Rational,
  toUnit: Rational,
): Rational | null {
  const numerator = multiply(value, fromUnit);
  return divide(numerator, toUnit);
}

const LENGTH_TO_M: ScaleTable<LengthUnit> = {
  factors: table<LengthUnit>({
    meters: '1',
    mm: '0.001',
    cm: '0.01',
    km: '1000',
    in: '0.0254',
    ft: '0.3048',
    yd: '0.9144',
    mi: '1609.344',
  }),
};

const MASS_TO_G: ScaleTable<MassUnit> = {
  factors: table<MassUnit>({
    g: '1',
    mcg: '0.000001',
    mg: '0.001',
    kg: '1000',
    oz: '28.349523125',
    lb: '453.59237',
    st: '6350.29318',
  }),
};

const VOLUME_TO_ML: ScaleTable<VolumeUnit> = {
  factors: table<VolumeUnit>({
    mL: '1',
    liters: '1000',
    fl_oz_us: '29.5735295625',
    fl_oz_imp: '28.4130625',
    cup_us: '236.5882365',
  }),
};

const ENERGY_TO_J: ScaleTable<EnergyUnit> = {
  factors: table<EnergyUnit>({
    j: '1',
    cal: '4.184',
    kj: '1000',
    kcal: '4184',
  }),
};

const SPEED_TO_M_PER_H: ScaleTable<SpeedUnit> = {
  factors: table<SpeedUnit>({
    m_per_s: '3600',
    km_per_h: '1000',
    mi_per_h: '1609.344',
    ft_per_s: '1097.28',
  }),
};

const BLOOD_GLUCOSE_TO_MG_DL: ScaleTable<BloodGlucoseUnit> = {
  factors: table<BloodGlucoseUnit>({
    mg_dl: '1',
    mmol_l: '18.0182',
  }),
};

function table<T extends string>(
  entries: Readonly<Record<T, string>>,
): ReadonlyMap<T, Rational> {
  const result = new Map<T, Rational>();
  for (const [unit, raw] of Object.entries(entries) as [T, string][]) {
    const parsed = parseDecimal(raw);
    if (parsed != null) {
      result.set(unit, parsed);
    }
  }
  return result;
}

const KELVIN_OFFSET: Rational = parseDecimal('273.15') ?? {
  num: 27315n,
  den: 100n,
};

const UNIT_VALUES: ReadonlySet<string> = new Set<string>([
  ...LENGTH_TO_M.factors.keys(),
  ...MASS_TO_G.factors.keys(),
  ...VOLUME_TO_ML.factors.keys(),
  ...ENERGY_TO_J.factors.keys(),
  ...SPEED_TO_M_PER_H.factors.keys(),
  'celsius',
  'fahrenheit',
  'kelvin',
  ...BLOOD_GLUCOSE_TO_MG_DL.factors.keys(),
]);

const UNIT_ALIASES: ReadonlyMap<string, Unit> = new Map<string, Unit>([
  ['m', 'meters'],
  ['meter', 'meters'],
  ['mile', 'mi'],
  ['lbs', 'lb'],
  ['ml', 'mL'],
  ['L', 'liters'],
  ['l', 'liters'],
  ['liter', 'liters'],
  ['litre', 'liters'],
  ['litres', 'liters'],
  ['J', 'j'],
  ['kJ', 'kj'],
  ['Cal', 'kcal'],
  ['m/s', 'm_per_s'],
  ['km/hr', 'km_per_h'],
  ['km/h', 'km_per_h'],
  ['mi/hr', 'mi_per_h'],
  ['mph', 'mi_per_h'],
  ['ft/s', 'ft_per_s'],
  ['degC', 'celsius'],
  ['°C', 'celsius'],
  ['degF', 'fahrenheit'],
  ['°F', 'fahrenheit'],
  ['K', 'kelvin'],
  ['mg/dL', 'mg_dl'],
]);

const UNITS_BY_NAME: ReadonlyMap<string, Unit> = new Map<string, Unit>([
  ...[...UNIT_VALUES].map((unit): [string, Unit] => [unit, unit as Unit]),
  ...UNIT_ALIASES,
]);

/** Map a provider's unit string to a Unit; null when missing or unknown. */
export function parseUnit(rawUnit: string | null | undefined): Unit | null {
  if (rawUnit == null) return null;
  const trimmed = rawUnit.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.toLowerCase().startsWith('mmol')) return 'mmol_l';
  return UNITS_BY_NAME.get(trimmed) ?? null;
}

function isLength(unit: Unit): unit is LengthUnit {
  return LENGTH_TO_M.factors.has(unit as LengthUnit);
}

function isMass(unit: Unit): unit is MassUnit {
  return MASS_TO_G.factors.has(unit as MassUnit);
}

function isVolume(unit: Unit): unit is VolumeUnit {
  return VOLUME_TO_ML.factors.has(unit as VolumeUnit);
}

function isEnergy(unit: Unit): unit is EnergyUnit {
  return ENERGY_TO_J.factors.has(unit as EnergyUnit);
}

function isSpeed(unit: Unit): unit is SpeedUnit {
  return SPEED_TO_M_PER_H.factors.has(unit as SpeedUnit);
}

function isGlucose(unit: Unit): unit is BloodGlucoseUnit {
  return BLOOD_GLUCOSE_TO_MG_DL.factors.has(unit as BloodGlucoseUnit);
}

function isTemperature(unit: Unit): unit is TemperatureUnit {
  return unit === 'celsius' || unit === 'fahrenheit' || unit === 'kelvin';
}

function convertWithTable<T extends string>(
  value: DecimalInput,
  fromUnit: T,
  toUnit: T,
  tableValue: ScaleTable<T>,
): string | null {
  const parsed = rationalFrom(value);
  if (parsed == null) return null;
  if (fromUnit === toUnit) return formatRational(parsed);
  const fromFactor = tableValue.factors.get(fromUnit);
  const toFactor = tableValue.factors.get(toUnit);
  if (fromFactor == null || toFactor == null) return null;
  const result = scale(parsed, fromFactor, toFactor);
  return result == null ? null : formatRational(result);
}

function convertTemperature(
  value: DecimalInput,
  fromUnit: TemperatureUnit,
  toUnit: TemperatureUnit,
): string | null {
  const parsed = rationalFrom(value);
  if (parsed == null) return null;
  if (fromUnit === toUnit) return formatRational(parsed);
  let celsius: Rational;
  if (fromUnit === 'fahrenheit') {
    celsius = multiply(subtract(parsed, fromInteger(FAHRENHEIT_OFFSET)), {
      num: 5n,
      den: 9n,
    });
  } else if (fromUnit === 'kelvin') {
    celsius = subtract(parsed, KELVIN_OFFSET);
  } else {
    celsius = parsed;
  }
  let result: Rational;
  if (toUnit === 'fahrenheit') {
    result = add(
      multiply(celsius, { num: 9n, den: 5n }),
      fromInteger(FAHRENHEIT_OFFSET),
    );
  } else if (toUnit === 'kelvin') {
    result = add(celsius, KELVIN_OFFSET);
  } else {
    result = celsius;
  }
  return formatRational(result);
}

function convertLength(
  value: DecimalInput,
  fromUnit: LengthUnit,
  toUnit: LengthUnit,
): string | null {
  return convertWithTable(value, fromUnit, toUnit, LENGTH_TO_M);
}

function convertMass(
  value: DecimalInput,
  fromUnit: MassUnit,
  toUnit: MassUnit,
): string | null {
  return convertWithTable(value, fromUnit, toUnit, MASS_TO_G);
}

function convertVolume(
  value: DecimalInput,
  fromUnit: VolumeUnit,
  toUnit: VolumeUnit,
): string | null {
  return convertWithTable(value, fromUnit, toUnit, VOLUME_TO_ML);
}

function convertEnergy(
  value: DecimalInput,
  fromUnit: EnergyUnit,
  toUnit: EnergyUnit,
): string | null {
  return convertWithTable(value, fromUnit, toUnit, ENERGY_TO_J);
}

function convertSpeed(
  value: DecimalInput,
  fromUnit: SpeedUnit,
  toUnit: SpeedUnit,
): string | null {
  return convertWithTable(value, fromUnit, toUnit, SPEED_TO_M_PER_H);
}

function convertBloodGlucose(
  value: DecimalInput,
  fromUnit: BloodGlucoseUnit,
  toUnit: BloodGlucoseUnit,
): string | null {
  return convertWithTable(value, fromUnit, toUnit, BLOOD_GLUCOSE_TO_MG_DL);
}

/** Convert between any two units; null when they measure different quantities. */
function convertAny(
  value: DecimalInput,
  fromUnit: Unit,
  toUnit: Unit,
): string | null {
  if (isLength(fromUnit) && isLength(toUnit)) {
    return convertLength(value, fromUnit, toUnit);
  }
  if (isMass(fromUnit) && isMass(toUnit)) {
    return convertMass(value, fromUnit, toUnit);
  }
  if (isVolume(fromUnit) && isVolume(toUnit)) {
    return convertVolume(value, fromUnit, toUnit);
  }
  if (isEnergy(fromUnit) && isEnergy(toUnit)) {
    return convertEnergy(value, fromUnit, toUnit);
  }
  if (isSpeed(fromUnit) && isSpeed(toUnit)) {
    return convertSpeed(value, fromUnit, toUnit);
  }
  if (isTemperature(fromUnit) && isTemperature(toUnit)) {
    return convertTemperature(value, fromUnit, toUnit);
  }
  if (isGlucose(fromUnit) && isGlucose(toUnit)) {
    return convertBloodGlucose(value, fromUnit, toUnit);
  }
  return null;
}

/** Convert from a provider's unit string; null when unknown or incompatible. */
function convertRawUnit(
  value: DecimalInput,
  rawUnit: string | null | undefined,
  toUnit: Unit,
): string | null {
  const fromUnit = parseUnit(rawUnit);
  return fromUnit == null ? null : convertAny(value, fromUnit, toUnit);
}

/** Convert values between units of one physical quantity. */
export const UnitConverter = {
  length: convertLength,
  mass: convertMass,
  volume: convertVolume,
  energy: convertEnergy,
  speed: convertSpeed,
  bloodGlucose: convertBloodGlucose,
  temperature: convertTemperature,
  convert: convertAny,
  convertRaw: convertRawUnit,
} as const;
