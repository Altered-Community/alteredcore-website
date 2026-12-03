<?php
// card-scan — list of page slugs on which the floating scan button is displayed.
// Add or remove slugs to control where the button appears.
// Slugs match the URL segment after /pages/ (e.g. "cards" for /pages/cards).
return [
    'pages' => [
        //'cards',
    ],
    // Universal QR resolver on qr.alteredcore.org. Receives ?q=<raw QR content>,
    // applies all rules server-side (see api.php / config.php there) and returns {"ref":...}.
    // CORS-open, so the browser calls it directly. Change here if the endpoint moves.
    'api_url' => 'https://qr.altered.re/api.php',
];
