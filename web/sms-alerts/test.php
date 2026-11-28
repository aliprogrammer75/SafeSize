<?php
declare(strict_types=1);

require __DIR__ . '/worker.php';

// No network calls or user data. Simulates WordPress storage and provider responses.
function ss_get($key, $default = false) { return $GLOBALS['options'][$key] ?? $default; }
function update_option($key, $value, $autoload) {
    $saved = ($GLOBALS['options'][$key] ?? null) !== $value;
    $GLOBALS['options'][$key] = $value;
    return $saved;
}
function ss_lock($action, $wait = 2) { return $action(); }
function wp_create_nonce($action) { return 'test-nonce'; }
function wp_salt($type) { return 'test-salt'; }
function is_wp_error($response) { return $response === false; }
function wp_remote_retrieve_response_code($response) { return 200; }
function wp_remote_retrieve_body($response) { return json_encode($response); }
function ss_devices() { return [['uid' => 123, 'subscription' => ['endpoint' => 'fake']]]; }
function ss_vapid() { return []; }
function ss_send($subscription, $message, $key) {
    $GLOBALS['pushCalls']++;
    return 201;
}
function wp_safe_remote_post($url, $options) {
    same(0, $options['redirection'], 'TLS transport must not redirect');
    same(true, $options['sslverify'], 'TLS verification');
    parse_str($options['body'], $body);
    if (str_ends_with($url, '/GetCredit')) return ['RetStatus' => 1, 'Value' => '123.456789012345'];
    if (str_ends_with($url, '/GetBasePrice')) return ['RetStatus' => 1, 'Value' => '3130.00'];
    if (str_ends_with($url, '/GetDeliveries2')) {
        same('12345678901234567890', $body['recId'], 'receipt precision');
        return ['RetStatus' => 1, 'Value' => '1'];
    }
    $GLOBALS['smsCalls'][] = $body;
    return $GLOBALS['providerResponse'];
}
function same($expected, $actual, string $description): void {
    if ($expected !== $actual) throw new RuntimeException($description . ': ' . var_export($actual, true));
    $GLOBALS['passed']++;
}

$GLOBALS['passed'] = 0;
$GLOBALS['pushCalls'] = 0;
$GLOBALS['smsCalls'] = [];
$accepted = ['RetStatus' => 1, 'Value' => '12345678901234567890'];
$GLOBALS['providerResponse'] = $accepted;

same(false, ss_sms_enabled(123), 'Default live state');
putenv('SAFESIZE_SMS_MODE=live');
putenv('SAFESIZE_SMS_DATA_KEY=' . bin2hex(random_bytes(32)));
putenv('SAFESIZE_SMS_USERNAME=test');
putenv('SAFESIZE_SMS_API_KEY=stub');
putenv('SAFESIZE_SMS_OTP_PATTERN=10');
putenv('SAFESIZE_SMS_ALERT_PATTERN=20');
putenv('SAFESIZE_SMS_USERS=123,125');
same(false, ss_sms_enabled(124), 'Blocked account');
same('000001', ss_sms_digits('۰۰۰٠٠١'), 'Persian and Arabic digits');
same('09123456789', ss_sms_phone('+۹۸ ۹۱۲-۳۴۵۶۷۸۹'), 'Mobile normalization');
same(null, ss_sms_phone('00123456789'), 'Reject invalid mobile');
same('0.0000000000000001', ss_sms_decimal('00.0000000000000001'), 'Exact decimals');
same(null, ss_sms_decimal('1e-7'), 'Reject notation unsuitable for provider');

foreach ([
    ['TOUCH', 'long', null, '11', false], ['TOUCH', 'long', '9', '11', true],
    ['TOUCH', 'long', '11', '9', true], ['TOUCH', 'long', null, '10', true],
    ['CROSS_UP', 'long', '9', '10', false], ['CROSS_UP', 'long', '10', '11', true],
    ['CROSS_UP', 'long', null, '11', false], ['CROSS_DOWN', 'long', '10', '9', true],
    ['CROSS_DOWN', 'long', null, '9', false], ['TP', 'long', null, '11', true],
    ['TP', 'short', null, '9', true], ['SL', 'short', null, '11', true],
    ['SL', 'long', null, '9', true], ['SL', 'long', null, '11', false],
] as [$kind, $side, $previous, $quote, $expected]) {
    same($expected, ss_sms_hit(compact('kind', 'side', 'previous') + ['price' => '10'], $quote), $kind);
}

