export function formatMoney(
  value: number | string | null | undefined,
  symbol = "₹"
): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return `${symbol}0.00`;
  return `${symbol}${num.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function getStockBadge(qty: number, minThreshold: number) {
  if (qty <= 0) {
    return {
      label: "Out of Stock",
      className: "bg-red-50 text-red-700 border-red-200",
    };
  }
  if (qty <= minThreshold) {
    return {
      label: "Low Stock",
      className: "bg-amber-50 text-amber-700 border-amber-200",
    };
  }
  return {
    label: "In Stock",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
  };
}
