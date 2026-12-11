const kilometersPerMile = 1.609344;

const litersPerUnit = {
  L: 1,
  'US gal': 3.785411784,
  'UK gal': 4.54609,
} as const;

export type DistanceUnit = 'km' | 'mi';
export type FuelVolumeUnit = keyof typeof litersPerUnit;
export type FuelEconomyUnit = 'km/L' | 'L/100km' | 'MPG (US)' | 'MPG (UK)';

export interface Units {
  distance: DistanceUnit;
  fuelVolume: FuelVolumeUnit;
  fuelEconomy: FuelEconomyUnit;
}

export function distanceFromKm(value: number, unit: DistanceUnit): number {
  return unit === 'mi' ? value / kilometersPerMile : value;
}

export function distanceToKm(value: number, unit: DistanceUnit): number {
  return unit === 'mi' ? value * kilometersPerMile : value;
}

export function volumeFromLiters(value: number, unit: FuelVolumeUnit): number {
  return value / litersPerUnit[unit];
}

export function volumeToLiters(value: number, unit: FuelVolumeUnit): number {
  return value * litersPerUnit[unit];
}

// Price amounts must use the same currency on both sides.
export function priceFromPerLiter(value: number, unit: FuelVolumeUnit): number {
  return value * litersPerUnit[unit];
}

export function priceToPerLiter(value: number, unit: FuelVolumeUnit): number {
  return value / litersPerUnit[unit];
}

const mpgPerKmPerLiter = {
  'MPG (US)': litersPerUnit['US gal'] / kilometersPerMile,
  'MPG (UK)': litersPerUnit['UK gal'] / kilometersPerMile,
};

function positiveFinite(value: number | undefined): value is number {
  return value !== undefined && value > 0 && Number.isFinite(value);
}

export function economyFromKmPerLiter(value: number | undefined, unit: FuelEconomyUnit): number | undefined {
  if (!positiveFinite(value)) return;
  if (unit === 'km/L') return value;
  const converted = unit === 'L/100km' ? 100 / value : value * mpgPerKmPerLiter[unit];
  return positiveFinite(converted) ? converted : undefined;
}

export function economyToKmPerLiter(value: number | undefined, unit: FuelEconomyUnit): number | undefined {
  if (!positiveFinite(value)) return;
  if (unit === 'km/L') return value;
  const converted = unit === 'L/100km' ? 100 / value : value / mpgPerKmPerLiter[unit];
  return positiveFinite(converted) ? converted : undefined;
}