[$result, $code] = ss_sms_start_phone(123, '09123456789');
same(200, $code, 'OTP request');
same(true, $result['verifyPending'], 'Pending OTP');
same(1, $result['sent'], 'Accepted OTP count');
same(false, str_contains(json_encode(ss_sms_load()), '09123456789'), 'No plain phone in storage');
$otp = $GLOBALS['smsCalls'][0]['text'];
same(429, ss_sms_start_phone(123, '09123456789')[1], 'OTP cooldown');
same(404, ss_sms_modify(125, ['action' => 'verify', 'code' => $otp])[1], 'OTP account isolation');
same(400, ss_sms_modify(123, ['action' => 'verify', 'code' => 'invalid'])[1], 'Incorrect OTP');
[$result, $code] = ss_sms_modify(123, ['action' => 'verify', 'code' => $otp]);
same(200, $code, 'Ownership proof');
same('09•••••6789', $result['mobile'], 'Masked phone');
same(400, ss_sms_modify(123, ['action' => 'verify', 'code' => $otp])[1], 'OTP cannot be replayed');

$rule = [
    'action' => 'save', 'id' => '12345678-1234-1234-1234-123456789000', 'revision' => 0,
    'symbol' => 'BTCUSDT', 'type' => 'MARK_PRICE', 'kind' => 'CROSS_UP', 'price' => '95000',
    'channels' => ['app', 'push', 'sms'],
];
same(409, ss_sms_modify(125, $rule)[1], 'Unverified account denied SMS');
same(200, ss_sms_modify(123, $rule)[1], 'Create verified alert');
same(200, ss_sms_modify(123, $rule)[1], 'Idempotent create');
same(409, ss_sms_modify(123, array_replace($rule, ['price' => '99999']))[1], 'Stale create conflict');
ss_sms_evaluate(['BTCUSDT' => ['markPrice' => '94999', 'lastPrice' => '98000']]);
ss_sms_dispatch();
same(1, count($GLOBALS['smsCalls']), 'MARK_PRICE does not fall back to LAST_PRICE');
ss_sms_evaluate([]);
ss_sms_evaluate(['BTCUSDT' => ['markPrice' => '95001', 'lastPrice' => '94000']]);
ss_sms_dispatch();
same(2, count($GLOBALS['smsCalls']), 'Server-only alert produces one SMS');
same('BTCUSDT;صعودی;95001', $GLOBALS['smsCalls'][1]['text'], 'Provider variable order');
same(1, $GLOBALS['pushCalls'], 'Send on existing user push devices');
ss_sms_evaluate(['BTCUSDT' => ['markPrice' => '97000']]);
ss_sms_dispatch();
same(2, count($GLOBALS['smsCalls']), 'Alert not sent twice');
$state = ss_sms_load();
$state['users'][123]['rules'][$rule['id']]['deliveryAt'] = time() - 1;
ss_sms_store($state);
ss_sms_dispatch();
$result = ss_sms_public(ss_sms_load(), 123);
same('delivered', $result['rules'][0]['sms'], 'Record confirmed delivery');
same(2, $result['sent'], 'Accepted alert count');
same(false, isset($result['rules'][0]['receipt']), 'Receipt omitted in browser');
same([], ss_sms_public(ss_sms_load(), 125)['rules'], 'Alert account isolation');
same(200, ss_sms_modify(123, ['action' => 'delete', 'id' => $rule['id'], 'revision' => 1])[1], 'Delete');
same(409, ss_sms_modify(123, $rule)[1], 'A stale retry cannot recreate a deleted alert');

$next = array_replace($rule, ['id' => '12345678-1234-1234-1234-123456789001', 'kind' => 'TOUCH',
    'type' => 'LAST_PRICE', 'channels' => ['sms']]);
