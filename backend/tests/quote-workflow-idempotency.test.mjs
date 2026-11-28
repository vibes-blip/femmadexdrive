import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
const migration=read("../supabase/migrations/033_quote_workflow_idempotency.sql");
const localQuote=read("../netlify/functions/quote.mjs");
const interstateQuote=read("../netlify/functions/interstate-quote.mjs");
const app=read("../../frontend/src/App.jsx");
const interstateUi=read("../../frontend/src/InterstateBooking.jsx");

test("local and interstate quote requests are idempotent at the database boundary",()=>{
 assert.match(migration,/create unique index if not exists orders_customer_quote_request_uidx/);
 assert.equal((migration.match(/pg_advisory_xact_lock/g)||[]).length,2);
 assert.match(migration,/quote_request_id=p_quote_request_id/);
 assert.match(migration,/idempotentReplay',true/);
 assert.match(localQuote,/create_delivery_quote_with_request_id/);
 assert.match(interstateQuote,/create_interstate_delivery_quote_with_request_id/);
 assert.match(localQuote,/const savedQuote=await savedQuoteResponse\(db,user\.id,quoteRequestId\)/);
 assert.match(interstateQuote,/const savedQuote=await savedInterstateQuoteResponse\(db,user\.id,quoteRequestId\)/);
 assert.match(app,/quoteSubmittingRef\.current=true/);
 assert.match(interstateUi,/quoteSubmittingRef\.current=true/);
 assert.match(localQuote,/if\(idempotentReplay&&couponClaimId\)/);
});

test("pickup date and validated route geometry are committed with each order",()=>{
 assert.match(migration,/requested_pickup_date=p_requested_pickup_date/);
 assert.match(migration,/route_geometry=p_route_geometry/);
 assert.match(localQuote,/p_requested_pickup_date:requestedPickupDate/);
 assert.match(interstateQuote,/p_requested_pickup_date:requestedPickupDate/);
 assert.doesNotMatch(localQuote,/update\(\{requested_pickup_date:/);
 assert.doesNotMatch(interstateQuote,/update\(\{requested_pickup_date:/);
});

test("customer quote decisions are persisted and required before payment",()=>{
 assert.match(migration,/auth\.uid\(\) is null/);
 assert.match(migration,/where id=p_order_id and customer_id=auth\.uid\(\)/);
 assert.match(migration,/quote_customer_response=response_value/);
 assert.match(migration,/quote_customer_response is distinct from 'accepted'/);
 assert.match(migration,/new\.final_price is distinct from old\.final_price/);
 assert.match(migration,/new\.quote_customer_response:=null/);
 assert.match(migration,/grant execute on function public\.respond_to_delivery_quote\(uuid,boolean\)\s+to authenticated/);
 assert.match(app,/supabase\.rpc\("respond_to_delivery_quote"/);
 assert.match(app,/Customer quotation decision/);
 assert.match(app,/Accept quotation & continue to payment/);
 assert.match(app,/Reject quotation/);
 assert.match(app,/if\(!d\.idempotentReplay\)await api\("notify"/);
});

test("ORS road geometry follows the same longitude-latitude order as route distance requests",()=>{
 assert.match(localQuote,/coordinates:\[\[pickupLongitude,pickupLatitude\],\[dropoffLongitude,dropoffLatitude\]\]/);
 assert.match(localQuote,/normalizeRouteGeometry\(routeData\.features\?\.\[0\]\?\.geometry\)/);
 assert.match(app,/View road route/);
});

test("admin status reads are race-guarded, deduplicated and verified after decisions",()=>{
 assert.match(app,/generation!==loadGeneration\.current/);
 assert.match(app,/new Map\(\[\.\.\.\(activeResult\.data\|\|\[\]\),\.\.\.history\]\.map\(item=>\[item\.id,item\]\)\)/);
 assert.match(app,/const verifiedOrder=\{\.\.\.selected,\.\.\.orderResult\.data\}/);
 assert.match(app,/verifiedReview\?\.status!=="approved"/);
 assert.match(app,/verifiedReview\?\.status!=="rejected"/);
});
