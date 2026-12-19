<?php
initLang();
$payload = spaSiteBootstrapPayload(false);
if (session_status() === PHP_SESSION_ACTIVE) {
    session_write_close();
}
apiReply(200, $payload);
