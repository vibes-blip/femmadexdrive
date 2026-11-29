const inTransitStatuses = new Set(["accepted", "picked_up", "on_the_way", "at_door", "in_transit"]);
const pendingReviewStatuses = new Set(["pending_admin_review", "price_review"]);

export function getAdminDeliveryId(pathname) {
  const match = String(pathname || "").match(/^\/admin\/deliveries\/([^/]+)\/?$/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

export function parseAdminListFilters(search) {
  const params = new URLSearchParams(search || "");
  return {
    search: params.get("q") || "",
    statusFilter: params.get("status") || "all",
    dateFrom: params.get("from") || "",
    dateTo: params.get("to") || ""
  };
}

export function buildAdminListUrl({ search, statusFilter, dateFrom, dateTo }) {
  const params = new URLSearchParams();
  if (search?.trim()) params.set("q", search.trim());
  if (statusFilter && statusFilter !== "all") params.set("status", statusFilter);
  if (dateFrom) params.set("from", dateFrom);
  if (dateTo) params.set("to", dateTo);
  const query = params.toString();
  return `/admin${query ? `?${query}` : ""}`;
}

export function filterAdminDeliveries(orders, filters) {
  const query = filters.search.trim().toLowerCase();
  const dateBoundary = value => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return null;
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
    return date.getTime();
  };
  const start = filters.dateFrom ? dateBoundary(filters.dateFrom) : null;
  const end = filters.dateTo ? dateBoundary(filters.dateTo) : null;
  if ((filters.dateFrom && start === null) || (filters.dateTo && end === null) ||
      (start !== null && end !== null && start > end)) return [];
  const endExclusive = end === null ? null : new Date(end);
  if (endExclusive) endExclusive.setDate(endExclusive.getDate() + 1);
  return orders.filter(order => {
    const searchable = [order.tracking_number, order.id, order.customer?.full_name]
      .some(value => String(value || "").toLowerCase().includes(query));
    const createdAt = Date.parse(order.created_at);
    const matchesStatus = filters.statusFilter === "all" ||
      (filters.statusFilter === "pending_review" && pendingReviewStatuses.has(order.status)) ||
      (filters.statusFilter === "in_transit_group" && inTransitStatuses.has(order.status)) ||
      order.status === filters.statusFilter;
    const matchesDate = (start === null && endExclusive === null) ||
      (Number.isFinite(createdAt) &&
      (start === null || createdAt >= start) &&
      (endExclusive === null || createdAt < endExclusive.getTime()));
    return (!query || searchable) &&
      matchesStatus &&
      matchesDate;
  });
}
