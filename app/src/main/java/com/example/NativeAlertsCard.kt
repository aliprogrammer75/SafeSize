package com.example

import android.Manifest
import android.content.Intent
import android.os.Build
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

@Composable
fun NativeAlertsCard() {
    val context = LocalContext.current
    val c = context.applicationContext
    val scope = rememberCoroutineScope()
    var session by remember { mutableStateOf(NativeSessionStore.load(c)) }
    var details by remember { mutableStateOf<JSONObject?>(null) }
    var message by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var allowed by remember { mutableStateOf(NativeNotifications.permitted(c)) }
    var symbol by remember { mutableStateOf("BTCUSDT") }
    var price by remember { mutableStateOf("") }
    var above by remember { mutableStateOf(true) }
    var mark by remember { mutableStateOf(false) }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        allowed = granted && NativeNotifications.permitted(c)
        if (granted) NativeRegistrationWorker.schedule(c)
    }
    fun open(url: Uri) {
        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, url)) }
            .onFailure { message = "مرورگر برای تأیید اتصال پیدا نشد." }
    }
    fun changeRule(upserts: JSONArray, deletes: JSONArray) {
        val current = session?.takeIf { it.linked } ?: return
        val revision = details?.optString("revision").orEmpty()
        if (revision.isEmpty() || busy) return
        scope.launch {
            busy = true
            try {
                val reply = withContext(Dispatchers.IO) {
                    NativeAlertApi.call(current.secret, "alerts", JSONObject().put("revision", revision)
                        .put("upsert", upserts).put("delete", deletes))
                }
                if (reply.status == 200) { details = reply.json; message = "هشدارهای حساب به‌روزرسانی شد."; if (upserts.length()>0) price="" }
                else if (reply.status == 409) {
                    val latest = withContext(Dispatchers.IO) { NativeAlertApi.call(current.secret,"status") }
                    if (latest.status == 200) details=latest.json
                    message = "نسخه حساب تغییر کرده؛ دوباره تلاش کنید."
                } else message = "ذخیره هشدار ناموفق بود (HTTP "+reply.status+")."
            } catch (_: Exception) { message = "اتصال به سرور برقرار نشد؛ قبل از تکرار وضعیت را بررسی کنید." }
            finally { busy = false }
        }
    }
    LaunchedEffect(session?.secret, session?.linked) {
        val current = session ?: return@LaunchedEffect
        if (!current.linked) {
            while (System.currentTimeMillis() - current.created < 10 * 60_000L) {
                val reply = withContext(Dispatchers.IO) {
                    runCatching { NativeAlertApi.call(current.secret, "claim", JSONObject().put("package", context.packageName)) }.getOrNull()
                }
                if (reply?.status == 200 && reply.json.optBoolean("linked")) {
                    val next = current.copy(linked = true, firebase = reply.json.optJSONObject("firebase"))
                    val saved = withContext(Dispatchers.IO) { NativeSessionStore.replaceIfCurrent(c, current, next) }
                    if (saved) {
                        details = reply.json; session = next; message = "حساب بومی متصل شد."
                        NativeRegistrationWorker.schedule(c)
                    }
                    break
                }
                delay(3500)
            }
        } else {
            while (true) {
                allowed = NativeNotifications.permitted(c)
                if (!busy) {
                    val reply = withContext(Dispatchers.IO) {
                        runCatching { NativeAlertApi.call(current.secret, "status") }.getOrNull()
                    }
                    if (NativeSessionStore.load(c)?.secret != current.secret) { session = NativeSessionStore.load(c); break }
                    if (reply?.status == 200 && !busy) {
                        details = reply.json
                        if (reply.json.optBoolean("configured") && allowed && !reply.json.optBoolean("registered"))
                            NativeRegistrationWorker.schedule(c)
                    } else if (reply?.status == 401 && !busy) {
                        if (NativeSessionStore.clearIfCurrent(c, current.secret)) {
                            NativeRegistrationWorker.cancel(c); NativeFirebase.stop(c)
                        }
                        session = NativeSessionStore.load(c); details = null
                        message = "نشست بومی منقضی یا لغو شده است."; break
                    }
                }
                delay(8000)
            }
        }
    }
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("هشدارهای بومی اندروید", style = MaterialTheme.typography.titleLarge)
            Text("اعلان‌های مشترک حساب، مستقل از اجرای Chrome. فقط یک بار تأیید اتصال در مرورگر لازم است.")
            val current = session
            if (current == null) {
                Button(onClick = {
                    scope.launch {
                        try {
                            val next = withContext(Dispatchers.IO) {
                                NativeSession(newNativeSecret(), false, System.currentTimeMillis()).also { NativeSessionStore.save(c, it) }
                            }
                            session = next; details = null; message = ""
                            open(nativePairUri(next.secret))
                        } catch (_: Exception) { message = "ایجاد نشست امن ناموفق بود." }
                    }
                }, modifier=Modifier.fillMaxWidth()) { Text("اتصال حساب اندروید") }
            } else if (!current.linked) {
                Text("کد اتصال: " + nativePairHash(current.secret).take(8).uppercase())
                Text("همین کد را در صفحه اتصال با حساب موردنظر تأیید کنید و به برنامه بازگردید.")
                Button(onClick={open(nativePairUri(current.secret))},modifier=Modifier.fillMaxWidth()){Text("باز کردن صفحه تأیید اتصال")}
                OutlinedButton(onClick={
                    NativeSessionStore.clearIfCurrent(c, current.secret); session=null; details=null
                },modifier=Modifier.fillMaxWidth()){Text("لغو اتصال در انتظار")}
            } else {
                Text("حساب بومی متصل است" + (details?.optString("accountLabel")?.takeIf{it.isNotBlank()}?.let{" · "+it} ?: ""))
                val configured = details?.optBoolean("configured")==true
                val registered = details?.optBoolean("registered")==true
                Text(when {
                    details==null -> "در حال بررسی وضعیت سرور…"
                    !configured -> "پیکربندی Firebase در سرور هنوز کامل نشده است."
                    !allowed -> "مجوز اعلان دستگاه غیرفعال است."
                    !registered -> "در حال آماده‌سازی یا ثبت توکن FCM."
                    else -> "سرویس FCM ثبت شده است؛ اعلان آزمایشی را بررسی کنید."
                })
                if (!allowed) Button(onClick={
                    if(Build.VERSION.SDK_INT>=33) permission.launch(Manifest.permission.POST_NOTIFICATIONS)
                    else context.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE,context.packageName))
                },modifier=Modifier.fillMaxWidth()){Text("فعال‌سازی مجوز اعلان")}
                OutlinedButton(onClick={
                    NativeRegistrationWorker.schedule(c)
                    scope.launch {
                        val r=withContext(Dispatchers.IO){runCatching{NativeAlertApi.call(current.secret,"status")}.getOrNull()}
                        if(r?.status==200)details=r.json
                        else message="بررسی سرور ناموفق بود."
                    }
                },enabled=!busy,modifier=Modifier.fillMaxWidth()){Text("بررسی وضعیت و ثبت دستگاه")}
                Button(onClick={
                    scope.launch {
                        busy=true
                        try {
                            val r=withContext(Dispatchers.IO){NativeAlertApi.call(current.secret,"test")}
                            message=if(r.status==200&&r.json.optBoolean("accepted"))"ارسال آزمایشی به FCM پذیرفته شد؛ اعلان و صدا را بررسی کنید." else "ارسال آزمایشی تأیید نشد (HTTP "+r.status+")."
                        }catch(_:Exception){message="اتصال به سرور برقرار نشد."}finally{busy=false}
                    }
                },enabled=configured&&registered&&allowed&&!busy,modifier=Modifier.fillMaxWidth()){Text("اعلان آزمایشی واقعی FCM")}
                OutlinedButton(onClick={
                    NativeNotifications.show(c,"SafeSize | تست صدای محلی","این اعلان از خود دستگاه ساخته شد و تست FCM نیست.","ss-native-local-"+System.currentTimeMillis())
                },enabled=allowed,modifier=Modifier.fillMaxWidth()){Text("تست صدای محلی")}
                HorizontalDivider()
                Text("هشدارهای قیمت مشترک",style=MaterialTheme.typography.titleMedium)
                Text("هشدارهای فعال: "+(details?.optInt("activeAlerts") ?: 0))
                val rows = details?.optJSONArray("alerts")
                if(rows!=null){
                    for(i in 0 until rows.length()){
                        val a=rows.optJSONObject(i)?:continue
                        val id=a.optString("id")
                        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween) {
                            Text(a.optString("symbol")+" · "+a.optString("price")+" · "+(if(a.optBoolean("hit"))"فعال شده" else "در انتظار"),Modifier.weight(1f))
                            TextButton(onClick={changeRule(JSONArray(),JSONArray().put(id))},enabled=!busy){Text("حذف")}
                        }
                    }
                }
                OutlinedTextField(value=symbol,onValueChange={symbol=it.uppercase().filter{ch->ch in 'A'..'Z'||ch in '0'..'9'}.take(24)},label={Text("نماد (مثلاً BTCUSDT)")},singleLine=true,modifier=Modifier.fillMaxWidth())
                OutlinedTextField(value=price,onValueChange={price=it.take(24)},label={Text("قیمت هشدار")},keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Decimal),singleLine=true,modifier=Modifier.fillMaxWidth())
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceEvenly){
                    FilterChip(selected=above,onClick={above=true},label={Text("بالاتر")})
                    FilterChip(selected=!above,onClick={above=false},label={Text("پایین‌تر")})
                }
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceEvenly){
                    FilterChip(selected=!mark,onClick={mark=false},label={Text("آخرین قیمت")})
                    FilterChip(selected=mark,onClick={mark=true},label={Text("Mark Price")})
                }
                val p = price.toDoubleOrNull()
                Button(onClick={
                    val row=JSONObject().put("id",UUID.randomUUID().toString()).put("symbol",symbol)
                        .put("type",if(mark)"MARK_PRICE" else "LAST_PRICE").put("condition",if(above)"ABOVE" else "BELOW").put("price",p)
                    changeRule(JSONArray().put(row),JSONArray())
                },enabled=!busy&&details!=null&&symbol.matches(Regex("[A-Z0-9]{2,20}USDT"))&&p!=null&&p.isFinite()&&p>0,modifier=Modifier.fillMaxWidth()){Text("ثبت هشدار مشترک")}
                HorizontalDivider()
                OutlinedButton(onClick={
                    scope.launch {
                        busy=true
                        try{
                            val r=withContext(Dispatchers.IO){NativeAlertApi.call(current.secret,"revoke")}
                            if(r.status==200||r.status==401){
                                if(NativeSessionStore.clearIfCurrent(c,current.secret)){NativeRegistrationWorker.cancel(c);NativeFirebase.stop(c)}
                                session=null;details=null;message="اتصال این دستگاه قطع شد."
                            }else message="قطع اتصال در سرور تأیید نشد."
                        }catch(_:Exception){message="برای قطع امن اتصال، ابتدا به اینترنت وصل شوید."}
                        finally{busy=false}
                    }
                },enabled=!busy,modifier=Modifier.fillMaxWidth()){Text("خروج از حساب بومی")}
            }
            if (message.isNotBlank()) Text(message,style=MaterialTheme.typography.bodySmall)
            TextButton(onClick={open(Uri.parse(NATIVE_ALERT_API+"&manage=1"))}){Text("مدیریت دستگاه‌های متصل در حساب")}
        }
    }
}
