import { Prisma } from "@prisma/client";

export type DecimalInput = Prisma.Decimal | string | number;

export function toDecimal(value: DecimalInput): Prisma.Decimal {
  if (value instanceof Prisma.Decimal) {
    return value;
  }
  return new Prisma.Decimal(value);
}

export function roundMoney(value: DecimalInput): Prisma.Decimal {
  return toDecimal(value).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function roundCost(value: DecimalInput): Prisma.Decimal {
  return toDecimal(value).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
}

export function computeLineAmounts(params: {
  quantity: number;
  unitPrice: DecimalInput;
  discount?: DecimalInput;
  taxPercent?: DecimalInput;
}) {
  const qty = toDecimal(params.quantity);
  const price = toDecimal(params.unitPrice);
  const discount = toDecimal(params.discount ?? 0);
  const taxPct = toDecimal(params.taxPercent ?? 0);

  const gross = price.mul(qty);
  const taxable = Prisma.Decimal.max(new Prisma.Decimal(0), gross.sub(discount));
  const taxAmount = roundMoney(taxable.mul(taxPct).div(100));
  const lineTotal = roundMoney(taxable.add(taxAmount));

  return {
    gross: roundMoney(gross),
    discount: roundMoney(discount),
    taxable: roundMoney(taxable),
    taxAmount,
    lineTotal,
  };
}
