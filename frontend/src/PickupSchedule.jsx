import React from "react";

export function nigeriaToday(){
 const parts=new Intl.DateTimeFormat("en-GB",{
  timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit"
 }).formatToParts(new Date());
 const values=Object.fromEntries(parts.map(part=>[part.type,part.value]));
 return `${values.year}-${values.month}-${values.day}`;
}

export function dateAfter(date,days){
 const [year,month,day]=date.split("-").map(Number);
 const next=new Date(Date.UTC(year,month-1,day+days));
 return next.toISOString().slice(0,10);
}

export function formatPickupDate(value){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value||""))return "Not selected";
 const [year,month,day]=value.split("-").map(Number);
 return new Intl.DateTimeFormat(undefined,{timeZone:"UTC",dateStyle:"long"})
  .format(new Date(Date.UTC(year,month-1,day)));
}

export function requestedPickupDate(mode,scheduledDate){
 return mode==="same-day"?nigeriaToday():scheduledDate;
}

export default function PickupSchedule({mode,date,onChange,idPrefix="pickup"}){
 const today=nigeriaToday();
 const minDate=dateAfter(today,1);
 const chooseMode=nextMode=>{
  onChange(nextMode,nextMode==="advance"&&date<minDate?"":date);
 };

 return <fieldset className="pickup-schedule">
  <legend>Requested pickup date</legend>
  <label className={`pickup-schedule-option ${mode==="same-day"?"selected":""}`}>
   <input type="radio" name={`${idPrefix}-schedule`} value="same-day" checked={mode==="same-day"} onChange={()=>chooseMode("same-day")}/>
   <span><b>Same-Day Pickup</b><small>Request pickup today. Dispatch coordinates collection and delivery subject to rider availability, cutoff times, and service-area coverage; same-day delivery is not guaranteed.</small></span>
  </label>
  <label className={`pickup-schedule-option ${mode==="advance"?"selected":""}`}>
   <input type="radio" name={`${idPrefix}-schedule`} value="advance" checked={mode==="advance"} onChange={()=>chooseMode("advance")}/>
   <span><b>Schedule in Advance</b><small>Choose a future date for your requested pickup.</small></span>
  </label>
  {mode==="advance"&&<div className="pickup-schedule-date">
   <label htmlFor={`${idPrefix}-date`}>Preferred pickup date
    <input id={`${idPrefix}-date`} type="date" min={minDate} value={date} required onChange={event=>onChange("advance",event.target.value)}/>
   </label>
   <small>{date?`Selected pickup: ${formatPickupDate(date)}`:"Choose a future date to continue."}</small>
  </div>}
 </fieldset>;
}
