import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createQuoteHandler} from "../netlify/functions/quote.mjs";
import {nigeriaToday} from "../netlify/functions/_pickup-scheduling.mjs";

const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
const quoteRequestId="d87c2c37-ccf1-4e50-b33e-85fd65cc137a";
const customer={id:"customer-1",email:"customer@example.test"};
const requestBody=()=>({
 pickupAddress:"Pickup, Lagos",
 dropoffAddress:"Destination, Lagos",
 pickupCoordinates:{lat:6.5244,lng:3.3792},
 dropoffCoordinates:{lat:6.6018,lng:3.3515},
 description:"Books",
 recipientName:"Test Recipient",
 packageCategory:"small",
 deliverySpeed:"standard",
 requestedPickupDate:nigeriaToday(),
 quoteRequestId,
 termsVersion:"dispatch-terms-2026-10-12",
 termsAccepted:true
});

function fakeSupabase(options={}){
 const state={orders:[],reviews:new Map(),rpcCalls:0,termsWrites:0};
 const reviewErrors=[...(options.reviewErrors||[])];
 const order={
  id:"order-1",
  tracking_number:"FDD-TEST-1",
  customer_id:customer.id,
  quote_request_id:quoteRequestId,
  journey_type:"local",
  status:"pending_admin_review",
  payment_status:"unpaid",
  final_price:1500,
  distance_meters:1200,
  duration_seconds:600,
  delivery_speed:"standard",
  package_category:"small"
 };
 const review={suggested_price:1500};

 function resultFor(table,action,filters,values){
  if(table==="profiles"&&action==="select")return Promise.resolve({data:{role:"customer"},error:null});
  if(table==="orders"&&action==="select"){
   if(options.lookupError)return Promise.resolve({data:null,error:options.lookupError});
   return Promise.resolve({data:state.orders.find(row=>
    row.customer_id===filters.customer_id&&
    row.quote_request_id===filters.quote_request_id&&
    ["local","same_state"].includes(row.journey_type)
   )||null,error:null});
  }
  if(table==="delivery_quote_reviews"&&action==="select"){
   const error=reviewErrors.shift();
   return Promise.resolve(error
    ?{data:null,error}
    :{data:state.reviews.get(filters.order_id)||null,error:null});
  }
  if(table==="delivery_terms_acceptances"&&action==="insert"){
   state.termsWrites++;
   return Promise.resolve({data:{id:"terms-1"},error:null});
  }
  if(table==="delivery_terms_acceptances"&&action==="update"){
   return Promise.resolve({data:null,error:options.termsLinkError||null});
  }
  return Promise.resolve({data:null,error:null});
 }

 const db={
  from(table){
   let action="select",filters={},values;
   const query={
    select(){return query},
    eq(column,value){filters[column]=value;return query},
    in(column,value){filters[column]=value;return query},
    insert(value){action="insert";values=value;return query},
    update(value){action="update";values=value;return query},
    maybeSingle(){return resultFor(table,action,filters,values)},
    single(){return resultFor(table,action,filters,values)},
    then(resolve,reject){return resultFor(table,action,filters,values).then(resolve,reject)}
   };
   return query;
  },
  async rpc(name,args){
   if(name!=="create_delivery_quote_with_request_id")return{data:null,error:null};
   state.rpcCalls++;
   if(options.rpcThrows&&!options.persistBeforeRpcError)throw options.rpcThrows;
   if(options.rpcError&&!options.persistBeforeRpcError)return{data:null,error:options.rpcError};
   const existing=state.orders.find(row=>row.customer_id===args.p_customer_id&&row.quote_request_id===args.p_quote_request_id);
   if(existing)return{data:{order:existing,idempotentReplay:true},error:null};
   if(options.rpcError&&options.persistBeforeRpcError){
    state.orders.push(order);
    state.reviews.set(order.id,review);
    return{data:null,error:options.rpcError};
   }
   if(options.rpcThrows&&options.persistBeforeRpcError){
    state.orders.push(order);
    state.reviews.set(order.id,review);
    throw options.rpcThrows;
   }
   state.orders.push(order);
   state.reviews.set(order.id,review);
   return{data:{order,idempotentReplay:false},error:null};
  }
 };
 return{db,state};
}

