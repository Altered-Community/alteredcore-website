<?php
// Regression guardrails for the news editor unsaved-changes guard.
//
// Background: admin/includes/header.php renders sidebar forms (View-as preview and logout)
// before the page body, so document.querySelector('form') matched a sidebar form instead
// of the news edit form and clicking Save left _saving = false, triggering beforeunload.

$root = dirname(__DIR__);
$src  = (string)file_get_contents($root . '/admin/news-edit.php');

assertTrue(str_contains($src, '<form id="news-edit-form"'), 'news-edit.php gives the edit form id="news-edit-form"');
assertTrue(str_contains($src, "document.getElementById('news-edit-form')"), 'news-edit.php looks up #news-edit-form explicitly');
assertTrue(str_contains($src, "newsForm.addEventListener('submit', function () { _saving = true; })"), 'news-edit.php attaches _saving submit handler to #news-edit-form');
assertTrue(str_contains($src, 'newsForm.querySelector(\'[name="csrf_token"]\')'), 'news-edit.php scopes csrf_token lookup to #news-edit-form');
assertSame(false, str_contains($src, "document.querySelector('form')"), 'news-edit.php does not use bare document.querySelector(\'form\')');
assertSame(false, str_contains($src, 'document.querySelector(\'[name="csrf_token"]\')'), 'news-edit.php does not use bare document.querySelector(\'[name="csrf_token"]\')');
