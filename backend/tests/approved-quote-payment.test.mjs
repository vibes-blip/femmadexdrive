import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {reviewedQuotePaymentEligibility} from "../netlify/functions/_quote-payment-eligibility.mjs";

const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
const migration=read("../supabase/migrations/028_prepare_approved_quote_payment.sql");
const completionMigration=read("../supabase/migrations/031_approved_quote_payment_completion.sql");
const workflowMigration=read("../supabase/migrations/033_quote_workflow_idempotency.sql");
const reconciliationMigration=read("../supabase/migrations/034_reconcile_pending_quote_approval.sql");
const paymentHandler=read("../netlify/functions/create-paystack-payment.mjs");
const paymentEligibility=read("../netlify/functions/_quote-payment-eligibility.mjs");
const adminUi=read("../../frontend/src/App.jsx");
const adminApproval=read("../../frontend/src/admin-quote-approval.js");

test("only a matching, approved, unexpired, unpaid quote can normalize awaiting-payment status",()=>{
 assert.match(migration,/order_row\.customer_id <> p_customer_id/);
 assert.match(migration,/order_row\.payment_status <> 'unpaid'/);
 assert.match(migration,/order_row\.status not in \('approved', 'awaiting_payment'\)/);
 assert.match(migration,/quote_row\.status <> 'approved'/);
 assert.match(migration,/quote_row\.approved_price <> order_row\.final_price/);
 assert.match(migration,/quote_row\.expires_at <= now\(\)/);
 assert.match(migration,/set status = 'approved'/);
 assert.match(migration,/grant execute on function public\.prepare_approved_delivery_quote_payment\(uuid, uuid\)\s+to service_role/);
});

test("payment initialization reconciles approved legacy quotes before reserving payment",()=>{
 assert.match(paymentHandler,/prepare_approved_delivery_quote_payment/);
 assert.match(paymentHandler,/quote\.status==="approved"&&\["approved","awaiting_payment"\]\.includes\(orderStatus\)/);
 assert.match(paymentHandler,/reserve_customer_delivery_payment/);
 assert.match(paymentHandler,/reviewedQuotePaymentEligibility\(o,quote\)/);
 assert.match(paymentEligibility,/Operations must approve it before payment/);
 assert.match(paymentHandler,/quoteStatus:quote\.status/);
 assert.match(paymentHandler,/approvedPrice=eligibility\.approvedPrice/);
 assert.match(workflowMigration,/order_row\.quote_customer_response is distinct from 'accepted'/);
 assert.match(workflowMigration,/order_row\.status not in \('approved','awaiting_payment'\)/);
});

const orderForPayment=overrides=>({
 id:"2610e2bd-befd-4afa-87ca-7c8f1aad34bd",
 status:"awaiting_payment",
 final_price:1500,
 payment_status:"unpaid",
 ...overrides
});
const quoteForPayment=overrides=>({
 order_id:"2610e2bd-befd-4afa-87ca-7c8f1aad34bd",
 status:"approved",
 approved_price:1500,
 expires_at:"2027-01-01T00:00:00.000Z",
 ...overrides
});
const fixedNow=Date.parse("2026-11-29T00:00:00.000Z");

test("pending admin review cannot initialize payment even when order says awaiting payment",()=>{
 const result=reviewedQuotePaymentEligibility(orderForPayment(),quoteForPayment({status:"pending_admin_review"}),fixedNow);
 assert.equal(result.eligible,false);
 assert.equal(result.reason,"quote_not_approved");
 assert.match(result.message,/pending admin review/);
});

test("approved unpaid quote in persisted awaiting-payment status is payable at its saved final price",()=>{
 const result=reviewedQuotePaymentEligibility(orderForPayment(),quoteForPayment(),fixedNow);
 assert.deepEqual(result,{eligible:true,approvedPrice:1500});
 assert.match(adminUi,/Object\.prototype\.hasOwnProperty\.call\(selected,"quote_customer_response"\)[\s\S]*?Accept quotation & continue to payment/);
 assert.match(adminUi,/api\("create-paystack-payment",\{orderId:order\.id\},token\)/);
});