function createHandler(options={}){
 const {db,state}=fakeSupabase(options);
 const routeCalls=[];
 const handler=createQuoteHandler({
  createDb:()=>db,
  authenticate:async()=>customer,
  geocode:async(latitude,longitude)=>({
   address:`Verified ${latitude}, ${longitude}`,
   state:"Lagos",
   countryCode:"ng"
  }),
  fetchRoute:async(url,init)=>{
   routeCalls.push({url,init});
   if(options.routeError)throw options.routeError;
   return new Response(JSON.stringify({
    features:[{
     properties:{summary:{distance:1200,duration:600}},
     geometry:{type:"LineString",coordinates:[[3.3792,6.5244],[3.3515,6.6018]]}
    }]
   }),{status:200,headers:{"Content-Type":"application/json"}});
  }
 });
 return{handler,state,routeCalls};
}

async function submit(handler){
 return handler(new Request("https://api.example.test/api/quote",{
  method:"POST",
  headers:{Authorization:"Bearer test-session","Content-Type":"application/json"},
  body:JSON.stringify(requestBody())
 }));
}

test("customer quote submission saves one order and returns its persisted ID",async()=>{
 process.env.ORS_API_KEY="test-only";
 const {handler,state,routeCalls}=createHandler();
 const response=await submit(handler);
 const result=await response.json();
 assert.equal(response.status,200);
 assert.equal(result.order.id,"order-1");
 assert.equal(result.order.status,"pending_admin_review");
 assert.equal(result.idempotentReplay,false);
 assert.equal(state.orders.length,1);
 assert.equal(state.rpcCalls,1);
 assert.equal(routeCalls.length,1);
});

test("an idempotency lookup failure identifies missing migration 033 and never inserts",async()=>{
 process.env.ORS_API_KEY="test-only";
 const {handler,state}=createHandler({
  lookupError:{code:"PGRST204",status:400,message:"Could not find quote_request_id in the schema cache"}
 });
 const response=await submit(handler);
 const result=await response.json();
 assert.equal(response.status,503);
 assert.match(result.error,/migration 033_quote_workflow_idempotency\.sql/);
 assert.equal(state.rpcCalls,0);
 assert.equal(state.orders.length,0);
 assert.equal(state.termsWrites,0);
});

test("a database permission rejection is actionable and does not fall through to insert",async()=>{
 process.env.ORS_API_KEY="test-only";
 const {handler,state}=createHandler({
  lookupError:{code:"42501",status:403,message:"permission denied"}
 });
 const response=await submit(handler);
 const result=await response.json();
 assert.equal(response.status,503);
 assert.match(result.error,/Database permissions prevented checking/);
 assert.equal(state.rpcCalls,0);
});

test("duplicate submissions with the same request ID return the original order",async()=>{
 process.env.ORS_API_KEY="test-only";
 const {handler,state}=createHandler();
 const first=await submit(handler);
 const second=await submit(handler);
 const firstResult=await first.json();
 const secondResult=await second.json();
 assert.equal(first.status,200);
 assert.equal(second.status,200);
 assert.equal(firstResult.order.id,secondResult.order.id);
 assert.equal(secondResult.idempotentReplay,true);
 assert.equal(state.orders.length,1);
 assert.equal(state.rpcCalls,1);
});

test("existing quotes are returned without creating another terms or order record",async()=>{
 process.env.ORS_API_KEY="test-only";
 const {handler,state}=createHandler();
 const initial=await submit(handler);
 await initial.json();
 state.termsWrites=0;
 const retry=await submit(handler);
 const result=await retry.json();
 assert.equal(retry.status,200);
 assert.equal(result.order.id,"order-1");
 assert.equal(result.idempotentReplay,true);
 assert.equal(state.termsWrites,0);
 assert.equal(state.rpcCalls,1);
});

