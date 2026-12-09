type FuelAmounts = { unitPrice?: number; liters?: number; pumpAmount?: number; amount?: number };

export function fuelDiscount({ unitPrice, liters, pumpAmount, amount }: FuelAmounts) {
  const rounded = (value: number) => Math.round(value * 100) / 100;
  if (pumpAmount === undefined && unitPrice !== undefined && liters !== undefined) {
    pumpAmount = Math.round(unitPrice * liters);
  }
  const difference = pumpAmount !== undefined && amount !== undefined ? pumpAmount - amount : undefined;
  const discount = difference === undefined ? undefined : Math.max(0, difference);
  return {
    pumpAmount,
    discount,
    perLiter: liters && discount !== undefined ? rounded(discount / liters) : undefined,
    effectiveUnitPrice: liters && amount !== undefined ? rounded(amount / liters) : undefined,
    warning: difference !== undefined && difference < 0,
  };
}
