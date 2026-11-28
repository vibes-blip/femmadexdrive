import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
const handler=read("../netlify/functions/verify-paystack-payment.mjs");
const paymentHandler=read("../netlify/functions/create-paystack-payment.mjs");
const paymentMigration=read("../supabase/migrations/031_approved_quote_payment_completion.sql");
const server=read("../server.mjs");
const app=read("../../frontend/src/App.jsx");

test("admin payment recheck verifies the exact saved payment against Paystack",()=>{
 assert.match(handler,/userWithProfileRole\(req,\["admin","supervisor"\],db\)/);
 assert.match(handler,/\.eq\("order_id",orderId\)[\s\S]*?\.eq\("reference",reference\)/);
 assert.match(handler,/verifyReference\(reference\)/);
 assert.match(handler,/String\(transaction\.reference\|\|""\)!==reference/);
 assert.match(handler,/markPayment\(transaction\)/);
 assert.match(handler,/updatedPayment\.status==="paid"&&updatedOrder\.payment_status==="paid"/);
 assert.match(paymentMigration,/round\(payment_row\.amount \* 100\)::bigint/);
 assert.match(paymentMigration,/order_row\.status not in \('awaiting_payment', 'approved'\)/);
 assert.match(paymentHandler,/verifyReference\(reference\)[\s\S]*?AbortSignal\.timeout\(15000\)/);
 assert.match(server,/verify-paystack-payment/);
});

test("admin UI offers recheck only for pending transactions, not manual payment confirmation",()=>{
 assert.match(app,/payment\.status==="pending"&&<button[\s\S]*?Verify payment with Paystack/);
 assert.match(app,/api\("verify-paystack-payment",\{orderId:selected\.id,reference:payment\.reference\},session\.access_token\)/);
 assert.doesNotMatch(app,/setPaymentStatus\(["']paid/);
});
