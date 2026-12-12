export const kmPerMile = 1.609344;
export const litersPerGallon = 3.785411784;
const kPaPerPsi = 6.894757293168;

export interface DisplayUnits {
  distance: 'km' | 'mi';
  volume: 'L' | 'US gal';
  economy: 'km/L' | 'L/100km' | 'mpg (US)';
  pressure: 'kPa' | 'psi' | 'bar';
  currency: string;
  rate: number;
  region: 'TW' | 'US' | 'JP' | 'EU';
}

export const taiwanUnits: DisplayUnits = { region: 'TW', distance: 'km', volume: 'L', economy: 'km/L', pressure: 'psi', currency: 'TWD', rate: 1 };

export const unitPresets = {
  TW: taiwanUnits,
  US: { ...taiwanUnits, region: 'US', distance: 'mi', volume: 'US gal', economy: 'mpg (US)', currency: 'USD' },
  JP: { ...taiwanUnits, region: 'JP', pressure: 'kPa', currency: 'JPY' },
  EU: { ...taiwanUnits, region: 'EU', economy: 'L/100km', pressure: 'bar', currency: 'EUR' },
} satisfies Record<DisplayUnits['region'], DisplayUnits>;

export type Measure = 'distance' | 'volume' | 'money' | 'unitPrice' | 'pressure' | 'economy' | 'electricEconomy' | 'electricPrice';

/** Convert decimal inputs using integer arithmetic before the existing numeric record boundary. */
function ratio(value: number, multiplier: number, divisor = 1, places = 9) {
  if (!Number.isFinite(value)) return value;
  const scale = 1_000_000_000_000;
  const scaled = (n: number) => BigInt(n.toFixed(12).replace('.', ''));
  if ([value, multiplier, divisor].some(n => Math.abs(n) >= 1e21)) return value * multiplier / divisor;
  const denominator = scaled(divisor) * BigInt(scale);
  if (!denominator) return value * multiplier / divisor;
  const numerator = scaled(Math.abs(value)) * scaled(multiplier) * 10n ** BigInt(places);
  const fixed = (numerator + denominator / 2n) / denominator;
  return Math.sign(value) * Number(fixed) / 10 ** places;
}

export function displayFormats(units: DisplayUnits, locale: string) {
  const distanceFactor = units.distance === 'mi' ? kmPerMile : 1;
  const volumeFactor = units.volume === 'US gal' ? litersPerGallon : 1;
  const pressureFactor = units.pressure === 'psi' ? kPaPerPsi : units.pressure === 'bar' ? 100 : 1;
  const economyFactor = litersPerGallon / kmPerMile;
  const moneyDigits = units.currency === 'JPY' || units.currency === 'KRW' ? 0 : 2;
  const priceDigits = units.currency === 'TWD' || units.currency === 'JPY' ? 1 : 3;
  const convertDistance = (km: number) => km / distanceFactor;
  const convertVolume = (liters: number) => liters / volumeFactor;
  const convertMoney = (amount: number) => ratio(amount, units.rate);
  const convertEfficiency = (value: number, electric = false) => electric ? value / distanceFactor :
    units.economy === 'L/100km' ? (value > 0 ? 100 / value : 0) :
    units.economy === 'mpg (US)' ? value * economyFactor : value;
  const number = (value: number, digits = 2, minimum = 0) => value.toLocaleString(locale, { maximumFractionDigits: digits, minimumFractionDigits: minimum });
  const amount = (value: number) => number(convertMoney(value), moneyDigits, units.currency === 'USD' ? 2 : 0);
  const money = (value: number) => (units.currency === 'TWD' ? 'NT$' : units.currency) + ' ' + amount(value);
  const efficiencyUnit = (electric = false) => electric ? units.distance + '/kWh' : units.economy;
  const measures = {
    distance: { unit: units.distance, digits: units.distance === 'mi' ? 2 : 3, show: convertDistance, store: (n: number) => ratio(n, distanceFactor) },
    volume: { unit: units.volume, digits: 3, show: convertVolume, store: (n: number) => ratio(n, volumeFactor) },
    money: { unit: units.currency, digits: moneyDigits, show: convertMoney, store: (n: number) => ratio(n, 1, units.rate) },
    unitPrice: { unit: units.currency + '/' + units.volume, digits: priceDigits, show: (n: number) => ratio(n, units.rate * volumeFactor), store: (n: number) => ratio(n, 1, units.rate * volumeFactor) },
    electricPrice: { unit: units.currency + '/kWh', digits: priceDigits, show: convertMoney, store: (n: number) => ratio(n, 1, units.rate) },
    pressure: { unit: units.pressure, digits: 2, show: (n: number) => n / pressureFactor, store: (n: number) => ratio(n, pressureFactor) },
    economy: { unit: units.economy, digits: 2, show: (n: number) => convertEfficiency(n), store: (n: number) => units.economy === 'L/100km' ? (n > 0 ? ratio(100, 1, n) : 0) : units.economy === 'mpg (US)' ? ratio(n, 1, economyFactor) : n },
    electricEconomy: { unit: efficiencyUnit(true), digits: 2, show: (n: number) => convertEfficiency(n, true), store: (n: number) => ratio(n, distanceFactor) },
  };
  return {
    units, money, amount, convertDistance, convertVolume, convertMoney, convertEfficiency, efficiencyUnit, measures,
    road: (km: number, digits = 1) => number(convertDistance(km), digits) + ' ' + units.distance,
    fuelVolume: (liters: number) => number(convertVolume(liters), 3) + ' ' + units.volume,
    perDistance: (twdPerKm?: number) => twdPerKm === undefined ? '—' : units.currency + ' ' + number(ratio(twdPerKm, units.rate * distanceFactor), 3) + '/' + units.distance,
    perFuelVolume: (twdPerLiter: number) => units.currency + ' ' + number(measures.unitPrice.show(twdPerLiter), priceDigits, units.currency === 'USD' ? 3 : 0) + '/' + units.volume,
  };
}

export function pressureKpa(source: string) {
  const match = source.trim().match(/^([0-9]+(?:\.[0-9]+)?)\s*(kPa|psi|bar)$/i);
  if (!match) return undefined;
  const unit = match[2].toLowerCase();
  return ratio(Number(match[1]), unit === 'psi' ? kPaPerPsi : unit === 'bar' ? 100 : 1);
}

export function oilDistanceOptions(region: DisplayUnits['region']) {
  return region === 'US' ? [3000, 5000, 7500, 10000].map(miles => ratio(miles, kmPerMile)) : [5000, 10000];
}
