#!/usr/bin/env python3
"""Build a SafeSize deployment candidate from a fresh, private index.php backup."""

from argparse import ArgumentParser
from pathlib import Path


def replace_once(source, old, new):
    if source.count(old) != 1:
        raise ValueError(f"Expected a single SafeSize source anchor: {old[:80]!r}")
    return source.replace(old, new, 1)


def php_module(folder, name):
    source = (folder / name).read_text(encoding="utf-8")
    header = "<?php\ndeclare(strict_types=1);\n"
    if not source.startswith(header):
        raise ValueError(f"Expected PHP module header in {name}")
    return "\n".join(line for line in source[len(header):].splitlines()
                     if not line.startswith("require_once __DIR__ . "))


def build(source):
    folder = Path(__file__).resolve().parent
    modules = "\n".join(php_module(folder, name)
                        for name in ("provider.php", "rules.php", "account.php", "worker.php"))
    page = (folder / "alerts.html").read_text(encoding="utf-8").rstrip()
    javascript = (folder / "alerts.js").read_text(encoding="utf-8").rstrip()
    replacements = [
        (
            "declare(strict_types=1);\n",
            "declare(strict_types=1);\n" + modules + "\n",
        ),
        (
            "if (($_GET['push']??'')==='1') {",
            "$ss_account_alerts = ($_GET['account-alerts'] ?? '') === '1';\n"
            "$ss_sms_check = PHP_SAPI === 'cli' && ($argv[1] ?? '') === '--safesize-sms-check';\n"
            "if ($ss_sms_check || $ss_account_alerts || (($_GET['push']??'')==='1')) {",
        ),
        (
            "function ss_cron(){",
            "function ss_alert_cron(){\n"
            " [$result,$status]=ss_lock('ss_cron',0);\n"
            " if($status!==409){try{ss_sms_dispatch();}catch(Throwable $e){error_log('SafeSize account alert dispatch error');}}\n"
            " return [$result,$status];\n"
            "}\n"
            "function ss_cron(){",
        ),
        (
            " if(!$pending){update_option(SS_PH,",
            " try{$pending=$pending||ss_sms_pending();}catch(Throwable $e){error_log('SafeSize account alert storage error');}\n"
            " if(!$pending){update_option(SS_PH,",
        ),
        (
            " $v=ss_vapid();$attempts=0;",
            " try{ss_sms_evaluate($quotes);}catch(Throwable $e){error_log('SafeSize account alert evaluation error');}\n"
            " if(!$devices){$h['status']='ok';update_option(SS_PH,$h,false);return [$h,200];}\n"
            " $v=ss_vapid();$attempts=0;",
        ),
        (
            " if ($ss_local_cron) { [$d,$status]=ss_lock('ss_cron',0);",
            " if ($ss_sms_check) {\n"
            "  $result=ss_sms_check_connection();\n"
            "  echo wp_json_encode($result).PHP_EOL;\n"
            "  exit($result['status']==='connected'?0:1);\n"
            " }\n"
            " if ($ss_account_alerts) { ss_sms_route(); exit; }\n"
            " if ($ss_local_cron) { [$d,$status]=ss_alert_cron();",
        ),
        (
            "403);[$d,$status]=ss_lock('ss_cron',0);wp_send_json($d,$status);",
            "403);[$d,$status]=ss_alert_cron();wp_send_json($d,$status);",
        ),
        (
            r"        preg_match_all('~<script>([\\s\\S]*?)</script>~', $original, $oldScripts);",
            "        $ssAccountAlertHTML=<<<'SS_ACCOUNT_ALERT_HTML'\n" + page + "\nSS_ACCOUNT_ALERT_HTML;\n"
            "        $ssAccountAlertJS=<<<'SS_ACCOUNT_ALERT_JS'\n" + javascript + "\nSS_ACCOUNT_ALERT_JS;\n"
            """        $ssAccountAlertDialog='~(<dialog id="alert-modal">[\\s\\S]*?)(</dialog>)~';
        $ssAccountAlertHook='window.ChartNative = {';
        $ssAccountAlertMenu="function alertMenu(initial, chosenDelivery='local'){";
        if (preg_match_all($ssAccountAlertDialog,$html)===1 &&
            substr_count($html,$ssAccountAlertHook)===1 && substr_count($html,$ssAccountAlertMenu)===1 &&
            substr_count($html,'function pushSupported(){')===1) {
        $html=preg_replace_callback($ssAccountAlertDialog,
            static fn($m)=>$m[1].$ssAccountAlertHTML.$m[2],$html,1);
        $html=str_replace($ssAccountAlertHook,
            "installAccountAlerts();\\n".$ssAccountAlertHook,$html);
        $html=str_replace('function pushSupported(){',$ssAccountAlertJS."\\n".'function pushSupported(){',$html);
        $html=str_replace($ssAccountAlertMenu,$ssAccountAlertMenu."\\n".<<<'SS_ACCOUNT_ALERT_MENU'
 if(window.SafeSizeAccountAlerts && chosenDelivery==='local'){
  const price=initial??lastPickedPrice??chart?.getDataList()?.at(-1)?.close;
  if(window.SafeSizeAccountAlerts.open(Number.isFinite(+price)&&+price>0?formatValue(+price):'')){
   closeSheet();
   return;
  }
 }
SS_ACCOUNT_ALERT_MENU
        ,$html);
        } else {
            error_log('SafeSize account alert markup anchors changed');
        }
""" + r"        preg_match_all('~<script>([\\s\\S]*?)</script>~', $original, $oldScripts);",
        ),
    ]
    for old, new in replacements:
        source = replace_once(source, old, new)
    return source


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="WordPress-hosted SafeSize index.php backup")
    parser.add_argument("output", type=Path, help="New candidate file")
    args = parser.parse_args()
    if args.source.resolve() == args.output.resolve():
        parser.error("source and output must differ")
    candidate = build(args.source.read_bytes().decode("utf-8"))
    with args.output.open("xb") as target:
        target.write(candidate.encode("utf-8"))
