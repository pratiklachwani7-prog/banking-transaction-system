// Per-process observer binding. Telemetry failures never change a financial result.
let current;
function setActiveTelemetry(telemetry){current=telemetry;}
function getActiveTelemetry(){return current;}
function observeSafely(telemetry,method,...values){
 try{const result=telemetry?.[method]?.(...values);if(result&&typeof result.catch==='function')result.catch(()=>{});}catch{/* Observability is not part of financial authority. */}
}
module.exports={setActiveTelemetry,getActiveTelemetry,observeSafely};
