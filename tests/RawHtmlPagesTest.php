<?php
// Pages written in raw HTML (contest forms, data dashboards) must survive the CMS editor.

require_once dirname(__DIR__) . '/admin/includes/content-sanitize.php';

$contestPage = '<style>.vote{color:var(--ac-color-text)}</style><canvas id="c"></canvas><select><option>A</option></select>'
    . '<input type="radio"><button onclick="vote()">Vote</button><script>vote()</script>';

assertSame(
    ['<style>' => 1, '<canvas>' => 1, '<select>' => 1, '<input>' => 1, '<script>' => 1, 'onclick, onchange…' => 1],
    rawHtmlMarkup($contestPage),
    'rawHtmlMarkup lists what the editor cannot keep'
);
assertSame([], rawHtmlMarkup('<h2>Title</h2><p style="text-align:center">on = off <a href="/x">link</a></p>'), 'ordinary rich text has no raw markup');

$clean = sanitizeHtmlContent($contestPage, false);
assertSame(array_keys(rawHtmlMarkup($contestPage)), rawHtmlLost($contestPage, $clean), 'every element removed by the sanitizer is reported');
assertSame([], rawHtmlLost($contestPage, $contestPage), 'nothing is reported when the content is stored as typed');
assertSame(['<style>'], rawHtmlLost('<style>a{}</style><style>b{}</style>', '<style>a{}</style>'), 'a partial loss is reported');

$pageEditSrc = (string)file_get_contents(dirname(__DIR__) . '/admin/page-edit.php');
assertTrue(str_contains($pageEditSrc, '$contentLocked = $hasRawHtml && !$canCodeEditor;'), 'raw HTML content is locked for editors who may not write it');
assertTrue(str_contains($pageEditSrc, "if (!\$hasRawHtml) \$__tinymce_editor = true;"), 'TinyMCE is not loaded on raw HTML pages');
