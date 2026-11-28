package com.example.ui

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.example.data.AppDatabase
import com.example.data.LegacyJournalArchive
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun LegacyJournalExport() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var show by remember { mutableStateOf(false) }
    var password by remember { mutableStateOf("") }
    var repeat by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var status by remember { mutableStateOf("") }
    var pending by remember { mutableStateOf<String?>(null) }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri: Uri? ->
        val encrypted = pending
        pending = null
        if (uri == null || encrypted == null) {
            busy = false
            status = "ذخیره فایل انجام نشد."
        } else {
            scope.launch {
                try {
                    withContext(Dispatchers.IO) {
                        context.contentResolver.openOutputStream(uri, "wt")?.use {
                            it.write(encrypted.toByteArray(Charsets.UTF_8))
                        } ?: error("File unavailable")
                    }
                    status = "فایل رمزنگاری‌شده ذخیره شد. در نسخه وب از ابزارهای تحلیل، آرشیو ژورنال اندروید را باز کنید."
                } catch (e: Exception) {
                    status = "ذخیره فایل ناموفق بود. اطلاعات اصلی ژورنال تغییری نکرد."
                } finally { busy = false }
            }
        }
    }
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp)) {
        OutlinedButton(onClick = { show = true }, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
            Text(if (busy) "در حال آماده‌سازی فایل…" else "خروجی رمزنگاری‌شده ژورنال")
        }
        if (status.isNotEmpty()) Text(status, style = MaterialTheme.typography.bodySmall)
    }
    if (show) AlertDialog(
        onDismissRequest = { if (!busy) { show = false; password = ""; repeat = "" } },
        title = { Text("انتقال امن ژورنال قدیمی") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("همه معاملات محلی در فایل رمزنگاری‌شده ذخیره می‌شوند؛ هیچ داده‌ای حذف یا به سرور ارسال نمی‌شود. برای باز کردن فایل در وب همین عبارت عبور را وارد کنید.")
                OutlinedTextField(password, { password = it }, label = { Text("عبارت عبور (حداقل ۱۲ نویسه)") }, singleLine = true, visualTransformation = PasswordVisualTransformation())
                OutlinedTextField(repeat, { repeat = it }, label = { Text("تکرار عبارت عبور") }, singleLine = true, visualTransformation = PasswordVisualTransformation())
                Text("در صورت فراموشی عبارت عبور، بازیابی فایل ممکن نیست.")
            }
        },
        confirmButton = {
            TextButton(enabled = !busy && password.length in 12..256 && password == repeat, onClick = {
                val secret = password.toCharArray()
                password = ""; repeat = ""; show = false; busy = true; status = ""
                scope.launch {
                    try {
                        pending = withContext(Dispatchers.IO) {
                            val rows = AppDatabase.getDatabase(context).tradeDao().getAllTrades().first()
                            LegacyJournalArchive.encrypt(rows, secret)
                        }
                        launcher.launch("SafeSize-legacy-journal.json")
                    } catch (e: Exception) {
                        pending = null; busy = false
                        status = "آماده‌سازی فایل ناموفق بود؛ اطلاعات ژورنال محفوظ است."
                    } finally { secret.fill('\u0000') }
                }
            }) { Text("ساخت فایل") }
        },
        dismissButton = { TextButton(onClick = { show = false; password = ""; repeat = "" }) { Text("انصراف") } }
    )
}
