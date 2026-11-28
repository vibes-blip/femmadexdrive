import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {
 classifyRouteFailure,
 inspectRouteProviderError,
 routeFailureMessage,
 routeFailureStatus
} from "../netlify/functions/_openrouteservice-errors.mjs";

const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");

test("OpenRouteService failures distinguish credentials, quota, coordinates, and provider errors",()=>{
 assert.equal(classifyRouteFailure(401),"authentication");
 assert.equal(classifyRouteFailure(403),"authentication");
 assert.equal(classifyRouteFailure(429),"quota");
 assert.equal(classifyRouteFailure(400,"Could not find a routable point"),"invalid_coordinates");
 assert.equal(classifyRouteFailure(422,"Invalid coordinates"),"invalid_coordinates");
 assert.equal(classifyRouteFailure(400,"Invalid request body"),"invalid_request");
 assert.equal(classifyRouteFailure(503),"provider_unavailable");
 assert.equal(classifyRouteFailure(502),"provider_unavailable");
 assert.equal(routeFailureStatus("authentication"),503);
 assert.equal(routeFailureStatus("quota"),503);
 assert.equal(routeFailureStatus("invalid_coordinates"),422);
 assert.equal(routeFailureStatus("provider_unavailable"),503);
 assert.match(routeFailureMessage("authentication"),/contact FemmaDexDrive support/i);
 assert.match(routeFailureMessage("quota"),/try again shortly/i);
 assert.match(routeFailureMessage("invalid_coordinates"),/choose the pickup and destination points again/i);
 assert.match(routeFailureMessage("timeout"),/took too long/i);
});

test("provider diagnostics parse a bounded error body and expose only a safe code",async()=>{
 const body=JSON.stringify({error:{code:2010,message:"Could not find routable point for coordinates 3.4, 6.5"}});
 const details=await inspectRouteProviderError(new Response(body,{status:400}));
 assert.deepEqual(details,{code:"2010",message:"Could not find routable point for coordinates 3.4, 6.5"});
 assert.equal(classifyRouteFailure(400,details.message),"invalid_coordinates");
 const malformed=await inspectRouteProviderError(new Response("not json",{status:502}));
 assert.deepEqual(malformed,{code:null,message:""});
});

test("quote routing reads the server environment and logs no credentials or customer coordinates",()=>{
 const quote=read("../netlify/functions/quote.mjs");
 const server=read("../server.mjs");
 const netlify=read("../../netlify.toml");
 assert.match(quote,/process\.env\.ORS_API_KEY/);
 assert.match(quote,/Authorization":process\.env\.ORS_API_KEY/);
 assert.match(quote,/signal:AbortSignal\.timeout\(12000\)/);
 assert.match(server,/process\.loadEnvFile\(localEnv\)/);
 assert.match(netlify,/VITE_API_BASE_URL = "https:\/\/femmadexdrive\.onrender\.com\/api"/);
 assert.match(quote,/console\.error\("OpenRouteService rejected the route request",\{\s*status:routeResponse\.status,\s*failureCategory,\s*providerCode:providerError\.code\s*\}\)/);
 assert.doesNotMatch(quote,/console\.error\("OpenRouteService rejected the route request"[^;]*providerError\.message/);
 assert.doesNotMatch(quote,/console\.error\("OpenRouteService route request failed"[^;]*(?:pickupLatitude|dropoffLatitude|ORS_API_KEY)/);
});
