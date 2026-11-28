<?php
declare(strict_types=1);

// REST contract ported from the earlier SafeSize Node adapter (ui-bitunix-v1).
function ss_sms_setting(string $name): string {
    $name = 'SAFESIZE_SMS_' . $name;
    if (defined($name)) return trim((string)constant($name));
    $env = getenv($name);
    return trim((string)($env !== false ? $env : (ss_sms_private_settings()[$name] ?? '')));
}

function ss_sms_private_settings(): array {
    static $settings;
    if (isset($settings)) return $settings;
    $settings = [];
    $root = defined('ABSPATH') ? realpath(ABSPATH) : false;
    if (!$root) return $settings;
    $path = dirname($root) . '/safesize-sms.ini';
    if (!is_file($path) || is_link($path)) return $settings;
    $permissions = fileperms($path);
    $size = filesize($path);
    if ($permissions === false || ($permissions & 077) !== 0 || $size === false || $size > 4096) return $settings;
    $data = @parse_ini_file($path, false, INI_SCANNER_RAW);
    if (is_array($data)) $settings = $data;
    return $settings;
}

function ss_sms_pilot(): bool {
    return ss_sms_setting('MODE') === 'pilot';
}

function ss_sms_enabled(int $uid): bool {
    if (!in_array(ss_sms_setting('MODE'), ['pilot', 'live'], true) || !ss_sms_key() ||
        ss_sms_setting('USERNAME') === '' || ss_sms_setting('API_KEY') === '') return false;
    foreach (['OTP_PATTERN', 'ALERT_PATTERN'] as $name) {
        if (!preg_match('/^[1-9][0-9]{0,9}$/D', ss_sms_setting($name)) ||
            (int)ss_sms_setting($name) > 2147483647) return false;
    }
    $users = ss_sms_setting('USERS');
    if (ss_sms_pilot()) return $uid > 0 && (string)$uid === $users;
    return in_array((string)$uid, preg_split('/\s*,\s*/', $users), true) || $users === '*';
}

function ss_sms_key(): ?string {
    $value = ss_sms_setting('DATA_KEY');
    return preg_match('/^[a-f0-9]{64}$/Di', $value) ? hex2bin($value) : null;
}

function ss_sms_phone(mixed $input): ?string {
    if (!is_string($input) || strlen($input) > 80) return null;
    $input = preg_replace('/[\s\-]/u', '', ss_sms_digits($input));
    $input = preg_replace('/^(?:\+98|0098|98)(9[0-9]{9})$/D', '0$1', $input ?? '');
    return preg_match('/^09[0-9]{9}$/D', $input) ? $input : null;
}

function ss_sms_digits(string $value): string {
    return strtr($value, array_combine(
        preg_split('//u', '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', -1, PREG_SPLIT_NO_EMPTY),
        str_split('01234567890123456789')
    ));
}

function ss_sms_seal(string $phone): string {
    $iv = random_bytes(12);
    $cipher = openssl_encrypt($phone, 'aes-256-gcm', ss_sms_key(), OPENSSL_RAW_DATA, $iv, $tag, 'SafeSize phone v1');
    if ($cipher === false || strlen($tag) !== 16) throw new RuntimeException('phone encryption');
    return base64_encode($iv . $tag . $cipher);
}

function ss_sms_open(string $sealed): string {
    $packed = base64_decode($sealed, true);
    $key = ss_sms_key();
    if (!$key || $packed === false || strlen($packed) !== 39) throw new RuntimeException('phone encryption');
    $phone = openssl_decrypt(substr($packed, 28), 'aes-256-gcm', $key, OPENSSL_RAW_DATA,
        substr($packed, 0, 12), substr($packed, 12, 16), 'SafeSize phone v1');
    if (!is_string($phone) || ss_sms_phone($phone) !== $phone) throw new RuntimeException('phone encryption');
    return $phone;
}

