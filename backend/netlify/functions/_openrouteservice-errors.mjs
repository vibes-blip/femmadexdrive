const ERROR_BODY_LIMIT=8192;
const PROVIDER_CODE_PATTERN=/^[A-Za-z0-9_.-]{1,40}$/;

async function readLimitedBody(response){
 const reader=response.body?.getReader();
 if(!reader)return "";
 const chunks=[];
 let size=0;
 while(size<ERROR_BODY_LIMIT){
  const {done,value}=await reader.read();
  if(done)break;
  const chunk=value.subarray(0,ERROR_BODY_LIMIT-size);
  chunks.push(chunk);
  size+=chunk.byteLength;
  if(chunk.byteLength<value.byteLength||size===ERROR_BODY_LIMIT){
   void reader.cancel().catch(()=>{});
   break;
  }
 }
 const bytes=new Uint8Array(size);
 let offset=0;
 for(const chunk of chunks){
  bytes.set(chunk,offset);
  offset+=chunk.byteLength;
 }
 return new TextDecoder().decode(bytes);
}

export async function inspectRouteProviderError(response){
 let payload;
 try{
  payload=JSON.parse(await readLimitedBody(response));
 }catch{
  return {code:null,message:""};
 }
 if(!payload||typeof payload!=="object"||Array.isArray(payload))return {code:null,message:""};
 const providerError=payload.error&&typeof payload.error==="object"?payload.error:payload;
 const rawCode=providerError.code??payload.code;
 const code=(typeof rawCode==="string"||typeof rawCode==="number")?String(rawCode):"";
 const rawMessage=typeof providerError.message==="string"?providerError.message:
  typeof payload.message==="string"?payload.message:"";
 return {
  code:PROVIDER_CODE_PATTERN.test(code)?code:null,
  message:rawMessage.slice(0,500)
 };
}

export function classifyRouteFailure(status,providerMessage=""){
 if(status===401||status===403)return "authentication";
 if(status===429)return "quota";
 if((status===400||status===422)&&/coordinate|latitude|longitude|waypoint|routable point|no route/i.test(providerMessage)){
  return "invalid_coordinates";
 }
 if(status===400||status===422)return "invalid_request";
 if(status>=500)return "provider_unavailable";
 return "provider_rejected";
}

export function routeFailureMessage(category){
 switch(category){
  case "authentication":
   return "The route service could not authorize this request. Please contact FemmaDexDrive support.";
  case "quota":
   return "Route lookup is temporarily at capacity. Please try again shortly.";
  case "invalid_coordinates":
   return "A road route could not be found for the selected locations. Please choose the pickup and destination points again.";
  case "invalid_request":
   return "The route service could not process these locations. Please select both locations again.";
  case "provider_unavailable":
   return "The route service is temporarily unavailable. Please try again shortly.";
  case "provider_rejected":
   return "The route service rejected this request. Please try again or contact FemmaDexDrive support.";
  case "timeout":
   return "Route lookup took too long to respond. Please try again shortly.";
  default:
   return "We could not connect to the route service. Please try again shortly.";
 }
}

export function routeFailureStatus(category){
 if(category==="invalid_coordinates"||category==="invalid_request")return 422;
 if(category==="authentication"||category==="quota"||category==="provider_unavailable")return 503;
 return 502;
}
