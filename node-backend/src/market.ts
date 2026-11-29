export const symbolPattern=/^[A-Z0-9]{2,20}USDT$/;
export type Quote={symbol:string,lastPrice:string,markPrice:string};
export function decimal(x:unknown):bigint|null{
 if(typeof x!=="string"||!/^[0-9]{1,24}(\.[0-9]{1,24})?$/.test(x))return null;
 const [a,b=""]=x.split(".");const n=BigInt(a+b.padEnd(24,"0"));return n>0n?n:null;
}
export function parseQuotes(input:unknown):Quote[]{
 const j=input as {code?:unknown,data?:unknown};
 if(!j||j.code!==0||!Array.isArray(j.data))throw Error("market response invalid");
 const q=new Map<string,Quote>();
 for(const x of j.data){if(x&&typeof x.symbol==="string"&&symbolPattern.test(x.symbol)&&decimal(x.lastPrice)!==null&&decimal(x.markPrice)!==null)q.set(x.symbol,{symbol:x.symbol,lastPrice:x.lastPrice,markPrice:x.markPrice})}
 if(!q.size)throw Error("no valid prices");
 return [...q.values()];
}
export function meets(price:string,target:string,condition:string):boolean{
 const a=decimal(price),b=decimal(target);return a!==null&&b!==null&&(condition==="ABOVE"?a>=b:condition==="BELOW"?a<=b:false);
}
export class Market {
 quotes=new Map<string,Quote>(); updatedAt=0;
 async refresh(){
  const r=await fetch("https://fapi.bitunix.com/api/v1/futures/market/tickers",{signal:AbortSignal.timeout(7000),redirect:"error"});
  if(!r.ok)throw Error("market unavailable");
  const data=parseQuotes(await r.json());this.quotes=new Map(data.map(q=>[q.symbol,q]));this.updatedAt=Date.now();
 }
 fresh(){return this.updatedAt>0&&Date.now()-this.updatedAt<=30000}
}
