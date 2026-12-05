// Dedicated browser-test application. Never reads .env/MONGODB_URI or uses existing data.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const express=require('express');
const {startDatabase,stopDatabase}=require('./database');
let server,stopping=false;
async function shutdown(code=0){
 if(stopping)return;stopping=true;
 if(server)await new Promise(resolve=>server.close(resolve));
 await stopDatabase();process.exitCode=code;
}
async function main(){
 const port=Number(process.env.BANK_E2E_PORT||4173);
 if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Invalid isolated browser-test port');
 const password=process.env.BANK_E2E_PASSWORD;
 if(typeof password!=='string'||password.length<12||Buffer.byteLength(password)>72)throw new Error('Ephemeral browser-test password required');
 const dist=path.resolve(__dirname,'../../../Frontend/dist');
 if(!fs.existsSync(path.join(dist,'index.html')))throw new Error('Build the actual frontend before browser tests');
 process.env.JWT_SECRET=crypto.randomBytes(48).toString('hex');
 process.env.NODE_ENV='test';process.env.APP_ORIGIN=`http://127.0.0.1:${port}`;
 for(const key of Object.keys(process.env))if(/^(REDIS|BULLMQ|QUEUE|AUTH_RATE_LIMIT)/.test(key))delete process.env[key];
 process.env.AUTH_RATE_LIMIT_MODE='disabled';
 await startDatabase();
 const User=require('../../src/models/user.model'),Account=require('../../src/models/account.model');
 const api=require('../../src/app'),mongoose=require('mongoose');
 await Promise.all(Object.values(mongoose.models).map(model=>model.init()));
 const admin=await User.create({name:'Fictional E2E Operator',email:'issuer.e2e@example.test',password,systemUser:true});
 const customer=await User.create({name:'Fictional E2E Customer',email:'customer.e2e@example.test',password});
 const adminAccount=await Account.create({user:admin._id,kind:'system',formatVersion:2,currency:'INR',balancePaise:0});
 const customerAccount=await Account.create({user:customer._id,kind:'ordinary',formatVersion:2,currency:'INR',balancePaise:0,revision:0,nickname:'Everyday'});
 process.env.SYSTEM_ACCOUNT_ID=String(adminAccount._id);
 await require('../../src/services/transaction.service').execute({actor:admin,operation:'funding',input:{toAccount:String(customerAccount._id),amountPaise:100000,idempotencyKey:'browser-fixture-funding'}});
 const artifacts=path.resolve(__dirname,'../../../Frontend/artifacts');fs.mkdirSync(artifacts,{recursive:true});
 fs.writeFileSync(path.join(artifacts,'e2e-fixtures.json'),JSON.stringify({adminAccountId:String(adminAccount._id),customerAccountId:String(customerAccount._id)}));
 const app=express();
 app.get('/__e2e/ready',(req,res)=>res.json({ready:true}));
 app.use(api);
 app.use((req,res,next)=>req.path.startsWith('/api/')?res.status(404).json({message:'API route not found'}):next());
 app.use(express.static(dist));
 app.get('/{*clientPath}',(req,res)=>res.sendFile(path.join(dist,'index.html')));
 await new Promise((resolve,reject)=>{server=app.listen(port,'127.0.0.1',resolve);server.once('error',reject);});
 console.log(`Owned browser-test application ready on loopback port ${port}`);
}
process.on('SIGTERM',()=>shutdown().catch(()=>{process.exitCode=1;}));
process.on('SIGINT',()=>shutdown().catch(()=>{process.exitCode=1;}));
main().catch(async()=>{console.error('Isolated browser-test startup failed; inspect test configuration/build');await shutdown(1);});
