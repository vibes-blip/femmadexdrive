import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {
 deliveryDatePreset,
 deliveryStatusCategory,
 deliveryStatusOptions,
 filterDeliveries
} from "../../frontend/src/delivery-filters.js";

const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
const createdAt=(year,month,day,hour=12)=>new Date(year,month-1,day,hour).toISOString();

const orders=[
 {id:"id-pending",tracking_number:"FDD-PENDING",status:"pending_admin_review",journey_type:"local",pickup_address:"Ikeja",dropoff_address:"Lekki",recipient_name:"Ada Okafor",created_at:createdAt(2026,10,30,8)},
 {id:"id-payment",tracking_number:"FDD-PAYMENT",reference:"REF-PAYMENT-27",status:"awaiting_payment",journey_type:"local",pickup_address:"Yaba",dropoff_address:"Surulere",recipient_name:"Bola Bello",created_at:createdAt(2026,10,29)},
 {id:"id-paid",tracking_number:"FDD-PAID",status:"paid",journey_type:"local",pickup_address:"Ikeja",dropoff_address:"Epe",recipient_name:"Bola Bello",created_at:createdAt(2026,10,28)},
 {id:"id-approved",tracking_number:"FDD-APPROVED",status:"approved",journey_type:"local",pickup_address:"Ikeja",dropoff_address:"Victoria Island",recipient_name:"Chika Obi",created_at:createdAt(2026,10,20)},
 {id:"id-transit",tracking_number:"FDD-TRANSIT",status:"on_the_way",journey_type:"local",pickup_address:"Ojota",dropoff_address:"Ikoyi",recipient_name:"Dele Ayo",created_at:createdAt(2026,10,1)},
 {id:"id-station",tracking_number:"FDD-STATION",status:"delivered",journey_type:"interstate",pickup_address:"Abuja",dropoff_address:"Enugu",recipient_name:"Efe James",created_at:createdAt(2026,10,30,22)},
 {id:"id-delivered",tracking_number:"FDD-DELIVERED",status:"completed",journey_type:"local",pickup_address:"Ikeja",dropoff_address:"Agege",recipient_name:"Feyi Bello",created_at:createdAt(2026,9,30)},
 {id:"id-cancelled",tracking_number:"FDD-CANCELLED",status:"cancelled",journey_type:"local",pickup_address:"Ikorodu",dropoff_address:"Epe",recipient_name:"Gani Musa",created_at:createdAt(2026,9,1)}
];

test("delivery statuses map to existing customer-facing categories",()=>{
 assert.equal(deliveryStatusCategory(orders[0]),"awaiting_admin_review");
 assert.equal(deliveryStatusCategory(orders[1]),"awaiting_payment");
 assert.equal(deliveryStatusCategory(orders[2]),"pending");
 assert.equal(deliveryStatusCategory(orders[3]),"approved");
 assert.equal(deliveryStatusCategory(orders[4]),"transit");
 assert.equal(deliveryStatusCategory(orders[5]),"transit");
 assert.equal(deliveryStatusCategory(orders[6]),"delivered");
 assert.equal(deliveryStatusCategory(orders[7]),"cancelled");
 assert.deepEqual(deliveryStatusOptions(orders).map(option=>option.id),[
  "all","pending","awaiting_payment","awaiting_admin_review","approved","transit","delivered","cancelled"
 ]);
 assert.equal(deliveryStatusOptions(orders)[0].count,orders.length);
});

test("delivery search matches tracking, reference, delivery ID, pickup, destination and recipient",()=>{
 assert.deepEqual(filterDeliveries(orders,{search:"FDD-PENDING"}).map(order=>order.id),["id-pending"]);
 assert.deepEqual(filterDeliveries(orders,{search:"REF-PAYMENT-27"}).map(order=>order.id),["id-payment"]);
 assert.deepEqual(filterDeliveries(orders,{search:"id-payment"}).map(order=>order.id),["id-payment"]);
 assert.deepEqual(filterDeliveries(orders,{search:"Lekki"}).map(order=>order.id),["id-pending"]);
 assert.deepEqual(filterDeliveries(orders,{search:"Ada Okafor"}).map(order=>order.id),["id-pending"]);
});

test("status and inclusive booking-date filters combine against created_at",()=>{
 assert.deepEqual(filterDeliveries(orders,{
  status:"transit",
  startDate:"2026-10-30",
  endDate:"2026-10-30"
 }).map(order=>order.id),["id-station"]);
 assert.deepEqual(filterDeliveries(orders,{
  search:"FDD",
  status:"delivered",
  startDate:"2026-09-30",
  endDate:"2026-10-30"
 }).map(order=>order.id),["id-delivered"]);
 assert.deepEqual(filterDeliveries(orders,{
  status:"cancelled",
  startDate:"2026-09-02"
 }),[]);
});

test("quick date ranges use local booking dates and All Time clears the range",()=>{
 const now=new Date(2026,9,30,16,45);
 assert.deepEqual(deliveryDatePreset("today",now),{startDate:"2026-10-30",endDate:"2026-10-30"});
 assert.deepEqual(deliveryDatePreset("last7",now),{startDate:"2026-10-24",endDate:"2026-10-30"});
 assert.deepEqual(deliveryDatePreset("last30",now),{startDate:"2026-10-01",endDate:"2026-10-30"});
 assert.deepEqual(deliveryDatePreset("all",now),{startDate:"",endDate:""});
 assert.deepEqual(filterDeliveries(orders,{startDate:"2026-02-31"}),[]);
});

test("customer delivery panel defaults collapsed and honors reduced motion",()=>{
 const app=read("../../frontend/src/App.jsx");
 const styles=read("../../frontend/src/home.css");
 assert.match(app,/deliveriesExpanded,setDeliveriesExpanded\]=useState\(false\)/);
 assert.match(app,/aria-expanded=\{deliveriesExpanded\} aria-controls="customer-deliveries-content"/);
 assert.match(app,/Search tracking number, delivery ID, addresses or recipient/);
 assert.match(app,/delivery-created-from/);
 assert.match(app,/delivery-created-to/);
 assert.match(app,/const clearDeliveryFilters=\(\)=>\{[\s\S]*?setDeliveryDateQuickFilter\("all"\)/);
 assert.match(app,/No deliveries match your search, status, or booking-date filters/);
 assert.match(styles,/\.customer-deliveries-content\.is-expanded\{grid-template-rows:1fr\}/);
 assert.match(styles,/@media\(max-width:520px\)/);
 assert.match(styles,/\.delivery-date-toolbar\{grid-template-columns:1fr;gap:10px\}/);
 assert.match(styles,/@media\(prefers-reduced-motion:reduce\)/);
});
