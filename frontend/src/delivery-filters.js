const statusCategories=[
 {id:"pending",label:"Pending"},
 {id:"awaiting_payment",label:"Awaiting Payment"},
 {id:"awaiting_admin_review",label:"Awaiting Admin Review"},
 {id:"approved",label:"Approved"},
 {id:"transit",label:"In Transit"},
 {id:"delivered",label:"Delivered"},
 {id:"cancelled",label:"Cancelled"}
];

const transitStatuses=new Set(["accepted","picked_up","on_the_way","at_door","in_transit"]);

export function deliveryStatusCategory(order){
 const status=String(order?.status||"");
 if(status==="cancelled")return "cancelled";
 if(status==="completed"||(status==="delivered"&&order?.journey_type!=="interstate"))return "delivered";
 if(transitStatuses.has(status)||(status==="delivered"&&order?.journey_type==="interstate"))return "transit";
 if(status==="approved")return "approved";
 if(status==="awaiting_payment")return "awaiting_payment";
 if(["pending_admin_review","price_review"].includes(status))return "awaiting_admin_review";
 if(["paid","searching","rejected","expired"].includes(status))return "pending";
 return null;
}

export function deliveryStatusOptions(orders){
 const counts=new Map();
 for(const order of orders){
  const category=deliveryStatusCategory(order);
  if(category)counts.set(category,(counts.get(category)||0)+1);
 }
 return [
  {id:"all",label:"All",count:orders.length},
  ...statusCategories.flatMap(category=>{
   const count=counts.get(category.id)||0;
   return count?[{...category,count}]:[];
  })
 ];
}

function dateBoundary(value,nextDay=false){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
 const [year,month,day]=value.split("-").map(Number);
 const date=new Date(year,month-1,day);
 if(date.getFullYear()!==year||date.getMonth()!==month-1||date.getDate()!==day)return null;
 if(nextDay)date.setDate(date.getDate()+1);
 return date.getTime();
}

export function filterDeliveries(orders,{search="",status="all",startDate="",endDate=""}={}){
 const query=String(search).trim().toLowerCase();
 const start=startDate?dateBoundary(startDate):null;
 const end=endDate?dateBoundary(endDate,true):null;
 if((startDate&&start===null)||(endDate&&end===null)||(start!==null&&end!==null&&start>=end))return [];

 return orders.filter(order=>{
  if(status!=="all"&&deliveryStatusCategory(order)!==status)return false;
  if(query){
   const searchable=[
    order.tracking_number,
    order.reference,
    order.id,
    order.delivery_id,
    order.pickup_address,
    order.dropoff_address,
    order.recipient_name
   ].filter(Boolean).join(" ").toLowerCase();
   if(!searchable.includes(query))return false;
  }
  if(start!==null||end!==null){
   const createdAt=Date.parse(order.created_at);
   if(!Number.isFinite(createdAt)||(start!==null&&createdAt<start)||(end!==null&&createdAt>=end))return false;
  }
  return true;
 });
}

const localDateValue=date=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;

export function deliveryDatePreset(preset,now=new Date()){
 if(preset==="all")return {startDate:"",endDate:""};
 const end=new Date(now.getFullYear(),now.getMonth(),now.getDate());
 const daysBack=preset==="today"?0:preset==="last7"?6:preset==="last30"?29:null;
 if(daysBack===null)return {startDate:"",endDate:""};
 const start=new Date(end);
 start.setDate(start.getDate()-daysBack);
 return {startDate:localDateValue(start),endDate:localDateValue(end)};
}
