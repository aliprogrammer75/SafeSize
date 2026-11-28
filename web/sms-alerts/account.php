<?php
declare(strict_types=1);

require_once __DIR__ . '/provider.php';
require_once __DIR__ . '/rules.php';

const SS_SMS_DB = 'safesize_account_alerts_v1';
const SS_SMS_ACCOUNTS = 100;
const SS_SMS_MAX_RULES = 30;
const SS_SMS_ATTEMPTS_DAY = 5;
const SS_SMS_TOTAL_DAY = 40;
const SS_SMS_OTP_DAY = 3;
const SS_SMS_EXPIRY = 900;

function ss_sms_load(): array {
    $state = ss_get(SS_SMS_DB, []);
    if (!is_array($state)) throw new RuntimeException('alert storage');
    $state += ['users' => [], 'day' => [], 'pause' => 0];
    $today = gmdate('Y-m-d', time() + 12600);
    if (($state['day']['date'] ?? '') !== $today) {
        $state['day'] = ['date' => $today, 'total' => 0, 'otp' => [], 'targets' => [], 'alerts' => []];
    }
    return $state;
}

function ss_sms_store(array $state): void {
    if (!update_option(SS_SMS_DB, $state, false) && ss_get(SS_SMS_DB) !== $state) {
        throw new RuntimeException('alert storage');
    }
}

function ss_sms_user(array $state, int $uid): array {
    return $state['users'][$uid] ?? ['rules' => []];
}

function ss_sms_public(array $state, int $uid): array {
    $user = ss_sms_user($state, $uid);
    $last = $user['phone']['last'] ?? null;
    $rules = [];
    foreach ($user['rules'] as $rule) {
        if (isset($rule['deletedAt'])) continue;
        unset($rule['previous'], $rule['phoneRef'], $rule['tries'], $rule['next'], $rule['receipt']);
        $rules[] = $rule;
    }
    return [
        'available' => ss_sms_enabled($uid),
        'mobile' => $last === null ? null : '09•••••' . $last,
        'verifyPending' => ($user['otp']['expires'] ?? 0) >= time(),
        'rules' => $rules,
        'remaining' => ss_sms_pilot()
            ? (empty($user['pilotAlert']) ? 1 : 0)
            : max(0, SS_SMS_ATTEMPTS_DAY - ($state['day']['alerts'][$uid] ?? 0)),
        'sent' => (int)($user['sent'] ?? 0),
        'nonce' => wp_create_nonce('safesize_account_alerts_v1'),
        'scope' => hash_hmac('sha256', 'safesize-account-alerts:' . $uid, wp_salt('auth')),
    ];
}

function ss_sms_problem(string $message, int $status): array {
    return [['message' => $message], $status];
}

function ss_sms_cancel_messages(array &$user): void {
    foreach ($user['rules'] as &$rule) {
        if (!in_array('sms', $rule['channels'], true)) continue;
        $rule['channels'] = array_values(array_diff($rule['channels'], ['sms']));
        if (in_array($rule['sms'] ?? '', ['queued', 'retry'], true)) $rule['sms'] = 'cancelled';
        unset($rule['phoneRef']);
        $rule['revision']++;
    }
    unset($rule);
}