test("insert permission errors are reported without weakening database security",async()=>{
 process.env.ORS_API_KEY="test-only";
 const {handler,state}=createHandler({
  rpcError:{code:"42501",status:403,message:"permission denied"}
 });
 const response=await submit(handler);
 const result=await response.json();
 assert.equal(response.status,503);
 assert.match(result.error,/Database permissions prevented saving/);
 assert.equal(state.orders.length,0);
});

test("a route provider timeout stops before quote insertion",async()=>{
 process.env.ORS_API_KEY="test-only";
 const timeout=new Error("timed out");
 timeout.name="TimeoutError";
 const {handler,state}=createHandler({routeError:timeout});
 const response=await submit(handler);
 const result=await response.json();
 assert.equal(response.status,504);
 assert.match(result.error,/timed out|try again/i);
 assert.equal(state.rpcCalls,0);
 assert.equal(state.orders.length,0);
});

test("a saved order is recovered after a lost RPC response without a duplicate",async()=>{
 process.env.ORS_API_KEY="test-only";
 const {handler,state}=createHandler({
  rpcError:{code:"08006",status:503,message:"connection lost after commit"},
  persistBeforeRpcError:true
 });
 const response=await submit(handler);
 const result=await response.json();
 assert.equal(response.status,200);
 assert.equal(result.order.id,"order-1");
 assert.equal(result.idempotentReplay,true);
 assert.equal(state.orders.length,1);
 assert.equal(state.rpcCalls,1);
});

test("a thrown database timeout after commit is reconciled by request ID",async()=>{
 process.env.ORS_API_KEY="test-only";
 const timeout=new Error("database response timed out");
 timeout.name="TimeoutError";
 const {handler,state}=createHandler({rpcThrows:timeout,persistBeforeRpcError:true});
 const response=await submit(handler);
 const result=await response.json();
 assert.equal(response.status,200);
 assert.equal(result.order.id,"order-1");
 assert.equal(result.idempotentReplay,true);
 assert.equal(state.orders.length,1);
 assert.equal(state.rpcCalls,1);
});

test("failed post-save confirmation is safely retried through the existing record",async()=>{
 process.env.ORS_API_KEY="test-only";
 const {handler,state}=createHandler({
  reviewErrors:[{code:"08006",status:503,message:"confirmation connection lost"}]
 });
 const failedConfirmation=await submit(handler);
 const failure=await failedConfirmation.json();
 assert.equal(failedConfirmation.status,503);
 assert.match(failure.error,/Quote FDD-TEST-1 was saved/);
 assert.equal(state.orders.length,1);
 const retry=await submit(handler);
 const result=await retry.json();
 assert.equal(retry.status,200);
 assert.equal(result.order.id,"order-1");
 assert.equal(result.idempotentReplay,true);
 assert.equal(state.orders.length,1);
 assert.equal(state.rpcCalls,1);
});

test("admin delivery activity reads the saved orders and includes pending quote states",()=>{
 const app=read("../../frontend/src/App.jsx");
 const schema=read("../supabase/migrations/009_private_unassigned_delivery_locations.sql");
 assert.match(app,/supabase\.from\("orders"\)\.select\(orderFields\)\.not\("status","in","\(completed,cancelled\)"\)/);
 assert.match(app,/supabase\.channel\(`admin-live-\$\{session\.user\.id\}`\)\.on\("postgres_changes",\{event:"\*",schema:"public",table:"orders"\},load\)/);
 assert.match(schema,/create policy orders_select on public\.orders[\s\S]*public\.current_user_role\(\) in \('admin','supervisor'\)/);
 assert.match(app,/awaitingPrice=active\.filter\(order=>\["pending_admin_review","price_review"\]\.includes\(order\.status\)\)/);
});
