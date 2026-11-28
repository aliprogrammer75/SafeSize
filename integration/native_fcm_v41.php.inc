// Native Android device authorization and FCM HTTP v1 delivery.
// No browser cookie, exchange secret, or FCM service-account key crosses into the APK.
function ss_native_read41(){ $x=ss_get('safesize_native_devices_v1',[]);return is_array($x)?$x:[]; }
function ss_native_save41($x){update_option('safesize_native_devices_v1',$x,false);}
function ss_native_setting41($name){$v=defined($name)?constant($name):getenv($name);return is_string($v)?$v:'';}
function ss_native_config41($package){
 $all=json_decode(ss_native_setting41('SAFESIZE_FCM_ANDROID_CONFIG'),true);$c=is_array($all)?($all[$package]??null):null;
 if(!is_array($c))return null;
 $out=[];foreach(['applicationId','apiKey','projectId','senderId'] as $key){$v=$c[$key]??null;if(!is_string($v)||strlen($v)<3||strlen($v)>200||!preg_match('/^[A-Za-z0-9_:\-]+$/D',$v))return null;$out[$key]=$v;}
 if(!preg_match('/^1:[0-9]+:android:[A-Fa-f0-9]+$/D',$out['applicationId'])||!preg_match('/^[0-9]+$/D',$out['senderId'])||!preg_match('/^[a-z][a-z0-9-]{4,29}$/D',$out['projectId'])||strpos($out['applicationId'],'1:'.$out['senderId'].':android:')!==0)return null;
 return $out;
}
function ss_native_credential41(){
 $raw=ss_native_setting41('SAFESIZE_FCM_SERVICE_ACCOUNT');
 if($raw==='')return null;
 $c=json_decode($raw,true);
 if(!is_array($c)||($c['type']??'')!=='service_account'||!is_string($c['client_email']??null)||!is_string($c['private_key']??null)||!is_string($c['project_id']??null)||!preg_match('/^[a-z][a-z0-9-]{4,29}$/D',$c['project_id']))return null;
 return $c;
}
function ss_native_fcm_ready41($package){
 $c=ss_native_config41($package);$secret=ss_native_credential41();
 return $c&&$secret&&$c['projectId']===$secret['project_id'];
}
function ss_native_gc41(&$d){
 $now=time();foreach($d as $key=>$x)if((int)($x['expires']??0)<$now)unset($d[$key]);
}
function ss_native_pair41($hash){
 if(!preg_match('/^[a-f0-9]{64}$/D',$hash))wp_send_json(['message'=>'Invalid pairing code'],400);
 $target=home_url('/safesize/?push=1&native=1&pair='.$hash);
 header('Content-Type: text/html; charset=UTF-8');header('Referrer-Policy: no-referrer');
 header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
 $notice='';$done=false;$uid=get_current_user_id();
 if(($_SERVER['REQUEST_METHOD']??'GET')==='POST'){
  if(!$uid||!wp_verify_nonce($_POST['_wpnonce']??'','safesize_native_pair_'.$hash))wp_die('نشست معتبر نیست.', '', ['response'=>403]);
  [$reply,$status]=ss_lock(static function()use($hash,$uid){
   $d=ss_native_read41();ss_native_gc41($d);
   if(isset($d[$hash]))return [['message'=>'این کد قبلاً استفاده شده است.'],409];
   if(count(array_filter($d,static fn($v)=>(int)($v['uid']??0)===$uid))>=5||count($d)>=100)return [['message'=>'ظرفیت اتصال دستگاه تکمیل است.'],409];
   $d[$hash]=['uid'=>$uid,'approved'=>time(),'expires'=>time()+300,'claimed'=>false,'package'=>'','token'=>'','ack'=>[]];
   ss_native_save41($d);return [['message'=>'اتصال تأیید شد؛ به برنامه برگردید.'],200];
  });
  $notice=$reply['message'];$done=$status===200;
 }
 ?><!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>اتصال SafeSize اندروید</title><style>body{background:#131722;color:#eee;font:16px Tahoma,sans-serif;max-width:440px;margin:40px auto;padding:16px;line-height:1.9}main{border:1px solid #434853;padding:20px;border-radius:12px}input[type=text],input[type=password]{width:95%;padding:10px}button,input[type=submit]{background:#2962ff;color:white;border:0;padding:12px;border-radius:7px;font:inherit}code{display:block;direction:ltr;letter-spacing:3px;font-size:24px}a{color:#9ab9ff}</style><main><h1>اتصال اپلیکیشن SafeSize</h1><?php
 if(!$uid){echo '<p>برای اتصال یک‌باره دستگاه، وارد حساب خود شوید.</p>';wp_login_form(['redirect'=>$target,'remember'=>true,'value_remember'=>true,'label_log_in'=>'ورود به حساب']);}
 else{echo '<p>حساب: '.esc_html(wp_get_current_user()->display_name).'</p><p>فقط اگر این کد با کد نمایش‌داده‌شده در اپلیکیشن شما یکسان است، اتصال را تأیید کنید.</p><code>'.esc_html(strtoupper(substr($hash,0,8))).'</code>';if($notice)echo '<p>'.esc_html($notice).'</p>';if(!$done){echo '<form method="post" action="'.esc_url($target).'">';wp_nonce_field('safesize_native_pair_'.$hash);echo '<button type="submit">تأیید اتصال دستگاه</button></form>';}}
 echo '<p><a href="'.esc_url(home_url('/safesize/')).'">بازگشت به SafeSize</a></p></main></html>';exit;
}
function ss_native_manage41(){
 if(!is_user_logged_in())wp_safe_redirect(wp_login_url(home_url('/safesize/?push=1&native=1&manage=1')));
 if(!is_user_logged_in())exit;
 $uid=get_current_user_id();$notice='';
 if(($_SERVER['REQUEST_METHOD']??'GET')==='POST'){
  $id=$_POST['device']??'';if(!is_string($id)||!preg_match('/^[a-f0-9]{64}$/D',$id)||!wp_verify_nonce($_POST['_wpnonce']??'','ss_native_revoke_'.$id))wp_die('Invalid request','',['response'=>403]);
  [$res,$status]=ss_lock(static function()use($uid,$id){$d=ss_native_read41();if((int)($d[$id]['uid']??0)!==$uid)return [['message'=>'دستگاه پیدا نشد.'],404];unset($d[$id]);ss_native_save41($d);return [['message'=>'دستگاه قطع شد.'],200];});$notice=$res['message'];
 }
 header('Content-Type: text/html; charset=UTF-8');header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
 echo '<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>دستگاه‌های اندروید SafeSize</title><style>body{background:#131722;color:white;font:16px Tahoma,sans-serif;padding:24px;line-height:2}button{padding:9px}a{color:#9ab9ff}</style><h1>دستگاه‌های اندروید متصل</h1><p>'.esc_html($notice).'</p>';
 $count=0;foreach(ss_native_read41() as $id=>$d){if((int)($d['uid']??0)!==$uid||(int)($d['expires']??0)<time())continue;$count++;echo '<form method="post" action="'.esc_url(home_url('/safesize/?push=1&native=1&manage=1')).'"><p>'.esc_html(($d['package']?:'در انتظار اتصال').' · '.strtoupper(substr($id,0,8)).(!empty($d['token'])?' · اعلان ثبت شده':' · اعلان ثبت نشده')).'</p><input type="hidden" name="device" value="'.esc_attr($id).'">';wp_nonce_field('ss_native_revoke_'.$id);echo '<button>قطع اتصال</button></form>';}
 if(!$count)echo '<p>هنوز دستگاه اندروید مستقلی متصل نیست.</p>';
 echo '<p><a href="'.esc_url(home_url('/safesize/')).'">بازگشت به نمودار</a></p></html>';exit;
}
function ss_native_fcm_token41($credential){
 static $access=[];$project=$credential['project_id'];if(isset($access[$project]))return $access[$project];
 $now=time();$jwt=ss_b64('{"alg":"RS256","typ":"JWT"}').'.'.ss_b64(wp_json_encode(['iss'=>$credential['client_email'],'scope'=>'https://www.googleapis.com/auth/firebase.messaging','aud'=>'https://oauth2.googleapis.com/token','iat'=>$now-5,'exp'=>$now+300]));
 $sig='';if(!openssl_sign($jwt,$sig,$credential['private_key'],OPENSSL_ALGO_SHA256))return null;
 $response=wp_safe_remote_post('https://oauth2.googleapis.com/token',['timeout'=>8,'redirection'=>0,'body'=>['grant_type'=>'urn:ietf:params:oauth:grant-type:jwt-bearer','assertion'=>$jwt.'.'.ss_b64($sig)]]);
 if(is_wp_error($response)||wp_remote_retrieve_response_code($response)!==200)return null;
 $j=json_decode(wp_remote_retrieve_body($response),true);$t=$j['access_token']??null;if(!is_string($t)||strlen($t)>4096)return null;return $access[$project]=$t;
}
function ss_native_send41($id,$d,$title,$body,$events,$tag){
 if(!ss_native_fcm_ready41($d['package']??'')||empty($d['token']))return ['status'=>503,'invalid'=>false];
 $credential=ss_native_credential41();$access=ss_native_fcm_token41($credential);if(!$access)return ['status'=>503,'invalid'=>false];
 $r=wp_safe_remote_post('https://fcm.googleapis.com/v1/projects/'.$credential['project_id'].'/messages:send',['timeout'=>8,'redirection'=>0,'headers'=>['Authorization'=>'Bearer '.$access,'Content-Type'=>'application/json'],'body'=>wp_json_encode(['message'=>['token'=>$d['token'],'data'=>['title'=>$title,'body'=>$body,'events'=>wp_json_encode(array_values($events)),'tag'=>$tag,'device'=>$id],'android'=>['priority'=>'HIGH','ttl'=>'300s']]])]);
 if(is_wp_error($r))return ['status'=>503,'invalid'=>false];
 $status=(int)wp_remote_retrieve_response_code($r);$j=json_decode(wp_remote_retrieve_body($r),true);$invalid=false;
 foreach($j['error']['details']??[] as $detail)if(($detail['errorCode']??'')==='UNREGISTERED')$invalid=true;
 return ['status'=>$status,'invalid'=>$invalid];
}
function ss_native_api41(){
 $method=$_SERVER['REQUEST_METHOD']??'GET';
 if(isset($_GET['pair'])&&is_string($_GET['pair']))ss_native_pair41($_GET['pair']);
 if(($_GET['manage']??'')==='1')ss_native_manage41();
 if($method!=='POST')wp_send_json(['message'=>'Method not allowed'],405);
 $secret=$_SERVER['HTTP_X_SAFESIZE_DEVICE']??'';
 if(!is_string($secret)||!preg_match('/^[a-f0-9]{64}$/D',$secret))wp_send_json(['message'=>'Unauthorized'],401);
 $id=hash('sha256',$secret);
 $raw=file_get_contents('php://input',false,null,0,16385);if(!is_string($raw)||strlen($raw)>16384)wp_send_json(['message'=>'Request too large'],413);
 $b=json_decode($raw,true,16);if(!is_array($b))wp_send_json(['message'=>'Invalid request'],400);
 [$res,$status]=ss_lock(static function()use($id,$b){
  $d=ss_native_read41();$x=$d[$id]??null;
  if(!$x||($x['expires']??0)<time()||!get_userdata((int)$x['uid']))return [['message'=>'Device not approved or session expired'],401];
  $action=$b['action']??'';
  if($action==='claim'){
   $package=$b['package']??'';if(!in_array($package,['com.example','com.example.qa'],true))return [['message'=>'Invalid package'],400];
   if(!empty($x['claimed'])&&$x['package']!==$package)return [['message'=>'Invalid package'],409];
   if(empty($x['claimed'])){$x['claimed']=true;$x['package']=$package;$x['expires']=time()+90*86400;$d[$id]=$x;ss_native_save41($d);}
  }elseif(empty($x['claimed']))return [['message'=>'Claim required'],403];
  if($action==='revoke'){unset($d[$id]);ss_native_save41($d);return [['revoked'=>true],200];}
  if(!in_array($action,['claim','status','register','test','alerts'],true))return [['message'=>'Invalid action'],400];
  if($action==='register'){
   if(!ss_native_fcm_ready41($x['package']))return [['message'=>'FCM is not configured'],503];
   $t=$b['token']??null;if(!is_string($t)||strlen($t)<32||strlen($t)>4096||!preg_match('/^[A-Za-z0-9_:\-]+$/D',$t))return [['message'=>'Invalid token'],400];
   // A token may belong to only one app account; don't leave old account delivery enabled.
   foreach($d as $other=>&$v)if($other!==$id&&($v['token']??'')===$t){$v['token']='';$v['ack']=[];}unset($v);
   if(($x['token']??'')!==$t){$x['token']=$t;$x['registered_at']=time();$x['ack']=[];}
   $d[$id]=$x;ss_native_save41($d);
  }
  if($action==='test'){
   if(!ss_native_fcm_ready41($x['package'])||empty($x['token']))return [['message'=>'FCM is not registered'],409];
   if(time()-(int)($x['test_at']??0)<60)return [['message'=>'Wait one minute'],429];
   $x['test_at']=time();$d[$id]=$x;ss_native_save41($d);
   $r=ss_native_send41($id,$x,'SafeSize | تست اعلان بومی','این اعلان آزمایشی از سرور SafeSize ارسال شد.',[],'ss-native-test-'.time());
   if($r['invalid']){$d[$id]['token']='';ss_native_save41($d);}
   return [['accepted'=>$r['status']>=200&&$r['status']<300,'deliveryCode'=>$r['status']],$r['status']>=200&&$r['status']<300?200:502];
  }
  $accounts=ss_accounts38();$uid=(int)$x['uid'];
  // Use the same revision-checked storage as the browser, never a second Android alert list.
  [$accountData,$accountStatus]=ss_account_delta38($accounts,ss_devices(),$uid,$action==='alerts'?$b:null);
  if($accountStatus!==200)return [$accountData,$accountStatus];
  $rows=$accountData['alerts'];$user=get_userdata($uid);
  return [['linked'=>true,'configured'=>(bool)ss_native_fcm_ready41($x['package']),'registered'=>!empty($x['token']),'firebase'=>ss_native_config41($x['package']),'activeAlerts'=>count(array_filter($rows,static fn($a)=>empty($a['hit']))),'alerts'=>$rows,'revision'=>$accountData['revision'],'accountLabel'=>$user?sanitize_text_field($user->display_name):'','expires'=>$x['expires']],200];
 });
 wp_send_json($res,$status);
}
function ss_native_events41($d,$account){
 $out=[];if(empty($d['token'])||(int)($d['expires']??0)<time()||!get_userdata((int)$d['uid']))return $out;
 foreach($account['alerts']??[] as $a){$event=$a['event']??null;$f=(int)($a['fired_at']??0);if(is_string($event)&&!isset($d['ack'][$event])&&$f>=(int)($d['registered_at']??0)&&time()-$f<=86400)$out[$event]=$a;}
 return $out;
}
function ss_native_pending41($accounts){
 foreach(ss_native_read41() as $d)if(ss_native_fcm_ready41($d['package']??'')&&ss_native_events41($d,$accounts[(string)$d['uid']]??[]))return true;
 return false;
}
function ss_native_cron41($accounts,&$h){
 $d=ss_native_read41();$attempts=0;$dirty=false;
 uasort($d,static fn($a,$b)=>($a['attempted']??0)<=>($b['attempted']??0));
 foreach($d as $id=>&$x){
  if($attempts>=3)break;if(!ss_native_fcm_ready41($x['package']??''))continue;
  $account=$accounts[(string)$x['uid']]??[];$events=ss_native_events41($x,$account);
  if(!$events)continue;$attempts++;$x['attempted']=time();$dirty=true;
  $parts=[];foreach(array_slice($events,0,8,true) as $a)$parts[]=$a['symbol'].' · '.sprintf('%.8g',$a['fired_price']);
  $r=ss_native_send41($id,$x,'SafeSize | هشدار قیمت',implode("\n",$parts).(count($events)>8?' +'.(count($events)-8):''),array_keys($events),'ss-native-'.substr(hash('sha256',implode(',',array_keys($events))),0,20));
  if($r['status']>=200&&$r['status']<300){$valid=[];foreach($account['alerts']??[] as $a)if(isset($a['event'])&&(isset($events[$a['event']])||isset($x['ack'][$a['event']])))$valid[$a['event']]=true;$x['ack']=$valid;$h['sent']++;$h['native_sent']=($h['native_sent']??0)+1;}
  elseif($r['invalid']){$x['token']='';$x['ack']=[];}else $h['status']='delivery_retry';
 }unset($x);if($dirty)ss_native_save41($d);
}
