package main

import (
 "context"
 "encoding/json"
 "errors"
 "fmt"
 "io"
 "log"
 "math/big"
 "net/http"
 "os"
 "os/signal"
 "regexp"
 "sort"
 "strings"
 "sync"
 "syscall"
 "time"
)

const marketURL = "https://fapi.bitunix.com/api/v1/futures/market/tickers"
var symbolPattern = regexp.MustCompile("^[A-Z0-9]{2,20}USDT$")
var decimalPattern = regexp.MustCompile("^[0-9]{1,24}([.][0-9]{1,24})?$")

type Quote struct {
 Symbol string `json:"symbol"`
 LastPrice string `json:"lastPrice"`
 MarkPrice string `json:"markPrice"`
}
type Snapshot struct {
 UpdatedAt time.Time `json:"updatedAt"`
 Source string `json:"source"`
 Quotes []Quote `json:"quotes"`
}
type Market struct {
 mu sync.RWMutex
 quotes []Quote
 updated time.Time
}
func positive(s string) bool {
 if !decimalPattern.MatchString(s) { return false }
 r, ok := new(big.Rat).SetString(s)
 return ok && r.Sign()>0
}
// Parse only the known successful upstream response. Never substitute fake prices.
func parseQuotes(r io.Reader) ([]Quote,error) {
 var envelope struct {
  Code int `json:"code"`
  Data []Quote `json:"data"`
 }
 if err:=json.NewDecoder(io.LimitReader(r, 4<<20)).Decode(&envelope); err!=nil {return nil,err}
 if envelope.Code!=0 || len(envelope.Data)==0 {return nil,errors.New("upstream unavailable")}
 seen:=map[string]bool{}
 out:=make([]Quote,0,len(envelope.Data))
 for _,q:=range envelope.Data {
  if !symbolPattern.MatchString(q.Symbol)||!positive(q.LastPrice)||!positive(q.MarkPrice)||seen[q.Symbol]{continue}
  seen[q.Symbol]=true;out=append(out,q)
 }
 if len(out)==0{return nil,errors.New("no valid quotes")}
 sort.Slice(out,func(i,j int)bool{return out[i].Symbol<out[j].Symbol})
 return out,nil
}
func(m *Market) refresh(ctx context.Context,client *http.Client,url string) error {
 req,err:=http.NewRequestWithContext(ctx,http.MethodGet,url,nil);if err!=nil{return err}
 resp,err:=client.Do(req);if err!=nil{return err};defer resp.Body.Close()
 if resp.StatusCode!=200{return fmt.Errorf("upstream HTTP %d",resp.StatusCode)}
 quotes,err:=parseQuotes(resp.Body);if err!=nil{return err}
 m.mu.Lock();m.quotes=quotes;m.updated=time.Now().UTC();m.mu.Unlock()
 return nil
}
func(m *Market) snapshot(now time.Time,symbol string)(Snapshot,bool){
 m.mu.RLock();defer m.mu.RUnlock()
 s:=Snapshot{UpdatedAt:m.updated,Source:"bitunix-rest",Quotes:[]Quote{}}
 if m.updated.IsZero()||now.Sub(m.updated)>30*time.Second{return s,false}
 for _,q:=range m.quotes{if symbol==""||q.Symbol==symbol{s.Quotes=append(s.Quotes,q)}}
 return s,true
}
func(m *Market) run(ctx context.Context){
 client:=&http.Client{Timeout:7*time.Second,CheckRedirect:func(_ *http.Request,_ []*http.Request)error{return http.ErrUseLastResponse}}
 ticker:=time.NewTicker(5*time.Second);defer ticker.Stop()
 for {
  if err:=m.refresh(ctx,client,marketURL);err!=nil{log.Printf("market refresh failed: %v",err)}
  select {case <-ctx.Done():return;case <-ticker.C:}
 }
}
// Pure price-rule evaluator: no delivery until durable account storage is connected.
func triggered(q Quote,kind,condition,target string)bool{
 p:=q.LastPrice
 if kind=="MARK_PRICE"{p=q.MarkPrice}else if kind!="LAST_PRICE"{return false}
 if !positive(p)||!positive(target){return false}
 a,_:=new(big.Rat).SetString(p);b,_:=new(big.Rat).SetString(target)
 switch condition {case "ABOVE":return a.Cmp(b)>=0;case "BELOW":return a.Cmp(b)<=0}
 return false
}
func jsonReply(w http.ResponseWriter,status int,v any){
 w.Header().Set("Content-Type","application/json; charset=utf-8");w.Header().Set("Cache-Control","no-store")
 w.Header().Set("X-Content-Type-Options","nosniff");w.WriteHeader(status);_ = json.NewEncoder(w).Encode(v)
}
func handler(m *Market)http.Handler{
 mux:=http.NewServeMux()
 mux.HandleFunc("GET /healthz",func(w http.ResponseWriter,r *http.Request){
  jsonReply(w,200,map[string]any{"status":"ok","service":"safesize-go","mode":"preview"})
 })
 mux.HandleFunc("GET /readyz",func(w http.ResponseWriter,r *http.Request){
  _,ok:=m.snapshot(time.Now(),"");if !ok{jsonReply(w,503,map[string]string{"status":"market_unavailable"});return}
  jsonReply(w,200,map[string]string{"status":"ready"})
 })
 mux.HandleFunc("GET /v1/market/tickers",func(w http.ResponseWriter,r *http.Request){
  symbol:=r.URL.Query().Get("symbol");if symbol!=""&&!symbolPattern.MatchString(symbol){jsonReply(w,400,map[string]string{"error":"invalid_symbol"});return}
  s,ok:=m.snapshot(time.Now(),symbol);if !ok{jsonReply(w,503,map[string]string{"error":"market_stale_or_unavailable"});return}
  if symbol!=""&&len(s.Quotes)==0{jsonReply(w,404,map[string]string{"error":"unknown_symbol"});return}
  jsonReply(w,200,s)
 })
 return mux
}
func main(){
 ctx,stop:=signal.NotifyContext(context.Background(),os.Interrupt,syscall.SIGTERM);defer stop()
 m:=&Market{};go m.run(ctx)
 port:=strings.TrimSpace(os.Getenv("PORT"));if port==""{port="8080"}
 server:=&http.Server{Addr:":"+port,Handler:handler(m),ReadHeaderTimeout:5*time.Second,ReadTimeout:10*time.Second,WriteTimeout:15*time.Second,IdleTimeout:60*time.Second,MaxHeaderBytes:16<<10}
 go func(){<-ctx.Done();shutdown,cancel:=context.WithTimeout(context.Background(),10*time.Second);defer cancel();_ = server.Shutdown(shutdown)}()
 log.Printf("SafeSize preview listening on %s",port)
 if err:=server.ListenAndServe();err!=nil&&!errors.Is(err,http.ErrServerClosed){log.Fatal(err)}
}
