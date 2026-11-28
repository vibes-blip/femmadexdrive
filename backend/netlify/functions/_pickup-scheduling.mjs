export function nigeriaToday(now=new Date()){
 const parts=new Intl.DateTimeFormat("en-GB",{
  timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit"
 }).formatToParts(now);
 const values=Object.fromEntries(parts.map(part=>[part.type,part.value]));
 return `${values.year}-${values.month}-${values.day}`;
}

export function validateRequestedPickupDate(value,today=nigeriaToday()){
 const date=value===undefined?today:value;
 if(typeof date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(date)){
  throw new Error("Choose a valid requested pickup date.");
 }
 const parsed=new Date(`${date}T00:00:00.000Z`);
 if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date){
  throw new Error("Choose a valid requested pickup date.");
 }
 if(date<today)throw new Error("Requested pickup date cannot be in the past.");
 return date;
}
