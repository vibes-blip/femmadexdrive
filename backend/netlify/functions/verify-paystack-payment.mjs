import {sb,body,json,err,HttpError,userWithProfileRole} from "./_lib.mjs";
import {markPayment,verifyReference} from "./create-paystack-payment.mjs";

const terminalProviderStatuses=new Set(["failed","abandoned","reversed"]);

export default async req=>{
 if(req.method==="OPTIONS")return new Response("",{status:204});
 try{
  const db=sb();
  await userWithProfileRole(req,["admin","supervisor"],db);
  const input=await body(req);
  const orderId=String(input?.orderId||"");
  const reference=String(input?.reference||"");
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)||reference.length<8||reference.length>100){
   throw new HttpError("A valid delivery and payment reference are required.",400);
  }

  const {data:order,error:orderError}=await db.from("orders")
   .select("id,payment_status")
   .eq("id",orderId)
   .maybeSingle();
  if(orderError)throw new HttpError("Could not verify the delivery payment status.",503);
  if(!order)throw new HttpError("Delivery not found.",404);

  const {data:payment,error:paymentError}=await db.from("payments")
   .select("id,order_id,reference,status")
   .eq("order_id",orderId)
   .eq("reference",reference)
   .maybeSingle();
  if(paymentError)throw new HttpError("Could not verify the saved payment reference.",503);
  if(!payment)throw new HttpError("The payment reference does not belong to this delivery.",404);
  if(payment.status!=="pending"){
   return json({verified:payment.status==="paid"&&order.payment_status==="paid",status:payment.status,paymentStatus:order.payment_status});
  }

  let transaction;
  try{
   transaction=await verifyReference(reference);
  }catch(error){
   console.error("Could not verify a pending payment with Paystack",error.message);
   throw new HttpError("Paystack could not verify this payment yet. Refresh and try again shortly.",503);
  }
  if(String(transaction.reference||"")!==reference){
   throw new HttpError("Paystack returned a different payment reference. The delivery remains unchanged.",502);
  }

  const providerStatus=String(transaction.status||"").toLowerCase();
  if(providerStatus==="success"){
   const applied=await markPayment(transaction);
   if(!applied){
    throw new HttpError("Paystack reports success, but the saved amount or delivery state did not match. The delivery was not marked paid; contact support.",409);
   }
  }else if(terminalProviderStatuses.has(providerStatus)){
   await markPayment(transaction);
  }

  const [{data:updatedPayment,error:updatedPaymentError},{data:updatedOrder,error:updatedOrderError}]=await Promise.all([
   db.from("payments").select("status").eq("id",payment.id).single(),
   db.from("orders").select("payment_status").eq("id",orderId).single()
  ]);
  if(updatedPaymentError||updatedOrderError){
   console.error("Paystack verification completed but its saved status could not be read back",{
    paymentError:updatedPaymentError?.message,
    orderError:updatedOrderError?.message
   });
   throw new HttpError("Payment verification completed, but its saved status could not be confirmed. Refresh before retrying.",503);
  }
  const verified=providerStatus==="success"&&updatedPayment.status==="paid"&&updatedOrder.payment_status==="paid";
  return json({verified,status:updatedPayment.status,paymentStatus:updatedOrder.payment_status,providerStatus});
 }catch(error){
  return err(error);
 }
};
