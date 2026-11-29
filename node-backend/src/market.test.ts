import {test} from "node:test";import assert from "node:assert/strict";import {decimal,meets,parseQuotes} from "./market.js";
test("decimal boundary",()=>{assert.equal(meets("0.100000000000000001","0.100000000000000002","ABOVE"),false);assert.equal(meets("1.1","1.1","BELOW"),true);assert.equal(decimal("NaN"),null)});
test("invalid market payload",()=>{assert.throws(()=>parseQuotes({code:1,data:[]}));assert.throws(()=>parseQuotes({code:0,data:[]}));assert.equal(parseQuotes({code:0,data:[{symbol:"BTCUSDT",lastPrice:"1",markPrice:"1"}]}).length,1)});