function ss_sms_start_phone(int $uid, mixed $input): array {
    if (!ss_sms_enabled($uid)) return ss_sms_problem('پیامک برای این حساب فعال نیست.', 403);
    $phone = ss_sms_phone($input);
    if (!$phone) return ss_sms_problem('شماره موبایل ایران را وارد کنید.', 400);
    $code = str_pad((string)random_int(0, 999999), 6, '0', STR_PAD_LEFT);
    $challenge = bin2hex(random_bytes(16));
    $target = ss_sms_mac('otp-target', $phone);
    [$payload, $status] = ss_lock(static function () use ($uid, $phone, $code, $challenge, $target) {
        $state = ss_sms_load();
        $user = ss_sms_user($state, $uid);
        $now = time();
        if ($state['pause'] > $now) return ss_sms_problem('سرویس پیامک موقتاً در دسترس نیست.', 503);
        if (!isset($state['users'][$uid]) && count($state['users']) >= SS_SMS_ACCOUNTS) {
            return ss_sms_problem('ظرفیت آزمایشی سرویس تکمیل است.', 409);
        }
        if (ss_sms_pilot() && !empty($user['pilotOtp'])) {
            return ss_sms_problem('سهمیه کد تأیید پایلوت استفاده شده است.', 429);
        }
        $day = &$state['day'];
        if (($user['otpAt'] ?? 0) > $now - 120 || $day['total'] >= SS_SMS_TOTAL_DAY ||
            ($day['otp'][$uid] ?? 0) >= SS_SMS_OTP_DAY || ($day['targets'][$target] ?? 0) >= SS_SMS_OTP_DAY) {
            return ss_sms_problem('سقف دریافت کد یا فاصله ارسال رعایت نشده است.', 429);
        }
        $day['total']++;
        $day['otp'][$uid] = ($day['otp'][$uid] ?? 0) + 1;
        $day['targets'][$target] = ($day['targets'][$target] ?? 0) + 1;
        $user['otpAt'] = $now;
        if (ss_sms_pilot()) $user['pilotOtp'] = true;
        $user['otp'] = [
            'id' => $challenge,
            'hash' => ss_sms_mac('otp', $uid . ':' . $challenge . ':' . $code),
            'sealed' => ss_sms_seal($phone),
            'last' => substr($phone, -4),
            'expires' => $now + 300,
            'tries' => 0,
        ];
        $state['users'][$uid] = $user;
        ss_sms_store($state);
        return [[], 200];
    });
    if ($status !== 200) return [$payload, $status];

    $outcome = ss_sms_send($phone, 'OTP_PATTERN', [$code]);
    return ss_lock(static function () use ($uid, $challenge, $outcome) {
        $state = ss_sms_load();
        $user = ss_sms_user($state, $uid);
        if (($user['otp']['id'] ?? '') !== $challenge) return [ss_sms_public($state, $uid), 200];
        $status = $outcome['status'];
        if (in_array($status, ['accepted', 'uncertain'], true)) {
            if ($status === 'accepted') {
                $state['users'][$uid]['sent'] = ($user['sent'] ?? 0) + 1;
                ss_sms_store($state);
            }
            return [ss_sms_public($state, $uid) + ['requestStatus' => $status], 200];
        }
        unset($user['otp']);
        $state['users'][$uid] = $user;
        if ($status === 'insufficient_credit') $state['pause'] = time() + 300;
        ss_sms_store($state);
        return ss_sms_problem('ارسال کد ناموفق بود. بعداً دوباره تلاش کنید.', 503);
    });
}

function ss_sms_verify(array &$state, int $uid, mixed $input): array {
    $user = &$state['users'][$uid];
    $otp = $user['otp'] ?? null;
    if (!ss_sms_enabled($uid) || !$otp || $otp['expires'] < time() ||
        !is_string($input) || strlen($input) > 24) {
        return ss_sms_problem('کد منقضی شده یا درخواست تأیید معتبر نیست.', 400);
    }
    $code = trim(ss_sms_digits($input));
    $user['otp']['tries']++;
    if (!preg_match('/^[0-9]{6}$/D', $code) ||
        !hash_equals($otp['hash'], ss_sms_mac('otp', $uid . ':' . $otp['id'] . ':' . $code))) {
        if ($user['otp']['tries'] >= 5) unset($user['otp']);
        ss_sms_store($state);
        return ss_sms_problem('کد تأیید معتبر نیست.', 400);
    }
    $phone = ss_sms_open($otp['sealed']);
    $ref = ss_sms_mac('alert-phone', $uid . ':' . $phone);
    if (($user['phone']['ref'] ?? '') !== $ref) ss_sms_cancel_messages($user);
    $user['phone'] = ['sealed' => $otp['sealed'], 'last' => $otp['last'], 'ref' => $ref];
    unset($user['otp']);
    ss_sms_store($state);
    return [ss_sms_public($state, $uid), 200];
}