function ss_sms_mac(string $purpose, string $value): string {
    $key = ss_sms_key();
    if (!$key) throw new RuntimeException('phone encryption');
    return hash_hmac('sha256', $purpose . ':' . $value, $key);
}

function ss_sms_provider(string $method, array $fields): ?array {
    $response = wp_safe_remote_post('https://rest.payamak-panel.com/api/SendSMS/' . $method, [
        'timeout' => 6,
        'redirection' => 0,
        'sslverify' => true,
        'limit_response_size' => 8192,
        'headers' => ['Content-Type' => 'application/x-www-form-urlencoded'],
        'body' => http_build_query([
            'username' => ss_sms_setting('USERNAME'),
            'password' => ss_sms_setting('API_KEY'),
        ] + $fields),
    ]);
    if (is_wp_error($response) || (int)wp_remote_retrieve_response_code($response) !== 200) return null;
    $body = json_decode(wp_remote_retrieve_body($response), true, 8, JSON_BIGINT_AS_STRING);
    return is_array($body) ? $body : null;
}

function ss_sms_send(string $phone, string $pattern, array $fields): array {
    $body = ss_sms_provider('BaseServiceNumber', [
        'to' => $phone, 'bodyId' => ss_sms_setting($pattern), 'text' => implode(';', $fields),
    ]);
    $value = $body['Value'] ?? null;
    $status = $body['RetStatus'] ?? null;
    if (!is_scalar($status)) return ['status' => 'uncertain'];
    if ((is_string($value) || is_int($value)) && (string)$status === '1' &&
        preg_match('/^[1-9][0-9]{15,29}$/D', (string)$value)) {
        return ['status' => 'accepted', 'receipt' => (string)$value];
    }
    $code = is_scalar($value) ? (string)$value : '';
    if ($code === '2') return ['status' => 'insufficient_credit'];
    if (in_array($code, ['6', '19'], true)) return ['status' => 'retry'];
    if (in_array($code, ['0', '-1', '-2', '-3', '-4', '-5', '-7', '-10', '-108', '-109', '-110', '-111',
        '7', '10', '11', '12', '16', '17', '18', '35'], true)) {
        return ['status' => 'rejected', 'code' => (int)$code];
    }
    // A timeout or unrecognized response can occur after acceptance.
    return ['status' => 'uncertain'];
}

function ss_sms_delivery(string $receipt): ?string {
    $body = ss_sms_provider('GetDeliveries2', ['recId' => $receipt]);
    if ((string)($body['RetStatus'] ?? '') !== '1' || !is_scalar($body['Value'] ?? null)) return null;
    return match ((string)$body['Value']) {
        '1' => 'delivered',
        '-1', '2', '3', '5', '16', '35', '300', '500' => 'undelivered',
        default => null,
    };
}

function ss_sms_check_connection(): array {
    if (ss_sms_setting('USERNAME') === '' || ss_sms_setting('API_KEY') === '') {
        return ['status' => 'credentials_missing'];
    }
    $credit = ss_sms_provider('GetCredit', []);
    $value = ss_sms_get_value($credit);
    if ($value === null) {
        $code = $credit['Value'] ?? null;
        return ['status' => 'credit_check_failed'] +
            (is_scalar($code) && in_array((string)$code, ['-108', '-109', '-110', '-111'], true)
                ? ['providerCode' => (int)$code] : []);
    }
    $price = ss_sms_get_value(ss_sms_provider('GetBasePrice', []));
    return ['status' => 'connected', 'smsCredit' => $value, 'basePriceRial' => $price];
}

function ss_sms_get_value(?array $response): ?string {
    $value = $response['Value'] ?? null;
    if (!in_array($response['RetStatus'] ?? null, [1, '1'], true) || !is_scalar($value)) return null;
    $value = (string)$value;
    return preg_match('/^[0-9]{1,12}(?:\.[0-9]{1,18})?$/D', $value) ? $value : null;
}
