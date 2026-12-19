export interface PaginationParams {
  page: number;
  limit: number;
  skip: number;
  sortBy?: string;
  sortOrder: "asc" | "desc";
}

export function parsePagination(
  query: Record<string, unknown>,
  defaults: { limit?: number; maxLimit?: number; sortBy?: string; sortOrder?: "asc" | "desc" } = {}
): PaginationParams {
  const maxLimit = defaults.maxLimit ?? 100;
  const rawPage = Number(query.page ?? 1);
  const rawLimit = Number(query.limit ?? defaults.limit ?? 20);

  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(Math.floor(rawLimit), maxLimit) : 20;
  const skip = (page - 1) * limit;

  const sortOrder = query.sortOrder === "asc" || query.sortOrder === "desc"
    ? query.sortOrder
    : defaults.sortOrder ?? "desc";

  const sortBy = typeof query.sortBy === "string" && query.sortBy.trim() ? query.sortBy.trim() : defaults.sortBy;

  return { page, limit, skip, sortBy, sortOrder };
}

export function buildPaginationMeta(total: number, page: number, limit: number) {
  return {
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}
