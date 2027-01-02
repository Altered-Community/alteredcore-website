<?php
// The card referential's admin sections (cardref-*) come from the Keycloak realm roles of the access token, not from
// the site's groups. The functions are evaluated in a namespace: tests/run.php does not load functions.php -> db.php.

require_once dirname(__DIR__) . '/includes/auth-session.php';

$jwt = static fn(mixed $claims): string => 'h.' . rtrim(strtr(base64_encode((string) json_encode($claims)), '+/', '-_'), '=') . '.s';
assertSame(['cards-edit', 'cards-bans'], AuthSessionManager::realmRoles($jwt(['pseudo' => 'Élodie ?>~', 'realm_access' => ['roles' => ['cards-edit', 7, 'cards-bans']]])), 'realmRoles reads realm_access.roles');
assertSame([], AuthSessionManager::realmRoles($jwt(['sub' => 'x'])), 'realmRoles: no role claim');
assertSame([], AuthSessionManager::realmRoles($jwt(['realm_access' => ['roles' => 'cards-edit']])), 'realmRoles: malformed claim');
assertSame([], AuthSessionManager::realmRoles('opaque'), 'realmRoles: not a JWT');

$functionsSrc = (string) file_get_contents(dirname(__DIR__) . '/includes/functions.php');
$code = '';
if (preg_match('/^const ADMIN_CARD_ROLE_SECTIONS = \[.*?^\];/ms', $functionsSrc, $m)) $code .= $m[0] . "\n";
foreach (['adminIsCardSection', 'adminCardSections', '_adminSectionState', 'adminSetSection', 'adminCurrentSection',
          'adminHasSection', 'adminCanEdit', 'adminCanCreate', 'adminCanPublish', 'adminCanDelete', 'canViewAdminPanel'] as $fn) {
    $found = preg_match('/^function ' . $fn . '\(.*?^\}/ms', $functionsSrc, $m);
    assertSame(1, $found, "{$fn}() exists in includes/functions.php");
    $code .= ($m[0] ?? '') . "\n";
}
eval('namespace TestAdminCardRoles;' . "\n" . <<<'PHP'
final class Who { public static bool $kc = true; public static bool $local = false; public static bool $preview = false; public static ?array $group = null; }
function session_status(): int { return PHP_SESSION_ACTIVE; }
function kcIsLoggedIn(): bool { return Who::$kc; }
function kcCurrentUserId(): int { return Who::$kc ? 7 : 0; }
function adminSessionIsValid(): bool { return Who::$local; }
function saIsPreviewingGroup(): bool { return Who::$preview; }
function adminGetUserGroup(): ?array { return Who::$group; }
function adminGetRealUserGroup(): ?array { return Who::$group; }
PHP . "\n" . $code);

$sections = ['cardref-cards', 'cardref-lore', 'cardref-rulings', 'cardref-releases', 'cardref-index', 'cardref-banlists', 'cardref-formats'];
$open = static fn(): array => array_values(array_filter($sections, \TestAdminCardRoles\adminHasSection(...)));
$may  = static function (string $section): array {
    \TestAdminCardRoles\adminSetSection($section);
    return [\TestAdminCardRoles\adminCanEdit(), \TestAdminCardRoles\adminCanCreate(), \TestAdminCardRoles\adminCanPublish(), \TestAdminCardRoles\adminCanDelete()];
};
$yes = [true, true, true, true];
$no  = [false, false, false, false];
$everything = ['can_access_admin' => true, 'can_edit' => true, 'can_create' => true, 'can_publish' => true, 'can_delete' => true,
               'can_readonly_all' => true, 'sections' => array_merge(['news'], $sections)];
$savedSession = $_SESSION ?? [];

$_SESSION['kc_roles'] = ['cards-edit'];
assertSame(['cardref-cards', 'cardref-lore', 'cardref-rulings', 'cardref-releases', 'cardref-index'], $open(), 'cards-edit opens the cards, not the ban lists');
assertSame($yes, $may('cardref-cards'), 'cards-edit edits the cards');
assertSame($no, $may('cardref-banlists'), 'cards-edit does not edit the ban lists');

$_SESSION['kc_roles'] = ['cards-lore'];
assertSame(['cardref-lore'], $open(), 'cards-lore opens the lore only');
assertSame($yes, $may('cardref-lore'), 'cards-lore edits the lore');
assertSame($no, $may('cardref-cards'), 'cards-lore does not edit the cards');
assertSame(true, \TestAdminCardRoles\canViewAdminPanel(), 'a cards role alone opens the admin');
assertSame(false, \TestAdminCardRoles\adminHasSection('news'), 'a cards role gives no other section');
assertSame($no, $may('news'), 'a cards role gives no right on another section');

$_SESSION['kc_roles'] = ['cards-bans'];
assertSame(['cardref-banlists', 'cardref-formats'], $open(), 'cards-bans opens the ban lists and formats');

$_SESSION['kc_roles'] = ['tumult-beta'];
assertSame(false, \TestAdminCardRoles\canViewAdminPanel(), 'another role does not open the admin');
\TestAdminCardRoles\Who::$group = $everything;
assertSame([], $open(), 'a site group gives no cards section, even one that lists it');
assertSame($no, $may('cardref-cards'), 'a site group gives no right on the cards');
assertSame($yes, $may('news'), 'a site group keeps its rights elsewhere');

$_SESSION['kc_roles'] = ['cards-edit'];
\TestAdminCardRoles\Who::$preview = true;
assertSame([], $open(), 'previewing a group hides the cards sections');
\TestAdminCardRoles\Who::$preview = false;
\TestAdminCardRoles\Who::$kc = false;
\TestAdminCardRoles\Who::$local = true;
assertSame([], $open(), 'the local admin login has no Keycloak role');

$_SESSION = $savedSession;
