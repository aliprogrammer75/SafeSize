package main

import (
 "context"
 "net/http"
 "net/http/httptest"
 "strings"
 "testing"
 "time"
)
const sample = `{"code":0,"data":[{"symbol":"BTCUSDT","lastPrice":"123.45","markPrice":"123.46"},{"symbol":"BTCUSDT","lastPrice":"1","markPrice":"1"},{"symbol":"BAD","lastPrice":"1","markPrice":"1"}]}`
func TestParse(t *testing.T){
 q,e:=parseQuotes(strings.NewReader(sample));if e!=nil||len(q)!=1||q[0].LastPrice!="123.45"{t.Fatalf("unexpected result: %v %v",q,e)}
 for _,s:=range []string{`{"code":1,"data":[]}`,`{"code":0,"data":[]}`,`{"code":0,"data":[{"symbol":"BTCUSDT","lastPrice":"NaN","markPrice":"0"}]}`}{
  if _,e:=parseQuotes(strings.NewReader(s));e==nil{t.Fatal("accepted invalid payload")}
 }
}
func TestExactThreshold(t *testing.T){
 q:=Quote{Symbol:"BTCUSDT",LastPrice:"0.100000000000000001",MarkPrice:"0.2"}
 if !triggered(q,"LAST_PRICE","ABOVE","0.100000000000000001")||triggered(q,"LAST_PRICE","ABOVE","0.100000000000000002")||!triggered(q,"MARK_PRICE","BELOW","0.2")||triggered(q,"BAD","ABOVE","0.1"){t.Fatal("incorrect threshold")}
}
func TestEndpoints(t *testing.T){
 m:=&Market{}; h:=handler(m)
 check:=func(path string,want int){t.Helper();r:=httptest.NewRecorder();h.ServeHTTP(r,httptest.NewRequest("GET",path,nil));if r.Code!=want{t.Fatalf("%s: %d want %d",path,r.Code,want)}}
 check("/healthz",200);check("/readyz",503);check("/v1/market/tickers",503);check("/v1/market/tickers?symbol=bad",400)
 upstream:=httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter,r *http.Request){w.Write([]byte(sample))}));defer upstream.Close()
 if err:=m.refresh(context.Background(),upstream.Client(),upstream.URL);err!=nil{t.Fatal(err)}
 check("/readyz",200);check("/v1/market/tickers?symbol=BTCUSDT",200);check("/v1/market/tickers?symbol=ETHUSDT",404)
 m.mu.Lock();m.updated=time.Now().Add(-31*time.Second);m.mu.Unlock()
 check("/readyz",503)
}
