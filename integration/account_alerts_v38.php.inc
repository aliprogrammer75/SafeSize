// Phase 38: account-owned price alerts. Device registrations are delivery targets only.
function ss_accounts38(){ $a=ss_get('safesize_account_alerts_v2',[]);return is_array($a)?$a:[]; }
function ss_accounts_save38($a){update_option('safesize_account_alerts_v2',$a,false);}
function ss_account_init38(&$accounts,$devices,$uid){
 $key=(string)$uid;if(isset($accounts[$key]))return;
 $rows=[];foreach($devices as $d){if((int)($d['uid']??0)!==$uid)continue;foreach($d['alerts']??[] as $id=>$a){if(!isset($rows[$id]))$rows[$id]=$a;elseif(!empty($a['hit']))$rows[$id]['hit']=true;}}
 // Do not drop old records if several devices each had 50.
 $accounts[$key]=['revision'=>bin2hex(random_bytes(12)),'alerts'=>$rows];
}
function ss_account_reply38($a,$uid){
 return ['accountScope'=>hash_hmac('sha256','safesize-workspace:'.$uid,wp_salt('auth')),'revision'=>$a['revision'],'alerts'=>array_values($a['alerts']??[]),'nonce'=>wp_create_nonce('safesize_push_v1')];
}
function ss_account_delta38(&$accounts,$devices,$uid,$b=null){
 $key=(string)$uid;$new=!isset($accounts[$key]);ss_account_init38($accounts,$devices,$uid);$a=$accounts[$key];
 if($b===null){if($new)ss_accounts_save38($accounts);return [ss_account_reply38($a,$uid),200];}
 if(!is_string($b['revision']??null)||$b['revision']!==$a['revision'])return [['message'=>'نسخه هشدار تغییر کرده؛ دوباره بررسی کنید.'],409];
 $up=$b['upsert']??null;$del=$b['delete']??null;
 if(!is_array($up)||!is_array($del)||count($up)>50||count($del)>250)return [['message'=>'ساختار هشدار نامعتبر است.'],400];
 $rows=$a['alerts'];foreach($del as $id){if(!is_string($id)||!preg_match('/^[A-Za-z0-9-]{12,64}$/D',$id))return [['message'=>'شناسه نامعتبر است.'],400];unset($rows[$id]);}
 // Only server marks an account alert as fired. Preserve old fired state on unchanged rules.
 $clean=ss_alerts($up,[]);foreach($clean as $id=>$row){$old=$rows[$id]??null;
  $same=$old&&$old['symbol']===$row['symbol']&&$old['type']===$row['type']&&$old['condition']===$row['condition']&&(float)$old['price']===$row['price'];
  if($same)continue;
  $row['hit']=false;$rows[$id]=$row;
 }
 if(count($rows)>max(50,count($a['alerts'])))return [['message'=>'سقف هشدار حساب تکمیل است. ابتدا هشدارهای قبلی را حذف کنید.'],409];
 if($rows!==$a['alerts']){$a=['revision'=>bin2hex(random_bytes(12)),'alerts'=>$rows];$accounts[$key]=$a;ss_accounts_save38($accounts);}elseif($new)ss_accounts_save38($accounts);
 return [ss_account_reply38($a,$uid),200];
}
function ss_account_cron38(&$accounts,&$devices,$quotes,&$h,$v,&$attempts){
 $changed=false;
 // Evaluate each account rule once, independent of the number of registered devices.
 foreach($accounts as $uid=>&$account){$dirty=false;foreach($account['alerts'] as $aid=>&$a){
   if(!empty($a['hit']))continue;
   $p=(float)($quotes[$a['symbol']][$a['type']==='MARK_PRICE'?'markPrice':'lastPrice']??0);
   if($p<=0||!is_finite($p))continue;$h['checked']++;
   if($a['condition']==='ABOVE'?$p>=$a['price']:$p<=$a['price']){$a['hit']=true;$a['fired_at']=time();$a['event']=bin2hex(random_bytes(12));$a['fired_price']=$p;$dirty=true;}
  }unset($a);if($dirty){$account['revision']=bin2hex(random_bytes(12));$changed=true;}
 }unset($account);
 // Persist fired events BEFORE sending. Device-specific acknowledgement prevents one device from consuming another's alert.
 if($changed)ss_accounts_save38($accounts);
 foreach($devices as $id=>&$d){$account=$accounts[(string)($d['uid']??0)]??null;if(!$account)continue;
  $ack=is_array($d['account_ack']??null)?$d['account_ack']:[];$valid=[];$pending=[];
  foreach($account['alerts'] as $a){$event=$a['event']??null;if(!is_string($event))continue;
   if(isset($ack[$event]))$valid[$event]=true;
   elseif((int)($a['fired_at']??0)>=(int)($d['registered_at']??0)&&time()-(int)$a['fired_at']<=86400)$pending[$event]=$a;
  }
  $d['account_ack']=$valid;
  if(!$pending||$attempts>=3)continue;$attempts++;$d['attempted']=time();
  $parts=[];foreach(array_slice($pending,0,8,true) as $a)$parts[]=$a['symbol'].' · '.sprintf('%.8g',$a['fired_price']);
  $tag='ss-account-'.substr(hash('sha256',implode(',',array_keys($pending))),0,20);
  $status=ss_send($d['subscription'],['title'=>'SafeSize | هشدار قیمت','body'=>implode("\n",$parts).(count($pending)>8?' +'.(count($pending)-8):''),'tag'=>$tag,'events'=>array_keys($pending)],$v);
  if($status>=200&&$status<300){foreach($pending as $event=>$a)$d['account_ack'][$event]=true;$h['sent']++;update_option(SS_PD,$devices,false);}
  elseif(in_array($status,[404,410],true))unset($devices[$id]);else $h['status']='delivery_retry';
 }unset($d);
}
