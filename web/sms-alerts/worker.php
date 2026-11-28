<?php
declare(strict_types=1);

require_once __DIR__ . '/account.php';

// Called inside the hosting scheduler's existing lock, using the same Bitunix response as Web Push.
function ss_sms_pending(): bool {
    foreach (ss_sms_load()['users'] as $user) {
        foreach ($user['rules'] as $rule) {
            if (!isset($rule['hitAt']) && !isset($rule['deletedAt']) && $rule['channels']) return true;
        }
    }
    return false;
}

function ss_sms_evaluate(array $quotes): void {
    $state = ss_sms_load();
    $changed = false;
    $now = time();
    foreach ($state['users'] as &$user) {
        if (($user['otp']['expires'] ?? $now) < $now) {
            unset($user['otp']);
            $changed = true;
        }
        foreach ($user['rules'] as &$rule) {
            if (isset($rule['hitAt']) || isset($rule['deletedAt']) || !$rule['channels']) continue;
            $field = $rule['type'] === 'MARK_PRICE' ? 'markPrice' : 'lastPrice';
            $raw = $quotes[$rule['symbol']][$field] ?? null;
            $quote = ss_sms_decimal(is_int($raw) ? (string)$raw : $raw);
            if ($quote === null) continue;
            $hit = ss_sms_hit($rule, $quote);
            if ($hit) {
                $rule['hitAt'] = $now;
                $rule['hitPrice'] = $quote;
                if (in_array('sms', $rule['channels'], true)) $rule['sms'] = 'queued';
                if (in_array('push', $rule['channels'], true)) $rule['push'] = 'queued';
                $changed = true;
            }
            if (($rule['previous'] ?? null) !== $quote) {
                $rule['previous'] = $quote;
                $changed = true;
            }
        }
        unset($rule);
    }
    unset($user);
    if ($changed) ss_sms_store($state);
}

function ss_sms_claim(string $channel): array {
    return ss_lock(static function () use ($channel) {
        $state = ss_sms_load();
        $now = time();
        $work = [];
        $changed = false;
        foreach ($state['users'] as $uid => &$user) {
            if ($channel === 'sms' && ($user['otp']['expires'] ?? $now) < $now) {
                unset($user['otp']);
                $changed = true;
            }
            foreach ($user['rules'] as $id => &$rule) {
                if ($channel === 'sms' && ($rule['deletedAt'] ?? $now) < $now - 604800) {
                    unset($user['rules'][$id]);
                    $changed = true;
                    continue;
                }
                $status = $rule[$channel] ?? '';
                if ($status === 'sending' && ($rule[$channel . 'At'] ?? 0) < $now - 90) {
                    $rule[$channel] = 'uncertain';
                    $changed = true;
                    continue;
                }
                if ($channel === 'receipt') {
                    if (($rule['sms'] ?? '') !== 'accepted' || ($rule['deliveryAt'] ?? 0) > $now) continue;
                    if ($now - $rule['hitAt'] >= 86400) {
                        $rule['sms'] = 'delivery_unknown';
                        unset($rule['receipt']);
                        $changed = true;
                    } elseif (!$work && ss_sms_enabled($uid)) {
                        $rule['deliveryAt'] = $now + 300;
                        $work = ['uid' => $uid, 'rule' => $rule];
                        $changed = true;
                    }
                    continue;
                }
                if (isset($rule['deletedAt']) || !in_array($status, ['queued', 'retry'], true)) continue;
                if ($now - $rule['hitAt'] >= SS_SMS_EXPIRY) {
                    $rule[$channel] = 'expired';
                    $changed = true;
                    continue;
                }
                if ($work || ($channel === 'sms' && ($rule['next'] ?? 0) > $now)) continue;
                if ($channel === 'sms') {
                    if (!ss_sms_enabled($uid) || !isset($user['phone']) ||
                        ($rule['phoneRef'] ?? '') !== $user['phone']['ref']) {
                        $rule['sms'] = 'cancelled';
                        $changed = true;
                        continue;
                    }
                    if ($state['pause'] > $now) continue;
                    if (ss_sms_pilot() && !empty($user['pilotAlert'])) {
                        $rule['sms'] = 'limit';
                        $changed = true;
                        continue;
                    }
                    $day = &$state['day'];
                    if ($day['total'] >= SS_SMS_TOTAL_DAY || ($day['alerts'][$uid] ?? 0) >= SS_SMS_ATTEMPTS_DAY) {
                        $rule['sms'] = 'limit';
                        $changed = true;
                        continue;
                    }
                    $work['phone'] = ss_sms_open($user['phone']['sealed']);
                    if (ss_sms_pilot()) $user['pilotAlert'] = true;
                    $day['total']++;
                    $day['alerts'][$uid] = ($day['alerts'][$uid] ?? 0) + 1;
                    $rule['tries'] = ($rule['tries'] ?? 0) + 1;
                }
                $rule[$channel] = 'sending';
                $rule[$channel . 'At'] = $now;
                $work += ['uid' => $uid, 'rule' => $rule];
                $changed = true;
            }
            unset($rule);
        }
        unset($user);
        if ($changed) ss_sms_store($state);
        return [$work, 200];
    }, 0);
}

