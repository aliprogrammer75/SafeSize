import Fastify from "fastify";
import {Market,symbolPattern} from "./market.js";
import {pool,migrate,evaluate,databaseProbe} from "./db.js";
const app=Fastify({logger:true,bodyLimit:65536,requestTimeout:10000});
const market=new Market();let dbReady=false;let busy=false;
app.addHook("onSend",async(_req,reply,payload)=>{reply.header("cache-control","no-store").header("x-content-type-options","nosniff");return payload});
app.get("/healthz",async()=>({status:"ok",service:"safesize-node",mode:"preview"}));
app.get("/readyz",async(_req,reply)=>{const ready=market.fresh()&&dbReady;return reply.code(ready?200:503).send({status:ready?"ready":"not_ready",market:market.fresh(),database:dbReady})});
app.get<{Querystring:{symbol?:string}}>("/v1/market/tickers",async(req,reply)=>{
 const s=req.query.symbol;if(s!==undefined&&(typeof s!=="string"||!symbolPattern.test(s)))return reply.code(400).send({error:"invalid_symbol"});
 if(!market.fresh())return reply.code(503).send({error:"market_unavailable"});
 const quotes=s?[market.quotes.get(s)].filter(Boolean):[...market.quotes.values()];if(!quotes.length)return reply.code(404).send({error:"unknown_symbol"});
 return {source:"bitunix-rest",updatedAt:new Date(market.updatedAt).toISOString(),quotes};
});
async function tick(){
 if(busy)return;busy=true;try{
 try{await market.refresh()}catch(e){app.log.warn({name:e instanceof Error?e.name:"Error"},"market refresh failed");return}
 if(pool){
  try{if(!dbReady){await migrate();dbReady=await databaseProbe()}await evaluate([...market.quotes.values()],market.updatedAt)}
  catch(e){dbReady=false;app.log.warn({name:e instanceof Error?e.name:"Error",code:typeof e==="object"&&e!==null&&"code" in e?String(e.code):undefined},"database/alert tick failed")}
 }
 }finally{busy=false}
}
const timer=setInterval(()=>void tick(),5000);
app.addHook("onClose",async()=>{clearInterval(timer);await pool?.end()});
await app.listen({port:Number(process.env.PORT||8080),host:"0.0.0.0"});void tick();
for(const signal of ["SIGTERM","SIGINT"] as const)process.once(signal,()=>void app.close());
