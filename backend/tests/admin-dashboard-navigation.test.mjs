import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {
  buildAdminListUrl,
  filterAdminDeliveries,
  getAdminDeliveryId,
  parseAdminListFilters
} from "../../frontend/src/admin-navigation.js";
import {
  canApproveDeliveryQuote,
  canAssignDeliveryRider,
  canCancelDelivery,
  canReassignDeliveryRider,
  canVerifyDeliveryPayment
} from "../../frontend/src/admin-workflow.js";

const app = readFileSync(new URL("../../frontend/src/App.jsx", import.meta.url), "utf8");
const dispatch = readFileSync(new URL("../../frontend/src/AdminDispatchControls.jsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../../frontend/src/home.css", import.meta.url), "utf8");
const workflow = readFileSync(new URL("../../frontend/src/admin-workflow.js", import.meta.url), "utf8");
const dispatchMigration = readFileSync(new URL("../supabase/migrations/018_durable_dispatch_and_fast_eta.sql", import.meta.url), "utf8");
const adminControlsMigration = readFileSync(new URL("../supabase/migrations/014_rider_offer_dispatch_and_admin_controls.sql", import.meta.url), "utf8");
const sqlFunction = (source, name) => {
  const start = source.indexOf(`create or replace function public.${name}`);
  assert.notEqual(start, -1, `Expected function ${name} to exist`);
  const end = source.indexOf("$$;", start);
  assert.notEqual(end, -1, `Expected function ${name} to end`);
  return source.slice(start, end);
};

test("admin delivery route supports direct refresh URLs and rejects unrelated paths", () => {
  assert.equal(getAdminDeliveryId("/admin/deliveries/5f8c-id"), "5f8c-id");
  assert.equal(getAdminDeliveryId("/admin/deliveries/"), null);
  assert.equal(getAdminDeliveryId("/admin"), null);
});

