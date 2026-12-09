type FuelAmounts = { unitPrice?: number; liters?: number; listPrice?: number; amount?: number };

export function fuelDiscount({ unitPrice, liters, listPrice, amount }: FuelAmounts) {
  const total = unitPrice !== undefined && liters !== undefined && liters > 0 ? unitPrice * liters : undefined;
  const receiptTotal = total === undefined ? undefined : Math.round(total);
  const mismatch = total !== undefined && amount !== undefined && Math.abs(total - amount) > 1;
  const perLiter = listPrice !== undefined && unitPrice !== undefined && liters !== undefined && liters > 0
    ? listPrice - unitPrice : undefined;
  const discount = perLiter === undefined || liters === undefined ? undefined :
    perLiter <= 0.05 + 1e-10 ? 0 : Math.round(perLiter * liters);
  return { receiptTotal, mismatch, discount, perLiter };
}
