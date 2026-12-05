<?php
// Regression tests for features/hidden-creatures (WPF-005).

require_once dirname(__DIR__) . '/inc/functions.php';

$existing = [
    'creatures' => ['cotton' => ['name_en' => 'Cotton']],
    'spots'     => ['home'   => ['creature' => 'cotton']],
];

// Edit-only admin submitting is_new=0 with a non-existent id MUST still require 'create'.
assertSame('create', hcRequiredAdminPermission('creature', 'brand-new', $existing), 'new creature id requires create permission');
assertSame('edit',   hcRequiredAdminPermission('creature', 'cotton', $existing),    'existing creature id requires edit permission');
assertSame('create', hcRequiredAdminPermission('spot', 'new-spot', $existing),      'new spot id requires create permission');
assertSame('edit',   hcRequiredAdminPermission('spot', 'home', $existing),          'existing spot id requires edit permission');
assertSame('delete', hcRequiredAdminPermission('creature-delete', 'cotton', $existing), 'creature-delete requires delete permission');
assertSame('delete', hcRequiredAdminPermission('spot-delete', 'home', $existing),       'spot-delete requires delete permission');
assertSame('none',   hcRequiredAdminPermission('unknown', 'home', $existing),           'unknown action denied');
