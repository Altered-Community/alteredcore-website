<?php
// Listmonk (newsletter.altered.re) client for the "Newsletter" block of the
// account page and the homepage "Stay informed" form: reads and changes the
// subscription of ONE e-mail address to the two language lists
// (LISTMONK_LIST_EN / LISTMONK_LIST_FR, the numeric list ids -- not the UUIDs).
//
// Disabled when LISTMONK_URL is empty or undefined: the account page then shows
// no newsletter block, and the homepage form falls back to the local
// newsletter_sub table. The API user needs a Listmonk role with
// subscribers:get_all, subscribers:manage, subscribers:sql_query (the lookup by
// e-mail is an SQL expression) and lists:get_all / lists:manage_all, plus
// campaigns:get_all / campaigns:manage_all for the news e-mails
// (listmonkSaveNewsCampaign, admin/news-newsletter.php).
//
// Every call returns null on a transport or API error (logged), so a Listmonk
// outage only hides the block instead of breaking the page.

function listmonkEnabled(): bool
{
    return defined('LISTMONK_URL') && LISTMONK_URL !== ''
        && defined('LISTMONK_API_USER') && defined('LISTMONK_API_TOKEN')
        && defined('LISTMONK_LIST_EN') && defined('LISTMONK_LIST_FR');
}

/**
 * Opt-in double opt-in flag (`LISTMONK_DOUBLE_OPT_IN`, defaults to `false` so
 * existing single opt-in confirmation copy and Listmonk single opt-in lists
 * stay unchanged until operators flip it in `config.local.php`).
 */
function listmonkDoubleOptIn(): bool
{
    return defined('LISTMONK_DOUBLE_OPT_IN') && (bool)LISTMONK_DOUBLE_OPT_IN;
}

function listmonkListIds(): array
{
    return [(int)LISTMONK_LIST_EN, (int)LISTMONK_LIST_FR];
}

/** @return array|null decoded JSON body, null on any error */
function listmonkRequest(string $method, string $path, ?array $payload = null)
{
    require_once __DIR__ . '/service-client.php';

    $url     = rtrim(LISTMONK_URL, '/') . $path;
    $headers = [
        'Accept: application/json',
        'Content-Type: application/json',
        'Authorization: Basic ' . base64_encode(LISTMONK_API_USER . ':' . LISTMONK_API_TOKEN),
    ];
    $body = $payload !== null ? json_encode($payload) : null;
    $req  = new AcHttpRequest($method, $url, $headers, $body, 5, 3, false, null, null, false, true);
    $res  = AcServiceClient::default()->send($req);

    if ($res->curlError !== '' || $res->status < 200 || $res->status >= 300) {
        $logPath = (string)strtok($path, '?');
        error_log("listmonk: $method $logPath failed ({$res->status}) " . ($res->curlError !== '' ? $res->curlError : substr((string)$res->body, 0, 300)));
        return null;
    }
    return $res->json() ?? [];
}

/**
 * The subscriber holding $email, or [] when there is none; null on error.
 * Keys: id, status (enabled|blocklisted), subscribed (bool: confirmed or
 * unconfirmed on one of the two lists).
 */
function listmonkFindSubscriber(string $email)
{
    $email = strtolower(trim($email));
    if ($email === '' || strlen($email) > 254 || strpos($email, '\\') !== false || strpos($email, "\0") !== false || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
        return [];
    }
    // `query` is an SQL expression: quote the validated e-mail as an SQL string literal.
    $literal = "'" . str_replace("'", "''", $email) . "'";
    $res = listmonkRequest('GET', '/api/subscribers?per_page=1&query='
        . rawurlencode("subscribers.email = $literal"));
    if ($res === null) {
        return null;
    }
    $sub = $res['data']['results'][0] ?? null;
    if (!$sub) {
        return [];
    }
    $subscribed = false;
    $pending    = false;
    foreach ($sub['lists'] ?? [] as $list) {
        if (!in_array((int)$list['id'], listmonkListIds(), true)) {
            continue;
        }
        $subStatus = (string)($list['subscription_status'] ?? '');
        if ($subStatus === 'confirmed') {
            $subscribed = true;
        } elseif ($subStatus === 'unconfirmed') {
            $pending = true;
        }
    }
    return [
        'id'         => (int)$sub['id'],
        'status'     => $sub['status'],
        'subscribed' => $subscribed,
        'pending'    => $pending && !$subscribed,
    ];
}

/**
 * Subscribes $email to the list of $lang ('fr' -> FR, anything else -> EN).
 * Defaults to single opt-in (`preconfirm_subscriptions: true`) unless
 * `LISTMONK_DOUBLE_OPT_IN` is enabled (or `$doubleOptIn` is explicitly `true`),
 * in which case the subscriber is added as `unconfirmed` so Listmonk sends its
 * confirmation email (requires double opt-in lists in Listmonk).
 * Returns 'subscribed', 'pending' (double opt-in confirmation sent), 'already'
 * (already on one of the two lists), 'blocklisted' or 'error'.
 */
