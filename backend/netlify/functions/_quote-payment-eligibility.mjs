const payableOrderStatuses=new Set(["approved","awaiting_payment"]);

export function reviewedQuotePaymentEligibility(order,quote,now=Date.now()) {
  if(order?.status==="cancelled")return{eligible:false,reason:"cancelled",message:"This delivery has been cancelled and cannot be paid."};
  if(order?.status==="expired"||quote?.status==="expired")return{eligible:false,reason:"expired",message:"This delivery quote has expired. Please request a new quote."};
  if(order?.payment_status==="paid")return{eligible:false,reason:"paid",message:"This delivery has already been paid."};

  const expiresAt=quote?.expires_at?new Date(quote.expires_at).getTime():NaN;
  if(Number.isFinite(expiresAt)&&expiresAt<=now)return{eligible:false,reason:"expired",message:"This delivery quote has expired. Please request a new quote."};
  if(quote?.status!=="approved"){
    const mismatch=order?.status==="awaiting_payment";
    return{
      eligible:false,
      reason:"quote_not_approved",
      message:mismatch
        ?"This delivery is marked awaiting payment, but its saved quote is still pending admin review. Payment remains blocked until Operations approval is confirmed."
        :"This delivery quote is pending admin review. Operations must approve it before payment."
    };
  }
  if(!payableOrderStatuses.has(order?.status))return{eligible:false,reason:"order_status",message:"This approved delivery is not in a payable status."};
  if(order?.payment_status!=="unpaid")return{eligible:false,reason:"payment_status",message:"This delivery is not eligible for payment in its current payment state."};
  if(!Number.isFinite(expiresAt))return{eligible:false,reason:"expiry_missing",message:"The approved delivery quote has no valid expiry. Contact operations."};

  const finalPrice=Number(order?.final_price);
  const approvedPrice=Number(quote?.approved_price);
  if(!Number.isFinite(finalPrice)||finalPrice<=0||!Number.isFinite(approvedPrice)||approvedPrice<=0
    ||Math.round(finalPrice*100)!==Math.round(approvedPrice*100)){
    return{eligible:false,reason:"price_mismatch",message:"The approved quote price does not match the saved delivery price. Contact operations."};
  }

  return{eligible:true,approvedPrice:finalPrice};
}
