const payableStatuses = new Set(["approved", "awaiting_payment"]);
const terminalStatuses = new Set(["completed", "cancelled"]);
const assignableStatuses = new Set(["paid", "searching"]);
const assignedStatuses = new Set(["accepted", "picked_up", "on_the_way", "at_door"]);

export function canApproveDeliveryQuote(order, review) {
  return order?.status === "pending_admin_review" &&
    order.payment_status === "unpaid" &&
    review?.order_id === order.id &&
    review.status === "pending_admin_review";
}

export function canVerifyDeliveryPayment(order, payment) {
  return payableStatuses.has(order?.status) &&
    order.payment_status === "unpaid" &&
    payment?.order_id === order.id &&
    payment?.status === "pending";
}

export function canAssignDeliveryRider(order) {
  return order?.payment_status === "paid" &&
    !order.rider_id &&
    assignableStatuses.has(order.status);
}

export function canReassignDeliveryRider(order, recipientUnavailable) {
  return order?.payment_status === "paid" &&
    !!order.rider_id &&
    !recipientUnavailable &&
    assignedStatuses.has(order.status);
}

export function canCancelDelivery(order, recipientUnavailable) {
  return !!order &&
    !terminalStatuses.has(order.status) &&
    order.status !== "delivered" &&
    !recipientUnavailable;
}