function ss_sms_finish(array $work, string $channel, array $outcome): void {
    ss_lock(static function () use ($work, $channel, $outcome) {
        $state = ss_sms_load();
        $id = $work['rule']['id'];
        $uid = $work['uid'];
        if (!isset($state['users'][$uid]['rules'][$id])) return [[], 200];
        $rule = &$state['users'][$uid]['rules'][$id];
        if ($channel === 'receipt') {
            if (($rule['receipt'] ?? '') !== ($work['rule']['receipt'] ?? '')) return [[], 200];
            $rule['sms'] = $outcome['status'];
            unset($rule['receipt']);
        } else {
            if (($rule[$channel] ?? '') !== 'sending' || $rule[$channel . 'At'] !== $work['rule'][$channel . 'At']) {
                return [[], 200];
            }
            $status = $outcome['status'];
            if ($status === 'insufficient_credit') $state['pause'] = time() + 300;
            if (ss_sms_pilot() && $status === 'retry') $status = 'rejected';
            if (!ss_sms_pilot() && in_array($status, ['insufficient_credit', 'retry'], true) && $rule['tries'] < 3) {
                $rule['retryReason'] = $status;
                $rule['next'] = time() + ($status === 'insufficient_credit' ? 300 : 120);
                $status = 'retry';
            }
            if ($status !== 'retry') unset($rule['retryReason']);
            $rule[$channel] = $status === 'retry' && $rule['tries'] >= 3 ? 'rejected' : $status;
            if (isset($outcome['receipt'])) {
                $state['users'][$uid]['sent'] = ($state['users'][$uid]['sent'] ?? 0) + 1;
                $rule['receipt'] = $outcome['receipt'];
                $rule['deliveryAt'] = time() + 60;
            }
        }
        ss_sms_store($state);
        return [[], 200];
    });
}

function ss_sms_send_push(array $work): string {
    $devices = array_filter(ss_devices(), static fn($d) => ($d['uid'] ?? null) === $work['uid']);
    if (!$devices) return 'no_device';
    $rule = $work['rule'];
    $message = [
        'title' => 'SafeSize | هشدار قیمت',
        'body' => implode(' · ', ss_sms_alert_fields($rule)),
        'tag' => 'ss-account-' . $rule['id'],
    ];
    $accepted = 0;
    $key = ss_vapid();
    foreach ($devices as $device) {
        $code = ss_send($device['subscription'], $message, $key);
        if ($code >= 200 && $code < 300) $accepted++;
    }
    return $accepted === count($devices) ? 'accepted' : ($accepted ? 'partial' : 'rejected');
}

function ss_sms_dispatch(): void {
    // One job per channel per scheduler invocation. Network requests run outside the shared lock.
    [$sms, $status] = ss_sms_claim('sms');
    if ($status === 200 && $sms) {
        $outcome = ss_sms_send($sms['phone'], 'ALERT_PATTERN', ss_sms_alert_fields($sms['rule']));
        ss_sms_finish($sms, 'sms', $outcome);
    }
    [$push, $status] = ss_sms_claim('push');
    if ($status === 200 && $push) {
        ss_sms_finish($push, 'push', ['status' => ss_sms_send_push($push)]);
    }
    [$delivery, $status] = ss_sms_claim('receipt');
    if ($status === 200 && $delivery && ($value = ss_sms_delivery($delivery['rule']['receipt'])) !== null) {
        ss_sms_finish($delivery, 'receipt', ['status' => $value]);
    }
}