test("cancelled, expired, and already-paid deliveries cannot initialize payment",()=>{
 const cases=[
  [orderForPayment({status:"cancelled"}),quoteForPayment(),"cancelled"],
  [orderForPayment({status:"expired"}),quoteForPayment(),"expired"],
  [orderForPayment(),quoteForPayment({status:"expired"}),"expired"],
  [orderForPayment({payment_status:"paid"}),quoteForPayment(),"paid"]
 ];
 for(const [order,quote,reason] of cases){
  const result=reviewedQuotePaymentEligibility(order,quote,fixedNow);
  assert.equal(result.eligible,false);
  assert.equal(result.reason,reason);
 }
});

test("approved price must match the saved final price and cannot be browser supplied",()=>{
 const result=reviewedQuotePaymentEligibility(orderForPayment({final_price:1499}),quoteForPayment(),fixedNow);
 assert.equal(result.eligible,false);
 assert.equal(result.reason,"price_mismatch");
 assert.match(paymentHandler,/p_order_id:o\.id/);
 assert.match(paymentHandler,/eq\("id",b\.orderId\)\.eq\("customer_id",user\.id\)/);
 assert.match(adminApproval,/p_order_id:orderId/);
 assert.match(paymentHandler,/amountDue\+walletCredit[\s\S]*approvedPrice/);
 assert.match(reconciliationMigration,/status in \('pending_admin_review','awaiting_payment'\)/);
});

test("Paystack completion accepts approved quotes and records their successful payment",()=>{
 assert.match(completionMigration,/order_row\.status not in \('awaiting_payment', 'approved'\)/);
 assert.match(completionMigration,/status in \('awaiting_payment', 'approved'\)[\s\S]*payment_status = 'unpaid'/);
 assert.match(completionMigration,/update public\.payments[\s\S]*set status = 'paid'[\s\S]*paid_at = now\(\)/);
 assert.match(completionMigration,/payment_confirmed/);
});

test("admin dashboard distinguishes the reviewed quote price from the order's final price",()=>{
 assert.match(adminUi,/reviewDetails\?\.status==="approved"&&reviewDetails\.approved_price\?money\(reviewDetails\.approved_price\):selected\.final_price\?money\(selected\.final_price\):"Not approved"/);
 assert.match(adminUi,/Quote review/);
 assert.match(adminUi,/from\("payments"\)\.select\("order_id,reference,status,amount,wallet_credit,currency,paystack_status,payment_method,fee,created_at,paid_at"\)/);
 assert.match(adminUi,/admin-payment-records/);
 assert.match(adminUi,/This delivery quote is no longer awaiting review/);
 assert.doesNotMatch(adminUi,/!reviewDetails&&\["price_review","awaiting_payment"\]/);
 assert.doesNotMatch(adminUi,/Save final price/);
});

test("customer delivery history is collapsed by default and retains its expandable records",()=>{
 assert.match(adminUi,/<div className=\{`grid \$\{dispatchType!==\"within-state\"\?/);
 assert.match(adminUi,/deliveriesExpanded,setDeliveriesExpanded\]=useState\(false\)/);
 assert.match(adminUi,/className="customer-deliveries-toggle" aria-expanded=\{deliveriesExpanded\}/);
 assert.match(adminUi,/View My Deliveries/);
 assert.match(adminUi,/customer-deliveries-count/);
 assert.match(adminUi,/aria-hidden=\{!deliveriesExpanded\} inert=\{!deliveriesExpanded\?"":undefined\}/);
 assert.match(adminUi,/Clear Filters/);
 assert.match(adminUi,/aria-expanded=\{isOpen\}/);
 assert.match(adminUi,/setSelected\(isOpen\?null:order\)/);
 assert.match(adminUi,/View details/);
 assert.doesNotMatch(adminUi,/<small>\{order\.pickup_address\} → \{order\.dropoff_address\}<\/small>/);
});
