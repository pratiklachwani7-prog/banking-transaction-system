// Prevent MongoDB from accepting a persisted replica-set identity before its own DNS is available.
// No database command, configuration rewrite, credentials or financial record is involved.
const {lookup:defaultLookup}=require('node:dns').promises;
const {isIP}=require('node:net');
async function waitForSelfDns({expected,lookup=defaultLookup,wait=()=>new Promise(resolve=>setTimeout(resolve,1000)),attempts=120}={}){
 if(typeof expected!=='string'||!isIP(expected))throw new Error('A valid downward-API pod IP is required');
 if(!Number.isInteger(attempts)||attempts<1||attempts>120)throw new Error('Invalid self-DNS readiness bound');
 for(let attempt=0;attempt<attempts;attempt++){
  try{const addresses=await lookup('mongo-0.mongo',{all:true});if(Array.isArray(addresses)&&addresses.some(item=>item.address===expected))return true;}
  catch{/* Lookup details can contain deployment metadata; report only the stable deadline below. */}
  if(attempt+1<attempts)await wait();
 }
 throw new Error('Owned Mongo self-DNS readiness deadline exceeded');
}
module.exports={waitForSelfDns};