same(200, ss_sms_modify(123, $next)[1], 'Second rule');
ss_sms_evaluate(['BTCUSDT' => ['lastPrice' => '95000']]);
$GLOBALS['providerResponse'] = ['RetStatus' => 0, 'Value' => '2'];
ss_sms_dispatch();
$record = ss_sms_public(ss_sms_load(), 123)['rules'][0];
same('retry', $record['sms'], 'Insufficient balance defers alert');
same('insufficient_credit', $record['retryReason'], 'Expose credit problem');
ss_sms_dispatch();
same(3, count($GLOBALS['smsCalls']), 'Global provider pause');
$state = ss_sms_load();
$state['pause'] = 0;
$state['users'][123]['rules'][$next['id']]['next'] = 0;
ss_sms_store($state);
$GLOBALS['providerResponse'] = false;
ss_sms_dispatch();
ss_sms_dispatch();
same(4, count($GLOBALS['smsCalls']), 'No resubmission after ambiguous acceptance');
same('uncertain', ss_sms_public(ss_sms_load(), 123)['rules'][0]['sms'], 'Ambiguous SMS status');

$cap = array_replace($next, ['id' => '12345678-1234-1234-1234-123456789002']);
same(200, ss_sms_modify(123, $cap)[1], 'Create for daily quota test');
$state = ss_sms_load();
$state['day']['alerts'][123] = 5;
ss_sms_store($state);
ss_sms_evaluate(['BTCUSDT' => ['lastPrice' => '95000']]);
ss_sms_dispatch();
same('limit', ss_sms_public(ss_sms_load(), 123)['rules'][1]['sms'], 'Daily send quota');
same(4, count($GLOBALS['smsCalls']), 'Quota prevents billable request');
same(200, ss_sms_modify(123, ['action' => 'removePhone'])[1], 'Disable and remove phone');
same(null, ss_sms_public(ss_sms_load(), 123)['mobile'], 'Hide removed phone');
same([], ss_sms_public(ss_sms_load(), 123)['rules'][0]['channels'], 'SMS disabled across rules');

$GLOBALS['options'] = [];
$GLOBALS['smsCalls'] = [];
putenv('SAFESIZE_SMS_MODE=off');
same(['status' => 'connected', 'smsCredit' => '123.456789012345', 'basePriceRial' => '3130.00'],
    ss_sms_check_connection(), 'Read-only provider check works with sending disabled');
same(0, count($GLOBALS['smsCalls']), 'API health check sends no SMS');
same(null, ss_sms_get_value(['RetStatus'=>0, 'Value'=>'123.456789012345']), 'Reject failed provider response');
same(null, ss_sms_get_value(['RetStatus'=>1, 'Value'=>'not_numeric']), 'Reject malformed credit');

putenv('SAFESIZE_SMS_MODE=pilot');
same(false, ss_sms_enabled(123), 'Pilot rejects configurations with more than one ID');
putenv('SAFESIZE_SMS_USERS=123');
$GLOBALS['providerResponse'] = $accepted;
same(false, ss_sms_enabled(125), 'Pilot blocks any other account');
same(200, ss_sms_start_phone(123, '09123456789')[1], 'Pilot permits a single verification request');
$otp = $GLOBALS['smsCalls'][0]['text'];
$state = ss_sms_load();
$state['users'][123]['otpAt'] = 0;
ss_sms_store($state);
same(429, ss_sms_start_phone(123, '09123456789')[1], 'Pilot OTP cap persists beyond normal cooldown');
same(200, ss_sms_modify(123, ['action' => 'verify', 'code' => $otp])[1], 'Pilot number verification');
same(200, ss_sms_modify(123, $next)[1], 'Pilot first rule');
same(200, ss_sms_modify(123, $cap)[1], 'Pilot second rule retained');
$GLOBALS['providerResponse'] = ['RetStatus' => 0, 'Value' => '6'];
ss_sms_evaluate(['BTCUSDT' => ['lastPrice' => '95000']]);
ss_sms_dispatch();
ss_sms_dispatch();
same(2, count($GLOBALS['smsCalls']), 'Pilot blocks both reattempts and follow-up alert SMS');
$rules = ss_sms_public(ss_sms_load(), 123)['rules'];
same('rejected', $rules[0]['sms'], 'Pilot records original refusal');
same('limit', $rules[1]['sms'], 'Pilot excludes second alert after first attempt');

echo $GLOBALS['passed'] . " assertions passed.\n";
