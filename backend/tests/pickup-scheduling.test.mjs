import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {validateRequestedPickupDate} from "../netlify/functions/_pickup-scheduling.mjs";

const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");

test("requested pickup date accepts today and future dates but rejects past or impossible dates",()=>{
 assert.equal(validateRequestedPickupDate("2026-03-08","2026-03-08"),"2026-03-08");
 assert.equal(validateRequestedPickupDate("2026-03-09","2026-03-08"),"2026-03-09");
 assert.equal(validateRequestedPickupDate(undefined,"2026-03-08"),"2026-03-08");
 assert.throws(()=>validateRequestedPickupDate("2026-03-07","2026-03-08"),/cannot be in the past/);
 assert.throws(()=>validateRequestedPickupDate("2026-02-30","2026-02-08"),/valid requested pickup date/);
 assert.throws(()=>validateRequestedPickupDate("08/03/2026","2026-03-08"),/valid requested pickup date/);
});

test("both quote paths persist the requested date separately from actual pickup time",()=>{
 const localQuote=read("../netlify/functions/quote.mjs");
 const interstateQuote=read("../netlify/functions/interstate-quote.mjs");
 const migration=read("../supabase/migrations/032_requested_pickup_date.sql");
 assert.match(localQuote,/requested_pickup_date:requestedPickupDate/);
 assert.match(interstateQuote,/requested_pickup_date:requestedPickupDate/);
 assert.match(migration,/add column if not exists requested_pickup_date date/);
 assert.doesNotMatch(migration,/pickup_at/);
});
