<?php
// Compatibility facade over the deep `FeaturePolicy` module (`includes/FeaturePolicy.php`).
// All canonical definitions live in `includes/features-manifest.json`; all runtime state,
// visibility, service ownership, hook memoization, and link pruning live in `FeaturePolicy`.

require_once __DIR__ . '/FeaturePolicy.php';

function featureDefinitions(): array {
    return FeaturePolicy::definitions();
}

/**
 * Validated list of deactivated feature IDs from `site_settings.features_disabled`.
 *
 * @param string[]|null $override Optional explicit disabled IDs for pure tests.
 * @return string[]
 */
function featureDisabledIds(?array $override = null): array {
    if ($override !== null) {
        return FeaturePolicy::fromSnapshot($override)->disabledFeatureIds();
    }
    return FeaturePolicy::current()->disabledFeatureIds();
}

/** Whether a registered feature module is currently active. */
function featureIsActive(string $featureId, ?array $disabledIds = null): bool {
    if ($disabledIds !== null) {
        return FeaturePolicy::fromSnapshot($disabledIds)->isFeatureActive($featureId);
    }
    return FeaturePolicy::current()->isFeatureActive($featureId);
}

/**
 * Whether a proxied Upstream Service (`decks`, `collection`, `ownership`) is enabled by
 * at least one active owning feature.
 *
 * @param string[]|null $disabledIds
 */
function featureServiceAvailable(string $proxyService, ?array $disabledIds = null): bool {
    if ($disabledIds !== null) {
        return FeaturePolicy::fromSnapshot($disabledIds)->isServiceAvailable($proxyService);
    }
    return FeaturePolicy::current()->isServiceAvailable($proxyService);
}

/** Persist activation state of a feature in `{site_settings}` (`features_disabled`). */
function featureSetActive(string $featureId, bool $active): bool {
    return FeaturePolicy::setFeatureActive($featureId, $active);
}

/**
 * Page slugs owned by currently deactivated features (before alias expansion).
 *
 * @param string[]|null $disabledIds
 * @return string[]
 */
function featureDisabledPageSlugs(?array $disabledIds = null): array {
    if ($disabledIds !== null) {
        return FeaturePolicy::fromSnapshot($disabledIds)->disabledFeaturePageSlugsRaw();
    }
    return FeaturePolicy::current()->disabledFeaturePageSlugsRaw();
}

/**
 * Flat list of every feature page (used by admin/pages.php, includes/spa-shell.php, and docker/stack/mirror-prod.php).
 *
 * @param string[]|null $disabledIds
 */
function featureAllPages(?array $disabledIds = null): array {
    if ($disabledIds !== null) {
        return FeaturePolicy::fromSnapshot($disabledIds)->allPages();
    }
    return FeaturePolicy::current()->allPages();
}

/**
 * Load a feature's optional `spa-hooks.php` array descriptor.
 *
 * @return array<string, mixed>|null
 */
function featureLoadHooks(array $feature): ?array {
    return FeaturePolicy::loadHooks($feature);
}

/**
 * Collect SPA bootstrap extensions, feature flags, route-metadata resolvers,
 * pre-render redirects, and slug alias groups declared by features via `spa_hooks`.
 *
 * @param string[]|null $disabledIds
 * @return array{
 *   bootstrap: array<string, mixed>,
 *   flags: array<string, mixed>,
 *   route_meta: array<int, callable(string, string, array<string, mixed>, string): ?array>,
 *   redirects: array<int, callable(string, array<string, mixed>): ?string>,
 *   slug_aliases: array<int, array<int, string>>
 * }
 */
function featureSpaHooks(?array $disabledIds = null): array {
    if ($disabledIds !== null) {
        return FeaturePolicy::fromSnapshot($disabledIds)->spaHooks();
    }
    return FeaturePolicy::current()->spaHooks();
}

/**
 * Operational service readiness badges for a feature (used by `admin/features.php`).
 *
 * @return array<int, array{label: string, ok: bool, optional: bool}>
 */
function featureServiceStatuses(string $featureId): array {
    $defs = FeaturePolicy::definitions();
    if (!isset($defs[$featureId])) {
        return [];
    }
    $feature = $defs[$featureId];
    $out     = [];

    foreach ((array)($feature['services'] ?? []) as $svc) {
        $svc = (string)$svc;
        if ($svc === 'cards') {
            $out[] = [
                'label'    => 'Cards API',
                'ok'       => defined('CARDS_API_URL') && CARDS_API_URL !== '',
                'optional' => false,
            ];
            continue;
        }
        $label = function_exists('apiServiceLabel') ? apiServiceLabel($svc) : $svc;
        $ok    = function_exists('apiServiceUrl') && apiServiceUrl($svc) !== null;
        $out[] = [
            'label'    => $label,
            'ok'       => $ok,
            'optional' => $svc === 'collection',
        ];
    }

    $loaded = FeaturePolicy::loadHooks($feature);
    if ($loaded !== null && isset($loaded['service_status'])) {
        $extra = is_callable($loaded['service_status']) ? ($loaded['service_status'])() : $loaded['service_status'];
        if (is_array($extra)) {
            foreach ($extra as $item) {
                if (is_array($item) && isset($item['label'])) {
                    $out[] = [
                        'label'    => (string)$item['label'],
                        'ok'       => !empty($item['ok']),
                        'optional' => !empty($item['optional']),
                    ];
                }
            }
        }
    }

    return $out;
}

/**
 * Registered admin sections declared by features.
 *
 * @param string[]|null $disabledIds
 */
function featureAdminSections(bool $onlyActive = false, ?array $disabledIds = null): array {
    if ($disabledIds !== null) {
        return FeaturePolicy::fromSnapshot($disabledIds)->adminSections($onlyActive);
    }
    return FeaturePolicy::current()->adminSections($onlyActive);
}