test("admin delivery details use a refresh-safe route and preserve list history", () => {
  assert.match(app, /getAdminDeliveryId\(p\)\)return"admin"/);
  assert.match(app, /history\.replaceState\(\{\.\.\.history\.state,adminListScrollY:window\.scrollY\}/);
  assert.match(app, /history\.pushState\(\{adminDeliveryId:order\.id\}/);
  assert.match(app, /addEventListener\("popstate",syncRoute\)/);
  assert.match(app, /← Back to Delivery Records/);
  assert.match(app, /supabase\.from\("orders"\)\.select\(orderFields\)\.eq\("id",detailId\)\.maybeSingle\(\)/);
  assert.match(app, /Approve Quotation/);
  assert.match(app, /AdminDispatchControls supabase=\{supabase\} session=\{session\} profile=\{profile\} orders=\{orders\} riders=\{riders\} selected=\{selected\}/);
  assert.match(dispatch, /dispatch-order-timeline/);
  assert.match(dispatch, /selected[\s\S]*?from\("order_events"\)\.select\("id,order_id,actor_id,event,note,created_at"\)\.eq\("order_id",selected\.id\)/);
  assert.match(styles, /@media\(max-width:760px\)/);
  assert.match(styles, /\.admin-detail-sections\{grid-template-columns:1fr\}/);
});

test("admin list URLs preserve search, status, and creation-date filters", () => {
  const url = buildAdminListUrl({
    search: "FDD-123",
    statusFilter: "delivered",
    dateFrom: "2025-01-01",
    dateTo: "2025-01-31"
  });
  assert.deepEqual(parseAdminListFilters(url.slice(url.indexOf("?"))), {
    search: "FDD-123",
    statusFilter: "delivered",
    dateFrom: "2025-01-01",
    dateTo: "2025-01-31"
  });
});

test("delivery search, status, and booking-date filters combine", () => {
  const orders = [
    { id: "uuid-1", tracking_number: "FDD-123", status: "completed", created_at: "2025-01-15T10:00:00Z", customer: { full_name: "Amina" } },
    { id: "uuid-2", tracking_number: "FDD-456", status: "picked_up", created_at: "2025-01-15T10:00:00Z", customer: { full_name: "Amina" } },
    { id: "uuid-3", tracking_number: "FDD-789", status: "pending_admin_review", created_at: "2024-12-15T10:00:00Z", customer: { full_name: "Bola" } }
  ];
  assert.deepEqual(filterAdminDeliveries(orders, {
    search: "amina",
    statusFilter: "completed",
    dateFrom: "2025-01-01",
    dateTo: "2025-01-31"
  }).map(order => order.id), ["uuid-1"]);
  assert.deepEqual(filterAdminDeliveries(orders, {
    search: "uuid-3",
    statusFilter: "pending_review",
    dateFrom: "",
    dateTo: ""
  }).map(order => order.id), ["uuid-3"]);
  assert.deepEqual(filterAdminDeliveries(orders, {
    search: "",
    statusFilter: "in_transit_group",
    dateFrom: "",
    dateTo: ""
  }).map(order => order.id), ["uuid-2"]);
});

test("quotation and payment actions follow the saved order state and ID", () => {
  const pending = { id: "order-1", status: "pending_admin_review", payment_status: "unpaid" };
  const review = { order_id: "order-1", status: "pending_admin_review" };
  const pendingPayment = { order_id: "order-1", status: "pending" };

  assert.equal(canApproveDeliveryQuote(pending, review), true);
  for (const status of ["approved", "awaiting_payment", "paid", "completed", "cancelled"]) {
    assert.equal(canApproveDeliveryQuote({ ...pending, status }, review), false);
  }
  assert.equal(canApproveDeliveryQuote(pending, { ...review, order_id: "order-2" }), false);
  assert.equal(canApproveDeliveryQuote(pending, { ...review, status: "approved" }), false);

  assert.equal(canVerifyDeliveryPayment({ ...pending, status: "awaiting_payment" }, pendingPayment), true);
  assert.equal(canVerifyDeliveryPayment({ ...pending, status: "approved" }, pendingPayment), true);
  for (const status of ["pending_admin_review", "paid", "completed", "cancelled"]) {
    assert.equal(canVerifyDeliveryPayment({ ...pending, status }, pendingPayment), false);
  }
  assert.equal(canVerifyDeliveryPayment({ ...pending, status: "awaiting_payment", payment_status: "paid" }, pendingPayment), false);
  assert.equal(canVerifyDeliveryPayment({ ...pending, status: "awaiting_payment" }, { ...pendingPayment, order_id: "order-2" }), false);

  const cancelled = { ...pending, status: "cancelled", payment_status: "paid", rider_id: null };
  assert.equal(canAssignDeliveryRider(cancelled), false);
  assert.equal(canReassignDeliveryRider({ ...cancelled, rider_id: "rider-1" }, false), false);
  assert.equal(canCancelDelivery(cancelled, false), false);
  assert.equal(canAssignDeliveryRider({ ...pending, status: "paid", payment_status: "paid" }), true);
  assert.equal(canReassignDeliveryRider({ ...pending, status: "accepted", payment_status: "paid", rider_id: "rider-1" }, false), true);
  assert.equal(canReassignDeliveryRider({ ...pending, status: "accepted", payment_status: "paid", rider_id: "rider-1" }, true), false);
  assert.equal(canCancelDelivery({ ...pending, status: "accepted" }, false), true);
  assert.equal(canCancelDelivery({ ...pending, status: "delivered" }, false), false);

  assert.match(app, /canApproveDeliveryQuote\(selected,reviewDetails\).*admin-approval-form/);
  assert.match(app, /canVerifyDeliveryPayment\(selected,payment\).*Verify payment with Paystack/);
  assert.match(workflow, /payment\?\.order_id === order\.id/);
  assert.match(dispatch, /canAssignDeliveryRider\(selected\)/);
  assert.match(dispatch, /canReassignDeliveryRider\(selected,recipientUnavailable\)/);
  assert.match(dispatch, /canCancelDelivery\(selected,recipientUnavailable\)/);
});

test("admin details keep dispatch actions focused and remove floating overlays", () => {
  assert.match(app, /page!=="admin"&&<CustomerCareChat/);
  assert.match(app, /page!=="admin"&&<VoiceControl/);
  assert.match(app, /detailMode\/>/);
  assert.match(dispatch, /detailMode\?"Operational actions"/);
  assert.match(styles, /\.toast\.toast-admin\{top:92px!important;bottom:auto!important\}/);
  assert.match(styles, /\.admin-dashboard \.admin-payment-records\{border-color:#e8e1f3;background:#fff\}/);
  assert.match(app, /className="admin-route-summary"/);
});

test("dispatch database actions reject cancelled, unpaid, and terminal deliveries", () => {
  const assign = sqlFunction(dispatchMigration, "admin_assign_order");
  const returnToPool = sqlFunction(adminControlsMigration, "return_order_to_rider_pool");
  const cancel = sqlFunction(adminControlsMigration, "admin_cancel_order");

  assert.match(assign, /o\.status in \('paid','searching'\)/);
  assert.match(assign, /o\.payment_status='paid'/);
  assert.match(returnToPool, /old_status not in \('accepted', 'picked_up', 'on_the_way', 'at_door'\)/);
  assert.match(returnToPool, /o\.payment_status = 'paid'/);
  assert.match(cancel, /old_status in \('completed', 'cancelled'\)/);
});