function listmonkSubscribe(string $email, string $name, string $lang, array $attribs, ?bool $doubleOptIn = null): string
{
    $useDoubleOptIn = $doubleOptIn ?? listmonkDoubleOptIn();
    $listId = $lang === 'fr' ? (int)LISTMONK_LIST_FR : (int)LISTMONK_LIST_EN;
    $sub = listmonkFindSubscriber($email);
    if ($sub === null) {
        return 'error';
    }
    if (($sub['status'] ?? '') === 'blocklisted') {
        return 'blocklisted';
    }
    if (!empty($sub['subscribed'])) {
        return 'already';
    }
    if (!$sub) {
        $ok = listmonkRequest('POST', '/api/subscribers', [
            'email'                    => strtolower($email),
            'name'                     => $name,
            'status'                   => 'enabled',
            'lists'                    => [$listId],
            'attribs'                  => $attribs,
            'preconfirm_subscriptions' => !$useDoubleOptIn,
        ]) !== null;
    } else {
        $ok = listmonkRequest('PUT', '/api/subscribers/lists', [
            'ids'             => [$sub['id']],
            'action'          => 'add',
            'target_list_ids' => [$listId],
            'status'          => $useDoubleOptIn ? 'unconfirmed' : 'confirmed',
        ]) !== null;
    }
    if (!$ok) {
        return 'error';
    }
    return $useDoubleOptIn ? 'pending' : 'subscribed';
}

/**
 * Saves the e-mail of news $newsId in $lang as a draft campaign: creates it, or
 * updates the draft this news already has in that language (re-generating it
 * after editing the news). Never sends anything: sending is done from Listmonk.
 * Needs LISTMONK_TEMPLATE_ID (a passthrough template) and the
 * campaigns:get_all / campaigns:manage_all permissions.
 *
 * Campaigns are found by their tags (news-<id> and the language), not by name.
 * The name ends with the newsletter number, "title – Newsletter #N": N counts
 * the news whose e-mail was sent (running, paused or finished campaign), so the
 * many drafts never sent do not raise it, and both languages of one news share
 * it. A draft takes the next number; a news already sent in one language keeps
 * its number for the other. A draft saved before another newsletter goes out
 * keeps its old number until it is saved again.
 *
 * Returns ['id' => int, 'number' => int, 'updated' => bool], or ['error' => message].
 */
function listmonkSaveNewsCampaign(int $newsId, string $lang, string $title, int $listId, string $body): array
{
    if (!defined('LISTMONK_TEMPLATE_ID') || (int)LISTMONK_TEMPLATE_ID <= 0) {
        return ['error' => 'LISTMONK_TEMPLATE_ID is not configured.'];
    }
    $res = listmonkRequest('GET', '/api/campaigns?no_body=true&per_page=all');
    if ($res === null) {
        return ['error' => 'Listmonk did not answer (see the PHP error log).'];
    }

    $tag      = 'news-' . $newsId;
    $sent     = ['running', 'paused', 'finished'];
    $existing = null;
    $sentNews = [];   // tag => number in the name, of every news with a sent e-mail
    foreach ($res['data']['results'] ?? [] as $c) {
        $tags = $c['tags'] ?? [];
        // Drafts saved before the tags were used: "[news #<id> <lang>] title".
        if (!$tags && preg_match('/^\[news #(\d+) (en|fr)\]/', $c['name'] ?? '', $m)) {
            $tags = ['news-' . $m[1], $m[2]];
        }
        if (in_array($tag, $tags, true) && in_array($lang, $tags, true)) {
            $existing = $c;
        }
        if (in_array($c['status'] ?? '', $sent, true)) {
            foreach ($tags as $t) {
                if (strpos($t, 'news-') === 0) {
                    // Last "Newsletter #N" of the name (a title may contain one too).
                    $sentNews[$t] = preg_match('/.*Newsletter #(\d+)/s', $c['name'] ?? '', $m) ? (int)$m[1] : 0;
                }
            }
        }
    }
    if ($existing && !in_array($existing['status'] ?? '', ['draft', 'scheduled'], true)) {
        return ['error' => "The campaign \"{$existing['name']}\" is {$existing['status']}: left untouched."];
    }

    $number = !empty($sentNews[$tag]) ? $sentNews[$tag] : count(array_diff_key($sentNews, [$tag => 0])) + 1;
    $safeSubject = str_replace('{{', '{{ "{{" }}', $title);
    $payload = [
        'name'         => $title . ' – Newsletter #' . $number,
        'subject'      => $safeSubject,
        'lists'        => [$listId],
        'type'         => 'regular',
        'content_type' => 'html',
        'body'         => $body,
        'messenger'    => 'email',
        'template_id'  => (int)LISTMONK_TEMPLATE_ID,
        'tags'         => [$tag, $lang],
    ];
    $saved = $existing
        ? listmonkRequest('PUT', '/api/campaigns/' . (int)$existing['id'], $payload)
        : listmonkRequest('POST', '/api/campaigns', $payload);
    if ($saved === null) {
        return ['error' => 'Listmonk refused the campaign (see the PHP error log).'];
    }
    return ['id' => (int)($saved['data']['id'] ?? $existing['id'] ?? 0), 'number' => $number, 'updated' => (bool)$existing];
}

/** Unsubscribes $email from both lists; true when there was nothing to do. */
function listmonkUnsubscribe(string $email): bool
{
    $sub = listmonkFindSubscriber($email);
    if ($sub === null) {
        return false;
    }
    if (!$sub) {
        return true;
    }
    return listmonkRequest('PUT', '/api/subscribers/lists', [
        'ids'             => [$sub['id']],
        'action'          => 'unsubscribe',
        'target_list_ids' => listmonkListIds(),
    ]) !== null;
}