function ss_sms_modify(int $uid, array $request): array {
    return ss_lock(static function () use ($uid, $request) {
        $state = ss_sms_load();
        $action = $request['action'] ?? '';
        if (!isset($state['users'][$uid])) {
            if ($action !== 'save') return ss_sms_problem('هشدار یا شماره ثبت نشده است.', 404);
            if (count($state['users']) >= SS_SMS_ACCOUNTS) return ss_sms_problem('ظرفیت آزمایشی تکمیل است.', 409);
            $state['users'][$uid] = ['rules' => []];
        }
        $user = &$state['users'][$uid];
        if ($action === 'verify') return ss_sms_verify($state, $uid, $request['code'] ?? null);
        if ($action === 'removePhone') {
            ss_sms_cancel_messages($user);
            unset($user['phone'], $user['otp']);
        } elseif ($action === 'save' || $action === 'delete') {
            $id = $request['id'] ?? null;
            $revision = $request['revision'] ?? null;
            if (!is_string($id) || !is_int($revision)) return ss_sms_problem('درخواست نامعتبر است.', 400);
            $old = $user['rules'][$id] ?? null;
            if (isset($old['deletedAt'])) {
                return $action === 'delete' ? [ss_sms_public($state, $uid), 200]
                    : ss_sms_problem('این هشدار حذف شده است.', 409);
            }
            if (($old['revision'] ?? 0) !== $revision) {
                // A lost create response may be retried with the same identifier.
                if ($action === 'save' && $revision === 0 && $old && ss_sms_rule($request) ===
                    array_intersect_key($old, array_flip(['id', 'symbol', 'type', 'kind', 'side', 'price', 'channels']))) {
                    return [ss_sms_public($state, $uid), 200];
                }
                return ss_sms_problem('هشدار در دستگاه دیگری تغییر کرده است. فهرست را تازه کنید.', 409);
            }
            if ($action === 'delete') {
                if ($old) {
                    $user['rules'][$id]['deletedAt'] = time();
                    foreach (['sms', 'push'] as $channel) {
                        if (in_array($old[$channel] ?? '', ['queued', 'retry'], true)) {
                            $user['rules'][$id][$channel] = 'cancelled';
                        }
                    }
                }
            } else {
                $rule = ss_sms_rule($request);
                if (!$rule) return ss_sms_problem('نماد، شرط، قیمت و روش اطلاع‌رسانی را بررسی کنید.', 400);
                if ($old && isset($old['hitAt'])) return ss_sms_problem('این هشدار فعال شده است. هشدار جدید بسازید.', 409);
                $active = count(array_filter($user['rules'], static fn($r) => !isset($r['deletedAt'])));
                if (!$old && ($active >= SS_SMS_MAX_RULES || count($user['rules']) >= 100)) {
                    return ss_sms_problem('حداکثر ۳۰ هشدار قابل ذخیره است.', 409);
                }
                if (in_array('sms', $rule['channels'], true)) {
                    if (!ss_sms_enabled($uid) || empty($user['phone'])) {
                        return ss_sms_problem('پیامک باید فعال و شماره موبایل تأیید شده باشد.', 409);
                    }
                    $rule['phoneRef'] = $user['phone']['ref'];
                }
                $user['rules'][$id] = $rule + ['revision' => $revision + 1];
            }
        } else {
            return ss_sms_problem('عملیات ناشناخته است.', 400);
        }
        ss_sms_store($state);
        return [ss_sms_public($state, $uid), 200];
    });
}

function ss_sms_route(): void {
    if (!is_user_logged_in()) wp_send_json(['message' => 'برای ثبت هشدار وارد حساب سایت شوید.'], 401);
    $uid = (int)get_current_user_id();
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if ($method === 'GET') wp_send_json(ss_sms_public(ss_sms_load(), $uid), 200);
    if ($method !== 'POST') wp_send_json(['message' => 'روش درخواست مجاز نیست.'], 405);
    $nonce = $_SERVER['HTTP_X_SAFESIZE_NONCE'] ?? '';
    if (!is_string($nonce) || !wp_verify_nonce($nonce, 'safesize_account_alerts_v1')) {
        wp_send_json(['message' => 'نشست معتبر نیست. فهرست را تازه کنید.'], 403);
    }
    $raw = file_get_contents('php://input', false, null, 0, 8193);
    if (!is_string($raw) || strlen($raw) > 8192) wp_send_json(['message' => 'درخواست بزرگ است.'], 413);
    $request = json_decode($raw, true, 12);
    if (!is_array($request)) wp_send_json(['message' => 'درخواست نامعتبر است.'], 400);
    [$result, $status] = ($request['action'] ?? '') === 'requestCode'
        ? ss_sms_start_phone($uid, $request['phone'] ?? null)
        : ss_sms_modify($uid, $request);
    wp_send_json($result, $status);
}
