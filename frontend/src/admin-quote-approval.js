function singleRecord(data) {
 if(Array.isArray(data))return data.length===1?data[0]:null;
 return data&&typeof data==="object"?data:null;
}

function failureMessage(operation,error) {
 const code=error?.code?` (${error.code})`:"";
 return `${operation}${code}: ${error?.message||"Supabase returned no error details."}`;
}

export async function approveQuoteAndVerify({supabase,orderId,price,adminNote}) {
 const {data:rpcData,error:rpcError}=await supabase.rpc("approve_delivery_quote",{
  p_order_id:orderId,
  p_price:price,
  p_admin_note:adminNote||null
 });
 if(rpcError)throw new Error(failureMessage("Quote approval RPC failed",rpcError));

 const rpcOrder=singleRecord(rpcData);
 const rpcPrice=Number(rpcOrder?.final_price);
 if(rpcOrder?.id!==orderId||rpcOrder.status!=="approved"||!Number.isFinite(rpcPrice)||rpcPrice<=0){
  throw new Error("Quote approval returned an unexpected response. Refresh the record and check its saved status before retrying.");
 }

 const [orderResult,reviewResult]=await Promise.all([
  supabase.from("orders").select("*").eq("id",orderId).single(),
  supabase.rpc("get_admin_delivery_quote",{p_order_id:orderId})
 ]);
 if(orderResult.error||reviewResult.error){
  const failures=[];
  if(orderResult.error)failures.push(failureMessage("orders readback failed",orderResult.error));
  if(reviewResult.error)failures.push(failureMessage("quote review readback failed",reviewResult.error));
  throw new Error(`Approval RPC completed, but the saved approval could not be verified (${failures.join("; ")}). Refresh and check the record before retrying.`);
 }

 const order=singleRecord(orderResult.data);
 const review=singleRecord(reviewResult.data);
 const orderPrice=Number(order?.final_price);
 const approvedPrice=Number(review?.approved_price);
 const samePrice=Number.isFinite(orderPrice)&&orderPrice>0&&Number.isFinite(approvedPrice)&&approvedPrice>0&&Math.round(orderPrice*100)===Math.round(approvedPrice*100);
 if(order?.id!==orderId||review?.order_id!==orderId||order.status!=="approved"||review.status!=="approved"||!samePrice){
  throw new Error(`Approval could not be confirmed. Saved order status=${order?.status||"missing"}, quote status=${review?.status||"missing"}, final price=${Number.isFinite(orderPrice)?orderPrice:"missing"}, approved price=${Number.isFinite(approvedPrice)?approvedPrice:"missing"}. Refresh before retrying.`);
 }

 return {order,review};
}
