# AlteredCore Domain Glossary

- **Altered Catalog**: Canonical static reference data describing Altered game entities (sets, factions, rarities, card types, subtypes, keywords, gameplay formats, and powers).
- **Card Reference (`CardRef`)**: Structured identifier of a specific card print (`ALT_<SET>_<PRODUCT>_<FACTION>_<NUM>_<RARITY>[_<SERIAL>]`), encoding its set, faction, card family, rarity, and whether it is a Unique or serialized print.
- **Hero Portrait Reference**: Canonical reference used to resolve a hero's cropped portrait image, mapping serialized Collector Booster hero prints onto their base alt-art print.
- **Gameplay Format**: Named ruleset governing deck legality (allowed and forbidden sets, banned and suspended lists, Unique limits, and external Altered.gg format code).
- **Frontier Allowlist Format**: Active format identifier selecting which Unique allowlist applies to Frontier searches.
- **Deck**: Player-owned or public card list consisting of a hero, card lines, gameplay format, visibility, archive state, and optional deck-specific alt-art overrides.
- **Upstream Service**: Remote backend serving Altered domain data (Decks, Collection, Ownership, Cards/Uniques, Tournaments/GameApi, Events).
- **Host Page**: Page or application showing the deck builder: this site, or TumultEngine's app. It gives the deck builder its Upstream Service addresses, the features it offers, the language and the player's session (`frontend/src/app/core/host/`).
- **Feature Endpoint**: Site API action of a Feature Module (`/api/{domain}/*`) mediating visitor access to site-owned data or an Upstream Service under the active Feature Policy.
- **Feature Module**: Self-contained vertical capability of the site (declared in `includes/features-manifest.json`, including Cards, Re:Builder, Digital Ownership, Events, Tournament Reports, Card Scan, Hero Tier List, Equinox Deck Import, Deck Contest Vote, Card Referential, and Altered Rules) that can be activated or deactivated site-wide without losing data or group permissions. _Avoid_: Plugin.
- **Feature Manifest**: Shared declarative catalog listing every Feature Module, its pages, legacy slug aliases, and Upstream Service ownership across server and client.
- **Feature Policy**: Authoritative rules determining which Feature Modules, pages, Upstream Services, navigation entries, and cross-feature links are accessible for a given visitor.
