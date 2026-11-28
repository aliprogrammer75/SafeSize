<?php
declare(strict_types=1);

const SS_SMS_KINDS = ['TOUCH', 'CROSS_UP', 'CROSS_DOWN', 'TP', 'SL'];
const SS_SMS_CHANNELS = ['app', 'push', 'sms'];

function ss_sms_decimal(mixed $value): ?string {
    if (!is_string($value) || !preg_match('/^[0-9]{1,20}(?:\.[0-9]{1,16})?$/D', $value)) return null;
    [$whole, $fraction] = array_pad(explode('.', $value, 2), 2, '');
    $whole = ltrim($whole, '0') ?: '0';
    $fraction = rtrim($fraction, '0');
    if ($whole === '0' && $fraction === '') return null;
    return $whole . ($fraction === '' ? '' : '.' . $fraction);
}

function ss_sms_compare(string $a, string $b): int {
    [$one, $fractionOne] = array_pad(explode('.', $a, 2), 2, '');
    [$two, $fractionTwo] = array_pad(explode('.', $b, 2), 2, '');
    return (strlen($one) <=> strlen($two)) ?: (strcmp($one, $two) ?: strcmp(
        str_pad($fractionOne, 16, '0'), str_pad($fractionTwo, 16, '0')));
}

function ss_sms_rule(array $input): ?array {
    $id = $input['id'] ?? null;
    $symbol = $input['symbol'] ?? null;
    $type = $input['type'] ?? null;
    $kind = $input['kind'] ?? null;
    $side = $input['side'] ?? '';
    $price = ss_sms_decimal($input['price'] ?? null);
    $channels = $input['channels'] ?? null;
    if (!is_string($id) || !preg_match('/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/D', $id) ||
        !is_string($symbol) || !preg_match('/^[A-Z0-9]{2,20}USDT$/D', $symbol) ||
        !in_array($type, ['LAST_PRICE', 'MARK_PRICE'], true) ||
        !in_array($kind, SS_SMS_KINDS, true) || $price === null ||
        (in_array($kind, ['TP', 'SL'], true) && !in_array($side, ['long', 'short'], true)) ||
        !is_array($channels) || count($channels) < 1 || count($channels) > 3) return null;
    foreach ($channels as $channel) {
        if (!in_array($channel, SS_SMS_CHANNELS, true)) return null;
    }
    $channels = array_values(array_intersect(SS_SMS_CHANNELS, $channels));
    if (!in_array($kind, ['TP', 'SL'], true)) $side = '';
    return compact('id', 'symbol', 'type', 'kind', 'side', 'price', 'channels');
}

function ss_sms_hit(array $rule, string $quote): bool {
    $current = ss_sms_compare($quote, $rule['price']);
    $previous = $rule['previous'] ?? null;
    $before = $previous === null ? null : ss_sms_compare($previous, $rule['price']);
    return match ($rule['kind']) {
        'TOUCH' => $current === 0 || ($before !== null && $before * $current < 0),
        'CROSS_UP' => $before !== null && $before <= 0 && $current > 0,
        'CROSS_DOWN' => $before !== null && $before >= 0 && $current < 0,
        'TP' => $rule['side'] === 'long' ? $current >= 0 : $current <= 0,
        'SL' => $rule['side'] === 'long' ? $current <= 0 : $current >= 0,
    };
}

function ss_sms_alert_fields(array $rule): array {
    $kind = match ($rule['kind']) {
        'TOUCH' => 'قیمت',
        'CROSS_UP' => 'صعودی',
        'CROSS_DOWN' => 'نزولی',
        'TP' => 'حد سود',
        'SL' => 'حد ضرر',
    };
    return [$rule['symbol'], $kind, $rule['hitPrice']];
}
