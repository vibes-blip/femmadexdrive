export function toastType(message) {
 const lower=String(message||"").toLowerCase();
 if(/could not|did not confirm|was not confirmed|unexpected response|failed|unavailable|invalid|error|cancelled|missing/.test(lower))return "error";
 if(/waiting|review|pending|please|expires/.test(lower))return "warning";
 if(/confirmed|successful|success|submitted|paid|approved|saved|created|complete/.test(lower))return "success";
 return "info";
}
