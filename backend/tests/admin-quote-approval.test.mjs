import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {approveQuoteAndVerify} from "../../frontend/src/admin-quote-approval.js";
import {toastType} from "../../frontend/src/toast-type.js";

const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
const migration=read("../supabase/migrations/029_delivery_coupons.sql");
const reconciliationMigration=read("../supabase/migrations/034_reconcile_pending_quote_approval.sql");
const app=read("../../frontend/src/App.jsx");
const approvalSource=read("../../frontend/src/admin-quote-approval.js");
const toastSource=read("../../frontend/src/toast-type.js");

test("operations can approve a valid quote by setting its price in one step",()=>{
 const functionStart=migration.indexOf("create or replace function public.approve_delivery_quote");
 const functionEnd=migration.indexOf("$$;",functionStart);
 const approval=migration.slice(functionStart,functionEnd);
 const priceStart=reconciliationMigration.indexOf("create or replace function public.set_order_price");
 const priceEnd=reconciliationMigration.indexOf("$$;",priceStart);
 const priceUpdate=reconciliationMigration.slice(priceStart,priceEnd);
 assert.match(approval,/current_user_role\(\) not in \('admin','supervisor'\)/);
 assert.match(approval,/quote_row\.status<>'pending_admin_review'/);
 assert.match(approval,/quote_row\.expires_at<=now\(\)/);
 assert.match(approval,/public\.set_order_price\(p_order_id,chargeable_price\)/);
 assert.match(approval,/returns public\.orders/);
 assert.match(approval,/set pre_discount_price=p_price,approved_price=chargeable_price/);
 assert.doesNotMatch(app,/vehicleReviewReason|verifyQuoteVehicle|Save verified vehicle/);
 assert.match(app,/Approve price and send to customer/);
 assert.match(priceUpdate,/for update/i);
 assert.match(priceUpdate,/set approved_price = p_price,\s*status = 'approved',\s*reviewed_by = auth\.uid\(\),\s*reviewed_at = now\(\)/i);
 assert.match(priceUpdate,/set final_price = p_price,\s*status = 'approved'[\s\S]*payment_status = 'unpaid'/i);
 assert.match(priceUpdate,/insert into public\.order_events/);
 assert.match(priceUpdate,/status in \('pending_admin_review','awaiting_payment'\)/);
 assert.match(priceUpdate,/status = 'approved'[\s\S]*payment_status = 'unpaid'/);
 assert.match(approvalSource,/supabase\.rpc\("get_admin_delivery_quote"/);
 assert.match(approvalSource,/supabase\.rpc\("approve_delivery_quote"/);
 assert.match(approvalSource,/order\.status!=="approved"\|\|review\.status!=="approved"/);
 assert.match(approvalSource,/Math\.round\(orderPrice\*100\)===Math\.round\(approvedPrice\*100\)/);
 assert.match(app,/toast\("Price approval and saved customer price verified\."\)/);
 assert.match(app,/if\(approvalInProgress\.current\)return/);
 assert.match(app,/setApprovingQuote\(true\)/);
 assert.match(app,/approvingQuote\?"Saving approval…":"Approve price and send to customer"/);
 assert.match(toastSource,/did not confirm\|was not confirmed/);
});

function approvalFixture({rpcData,orderData,reviewData,approvalError,orderError,reviewError}={}) {
 const calls=[];
 const supabase={
  rpc:async(name,args)=>{
   calls.push({type:"rpc",name,args});
   if(name==="approve_delivery_quote")return{data:rpcData,error:approvalError||null};
   return{data:reviewData,error:reviewError||null};
  },
  from:table=>({
   select:()=>({
    eq:(column,value)=>({
     single:async()=>{
      calls.push({type:"read",table,column,value});
      return{data:orderData,error:orderError||null};
     }
    })
   })
  })
 };
 return{supabase,calls};
}

const approvedRows={
 rpcData:{id:"order-1",status:"approved",final_price:80},
 orderData:{id:"order-1",status:"approved",final_price:80},
 reviewData:[{order_id:"order-1",status:"approved",approved_price:80}]
};

test("one approval request confirms the same saved order and quote",async()=>{
 const {supabase,calls}=approvalFixture(approvedRows);
 const result=await approveQuoteAndVerify({supabase,orderId:"order-1",price:100,adminNote:""});
 assert.equal(calls.filter(call=>call.name==="approve_delivery_quote").length,1);
 assert.equal(calls.find(call=>call.type==="read").value,"order-1");
 assert.deepEqual(result,{order:approvedRows.orderData,review:approvedRows.reviewData[0]});
});

test("an unexpected approval RPC response stops before readback",async()=>{
 const {supabase,calls}=approvalFixture({...approvedRows,rpcData:{unexpected:true}});
 await assert.rejects(approveQuoteAndVerify({supabase,orderId:"order-1",price:100}),/unexpected response/);
 assert.equal(calls.filter(call=>call.type==="read").length,0);
});

test("an approval RPC failure exposes its database code and message",async()=>{
 const {supabase,calls}=approvalFixture({...approvedRows,approvalError:{code:"42501",message:"Operations access required"}});
 await assert.rejects(approveQuoteAndVerify({supabase,orderId:"order-1",price:100}),/42501.*Operations access required/);
 assert.equal(calls.filter(call=>call.type==="read").length,0);
});

test("a failed confirmation containing approved is never styled as success",()=>{
 assert.equal(toastType("The database did not confirm the approved price and status."),"error");
 assert.equal(toastType("Price approval and saved customer price verified."),"success");
});

test("a successful RPC with failed database readback is not reported as approval",async()=>{
 const {supabase}=approvalFixture({...approvedRows,orderError:{code:"PGRST116",message:"No order row"}});
 await assert.rejects(approveQuoteAndVerify({supabase,orderId:"order-1",price:100}),/orders readback failed.*PGRST116.*Refresh/);
});

test("a mismatched saved quote price is rejected",async()=>{
 const rows={...approvedRows,orderData:{...approvedRows.orderData,final_price:80},reviewData:[{...approvedRows.reviewData[0],approved_price:70}]};
 const {supabase}=approvalFixture(rows);
 await assert.rejects(approveQuoteAndVerify({supabase,orderId:"order-1",price:100}),/final price=80, approved price=70/);
});

test("an approved or awaiting-payment delivery exposes secure checkout to its customer",()=>{
 assert.match(app,/selected\.status==="approved"&&[\s\S]*?Continue to Payment/);
 assert.match(app,/selected\.status==="awaiting_payment"&&[\s\S]*?Pay \$\{money\(selected\.final_price\)\} securely/);
 assert.match(app,/setOrders\(rows\);setReturnRecords/);
 assert.match(app,/eq\("customer_id",session\.user\.id\)/);
});

test("customer refresh reads the saved owned order and uses its approved status",()=>{
 assert.match(app,/supabase\.from\("orders"\)\.select\("\*"\)\.eq\("customer_id",session\.user\.id\)\.order\("created_at",\{ascending:false\}\)/);
 assert.match(app,/setSelected\(current=>current\?rows\.find\(order=>order\.id===current\.id\)\|\|null:null\)/);
 assert.match(app,/selected\.status==="approved"&&[\s\S]*?Continue to Payment/);
 assert.match(app,/api\("create-paystack-payment",\{orderId:order\.id\},token\)/);
});
