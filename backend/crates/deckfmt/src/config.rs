//! Mapping tables (sets, factions, rarities, products) per Deckfmt wire version.
//!
//! Direct port of `DeckfmtConfig.php` + compatibility validation (`cannotReplace`)
//! and `RemoteTables::isTable` / `RemoteTables::apply`.

use std::collections::{BTreeMap, HashMap};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::DeckfmtError;

/// Default card-reference prefix when a set table omits `"prefix"`.
pub const DEFAULT_SET_PREFIX: &str = "ALT";

/// Metadata for a single card set within a Deckfmt version table.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SetInfo {
    pub id: u32,
    pub code: String,
    #[serde(rename = "numberInFactionBits")]
    pub number_in_faction_bits: u8,
    #[serde(rename = "legacyRarityBits")]
    pub legacy_rarity_bits: bool,
    /// Optional card reference prefix (`"ALT"` by default, `"FAN"` for fan sets).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prefix: Option<String>,
}

impl SetInfo {
    /// Effective card-ID prefix for this set (`"ALT"` when omitted).
    #[must_use]
    pub fn effective_prefix(&self) -> &str {
        self.prefix.as_deref().unwrap_or(DEFAULT_SET_PREFIX)
    }
}

/// Generic `(id, code)` lookup row for factions, rarities, and products.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CodeEntry {
    pub id: u32,
    pub code: String,
}

/// Wire-format mapping table for one Deckfmt version (matches `vN.rM.json`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VersionTable {
    pub version: u32,
    #[serde(default = "default_revision")]
    pub revision: u32,
    #[serde(rename = "instanceNumberAppliesToAllRarities")]
    pub instance_number_applies_to_all_rarities: bool,
    pub sets: Vec<SetInfo>,
    pub factions: Vec<CodeEntry>,
    pub rarities: Vec<CodeEntry>,
    #[serde(default)]
    pub products: Vec<CodeEntry>,
}

fn default_revision() -> u32 {
    1
}

/// Compiled lookup indices for a single [`VersionTable`].
#[derive(Debug, Clone)]
pub struct DeckfmtConfig {
    version: u32,
    revision: u32,
    instance_number_applies_to_all_rarities: bool,
    sets_by_id: HashMap<u32, SetInfo>,
    sets_by_code: HashMap<String, SetInfo>,
    faction_code_by_id: HashMap<u32, String>,
    faction_id_by_code: HashMap<String, u32>,
    rarity_code_by_id: HashMap<u32, String>,
    rarity_id_by_code: HashMap<String, u32>,
    product_code_by_id: HashMap<u32, String>,
    product_id_by_code: HashMap<String, u32>,
}

impl DeckfmtConfig {
    /// Build compiled lookup maps from a validated [`VersionTable`].
    #[must_use]
    pub fn from_table(table: &VersionTable) -> Self {
        let mut sets_by_id = HashMap::with_capacity(table.sets.len());
        let mut sets_by_code = HashMap::with_capacity(table.sets.len());
        for set in &table.sets {
            sets_by_id.insert(set.id, set.clone());
            sets_by_code.insert(set.code.clone(), set.clone());
        }

        let mut faction_code_by_id = HashMap::with_capacity(table.factions.len());
        let mut faction_id_by_code = HashMap::with_capacity(table.factions.len());
        for f in &table.factions {
            faction_code_by_id.insert(f.id, f.code.clone());
            faction_id_by_code.insert(f.code.clone(), f.id);
        }

        let mut rarity_code_by_id = HashMap::with_capacity(table.rarities.len());
        let mut rarity_id_by_code = HashMap::with_capacity(table.rarities.len());
        for r in &table.rarities {
            rarity_code_by_id.insert(r.id, r.code.clone());
            rarity_id_by_code.insert(r.code.clone(), r.id);
        }

        let mut product_code_by_id = HashMap::with_capacity(table.products.len());
        let mut product_id_by_code = HashMap::with_capacity(table.products.len());
        for p in &table.products {
            product_code_by_id.insert(p.id, p.code.clone());
            product_id_by_code.insert(p.code.clone(), p.id);
        }

        Self {
            version: table.version,
            revision: table.revision,
            instance_number_applies_to_all_rarities: table.instance_number_applies_to_all_rarities,
            sets_by_id,
            sets_by_code,
            faction_code_by_id,
            faction_id_by_code,
            rarity_code_by_id,
            rarity_id_by_code,
            product_code_by_id,
            product_id_by_code,
        }
    }

    #[must_use]
    pub fn version(&self) -> u32 {
        self.version
    }

    #[must_use]
    pub fn revision(&self) -> u32 {
        self.revision
    }

    #[must_use]
    pub fn instance_number_applies_to_all_rarities(&self) -> bool {
        self.instance_number_applies_to_all_rarities
    }

    #[must_use]
    pub fn has_set_id(&self, id: u32) -> bool {
        self.sets_by_id.contains_key(&id)
    }

    #[must_use]
    pub fn has_product_id(&self, id: u32) -> bool {
        self.product_code_by_id.contains_key(&id)
    }

    pub fn set_by_id(&self, id: u32) -> Result<&SetInfo, DeckfmtError> {
        self.sets_by_id
            .get(&id)
            .ok_or(DeckfmtError::UnknownSetId(id))
    }

    pub fn set_by_code(&self, code: &str) -> Result<&SetInfo, DeckfmtError> {
        self.sets_by_code
            .get(code)
            .ok_or_else(|| DeckfmtError::UnknownSetCode(code.to_string()))
    }

    pub fn faction_code(&self, id: u32) -> Result<&str, DeckfmtError> {
        self.faction_code_by_id
            .get(&id)
            .map(String::as_str)
            .ok_or(DeckfmtError::InvalidFaction(id))
    }

    pub fn faction_id(&self, code: &str) -> Result<u32, DeckfmtError> {
        self.faction_id_by_code
            .get(code)
            .copied()
            .ok_or_else(|| DeckfmtError::UnknownFactionCode(code.to_string()))
    }

    pub fn rarity_code(&self, id: u32) -> Result<&str, DeckfmtError> {
        self.rarity_code_by_id
            .get(&id)
            .map(String::as_str)
            .ok_or(DeckfmtError::InvalidRarity(id))
    }

    pub fn rarity_id(&self, code: &str) -> Result<u32, DeckfmtError> {
        self.rarity_id_by_code
            .get(code)
            .copied()
            .ok_or_else(|| DeckfmtError::UnknownRarityCode(code.to_string()))
    }

    /// Booster (the default product) is `None` and maps to `"B"`.
    pub fn product_code(&self, id: Option<u32>) -> Result<&str, DeckfmtError> {
        match id {
            None => Ok("B"),
            Some(pid) => self
                .product_code_by_id
                .get(&pid)
                .map(String::as_str)
                .ok_or(DeckfmtError::InvalidProduct(pid)),
        }
    }

    pub fn product_id(&self, code: &str) -> Result<Option<u32>, DeckfmtError> {
        if code == "B" {
            return Ok(None);
        }
        self.product_id_by_code
            .get(code)
            .copied()
            .map(Some)
            .ok_or_else(|| DeckfmtError::UnknownProductCode(code.to_string()))
    }
}

/// Collection of versioned Deckfmt mapping tables + compiled [`DeckfmtConfig`] instances.
#[derive(Debug, Clone)]
pub struct DeckfmtTables {
    tables: BTreeMap<u32, VersionTable>,
    configs: BTreeMap<u32, DeckfmtConfig>,
}

impl DeckfmtTables {
    /// Construct the compiled-in embedded v1 and v2 tables ported verbatim from `DeckfmtConfig.php`.
    #[must_use]
    pub fn embedded() -> Self {
        Self::from_tables(embedded_version_tables())
    }

    /// Construct from an arbitrary set of [`VersionTable`] entries.
    #[must_use]
    pub fn from_tables(tables: BTreeMap<u32, VersionTable>) -> Self {
        let configs = tables
            .iter()
            .map(|(&ver, tbl)| (ver, DeckfmtConfig::from_table(tbl)))
            .collect();
        Self { tables, configs }
    }

    /// Latest known wire version number.
    #[must_use]
    pub fn latest_version(&self) -> Option<u32> {
        self.tables.keys().next_back().copied()
    }

    /// Whether `version` is present in this table collection.
    #[must_use]
    pub fn is_known_version(&self, version: u32) -> bool {
        self.configs.contains_key(&version)
    }

    /// Compiled [`DeckfmtConfig`] for `version`.
    pub fn for_version(&self, version: u32) -> Result<&DeckfmtConfig, DeckfmtError> {
        self.configs
            .get(&version)
            .ok_or(DeckfmtError::InvalidVersion(version))
    }

    /// Raw [`VersionTable`] for `version`.
    #[must_use]
    pub fn version_table(&self, version: u32) -> Option<&VersionTable> {
        self.tables.get(&version)
    }

    /// All raw [`VersionTable`] entries keyed by version.
    #[must_use]
    pub fn tables(&self) -> &BTreeMap<u32, VersionTable> {
        &self.tables
    }

    /// Return a new [`DeckfmtTables`] with all valid, newer, backwards-compatible
    /// candidate tables applied, matching `RemoteTables::apply`.
    #[must_use]
    pub fn apply<I>(&self, candidates: I) -> Self
    where
        I: IntoIterator<Item = VersionTable>,
    {
        let mut merged = self.tables.clone();
        let mut sorted: Vec<VersionTable> = candidates.into_iter().collect();
        sorted.sort_by_key(|t| (t.version, t.revision));

        for table in sorted {
            if validate_table(&table).is_err() {
                continue;
            }
            if let Some(known) = merged.get(&table.version)
                && (table.revision <= known.revision || cannot_replace(known, &table).is_some())
            {
                continue;
            }
            merged.insert(table.version, table);
        }

        Self::from_tables(merged)
    }
}

/// Returns `true` iff `code` matches `^[A-Z0-9]{1,16}$`.
#[must_use]
pub fn is_valid_code(code: &str) -> bool {
    !code.is_empty()
        && code.len() <= 16
        && code
            .bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
}

/// Validate a deserialized [`VersionTable`] against the PFB-010 structural rules.
pub fn validate_table(table: &VersionTable) -> Result<(), String> {
    if table.version < 1 {
        return Err("version must be >= 1".to_string());
    }
    if table.revision < 1 {
        return Err("revision must be >= 1".to_string());
    }
    if table.sets.is_empty() {
        return Err("sets must not be empty".to_string());
    }
    if table.factions.is_empty() {
        return Err("factions must not be empty".to_string());
    }
    if table.rarities.is_empty() {
        return Err("rarities must not be empty".to_string());
    }

    for set in &table.sets {
        if !is_valid_code(&set.code) {
            return Err(format!("invalid set code: {}", set.code));
        }
        if set.number_in_faction_bits < 1 || set.number_in_faction_bits > 24 {
            return Err(format!(
                "invalid numberInFactionBits ({}) for set {}",
                set.number_in_faction_bits, set.code
            ));
        }
        if let Some(prefix) = &set.prefix
            && !is_valid_code(prefix)
        {
            return Err(format!("invalid set prefix: {prefix}"));
        }
    }

    for entry in table
        .factions
        .iter()
        .chain(table.rarities.iter())
        .chain(table.products.iter())
    {
        if !is_valid_code(&entry.code) {
            return Err(format!("invalid code entry: {}", entry.code));
        }
    }

    Ok(())
}

/// Strict JSON validation matching PHP `RemoteTables::isTable(mixed $table)`.
///
/// Unlike serde alone, this explicitly checks that `version` and `revision` are
/// present integer fields (never defaulting missing `revision`), `products` if
/// present is an array, and every element conforms to the exact type/range rules.
#[must_use]
pub fn is_valid_table_json(value: &Value) -> bool {
    let Some(obj) = value.as_object() else {
        return false;
    };

    let Some(version) = obj.get("version").and_then(Value::as_u64) else {
        return false;
    };
    let Some(revision) = obj.get("revision").and_then(Value::as_u64) else {
        return false;
    };
    if version < 1 || revision < 1 || u32::try_from(version).is_err() || u32::try_from(revision).is_err() {
        return false;
    }

    if !obj
        .get("instanceNumberAppliesToAllRarities")
        .is_some_and(Value::is_boolean)
    {
        return false;
    }

    for key in ["sets", "factions", "rarities"] {
        match obj.get(key).and_then(Value::as_array) {
            Some(arr) if !arr.is_empty() => {}
            _ => return false,
        }
    }

    if let Some(products) = obj.get("products")
        && !products.is_array()
    {
        return false;
    }

    for set in obj["sets"].as_array().expect("checked above") {
        let Some(s) = set.as_object() else {
            return false;
        };
        let Some(id) = s.get("id").and_then(Value::as_u64) else {
            return false;
        };
        let Some(code) = s.get("code").and_then(Value::as_str) else {
            return false;
        };
        let Some(bits) = s.get("numberInFactionBits").and_then(Value::as_u64) else {
            return false;
        };
        if u32::try_from(id).is_err()
            || !is_valid_code(code)
            || !(1..=24).contains(&bits)
            || !s.get("legacyRarityBits").is_some_and(Value::is_boolean)
        {
            return false;
        }
        if let Some(prefix) = s.get("prefix")
            && !prefix.is_null()
            && !prefix.as_str().is_some_and(is_valid_code)
        {
            return false;
        }
    }

    for key in ["factions", "rarities", "products"] {
        if let Some(arr) = obj.get(key).and_then(Value::as_array) {
            for entry in arr {
                let Some(e) = entry.as_object() else {
                    return false;
                };
                let Some(id) = e.get("id").and_then(Value::as_u64) else {
                    return false;
                };
                let Some(code) = e.get("code").and_then(Value::as_str) else {
                    return false;
                };
                if u32::try_from(id).is_err() || !is_valid_code(code) {
                    return false;
                }
            }
        }
    }

    true
}

/// Explain why `newer` (a later revision of `known`'s version) cannot replace `known`,
/// or `None` when it is strictly additive and backwards-compatible.
///
/// Direct port of `DeckfmtConfig::cannotReplace`.
#[must_use]
pub fn cannot_replace(known: &VersionTable, newer: &VersionTable) -> Option<String> {
    if newer.instance_number_applies_to_all_rarities
        != known.instance_number_applies_to_all_rarities
    {
        return Some("instanceNumberAppliesToAllRarities changed".to_string());
    }

    let newer_sets: HashMap<u32, &SetInfo> = newer.sets.iter().map(|s| (s.id, s)).collect();
    for set in &known.sets {
        let Some(other) = newer_sets.get(&set.id) else {
            return Some(format!("set {} ({}) changed or removed", set.id, set.code));
        };
        if other.code != set.code
            || other.number_in_faction_bits != set.number_in_faction_bits
            || other.legacy_rarity_bits != set.legacy_rarity_bits
            || other.effective_prefix() != set.effective_prefix()
        {
            return Some(format!("set {} ({}) changed or removed", set.id, set.code));
        }
    }

    let pairs: [(&str, &[CodeEntry], &[CodeEntry]); 3] = [
        ("faction", &known.factions, &newer.factions),
        ("rarity", &known.rarities, &newer.rarities),
        ("product", &known.products, &newer.products),
    ];
    for (kind, known_entries, newer_entries) in pairs {
        let theirs: HashMap<u32, &str> = newer_entries
            .iter()
            .map(|e| (e.id, e.code.as_str()))
            .collect();
        for entry in known_entries {
            if theirs.get(&entry.id).copied() != Some(entry.code.as_str()) {
                return Some(format!(
                    "{kind} {} ({}) changed or removed",
                    entry.id, entry.code
                ));
            }
        }
    }

    None
}

/// Embedded v1 and v2 tables ported verbatim from `DeckfmtConfig::VERSIONS`.
#[must_use]
pub fn embedded_version_tables() -> BTreeMap<u32, VersionTable> {
    let products = vec![
        CodeEntry {
            id: 1,
            code: "P".to_string(),
        },
        CodeEntry {
            id: 2,
            code: "A".to_string(),
        },
    ];

    let factions = vec![
        CodeEntry { id: 1, code: "AX".to_string() },
        CodeEntry { id: 2, code: "BR".to_string() },
        CodeEntry { id: 3, code: "LY".to_string() },
        CodeEntry { id: 4, code: "MU".to_string() },
        CodeEntry { id: 5, code: "OR".to_string() },
        CodeEntry { id: 6, code: "YZ".to_string() },
        CodeEntry { id: 7, code: "NE".to_string() },
    ];

    let rarities = vec![
        CodeEntry { id: 0, code: "C".to_string() },
        CodeEntry { id: 1, code: "R1".to_string() },
        CodeEntry { id: 2, code: "R2".to_string() },
        CodeEntry { id: 3, code: "U".to_string() },
        CodeEntry { id: 4, code: "E".to_string() },
    ];

    let make_sets = |musubi_bits: u8| -> Vec<SetInfo> {
        let row = |id: u32, code: &str, bits: u8, legacy: bool| SetInfo {
            id,
            code: code.to_string(),
            number_in_faction_bits: bits,
            legacy_rarity_bits: legacy,
            prefix: None,
        };
        vec![
            row(1, "COREKS", 6, true),
            row(2, "CORE", 6, true),
            row(3, "ALIZE", 6, true),
            row(4, "BISE", 7, true),
            row(5, "TCS3", 6, true),
            row(6, "WCQ25", 5, true),
            row(7, "WCS25", 5, true),
            row(8, "CYCLONE", 7, true),
            row(9, "DUSTER", 7, false),
            row(10, "DUSTERTOP", 6, false),
            row(11, "DUSTERCB", 7, false),
            row(12, "DUSTEROP", 7, false),
            row(13, "EOLE", 7, false),
            row(14, "EOLECB", 7, false),
            row(15, "FUGUE", 8, false),
            row(16, "JUDGE", 5, false),
            row(17, "MUSUBI", musubi_bits, false),
            row(18, "WCF25", 5, false),
            row(19, "WCS26", 7, false),
            row(20, "EOLETOP", 7, false),
            row(21, "EOLEOP", 7, false),
        ]
    };

    let mut map = BTreeMap::new();
    map.insert(
        1,
        VersionTable {
            version: 1,
            revision: 1,
            instance_number_applies_to_all_rarities: true,
            sets: make_sets(5),
            factions: factions.clone(),
            rarities: rarities.clone(),
            products: products.clone(),
        },
    );
    map.insert(
        2,
        VersionTable {
            version: 2,
            revision: 1,
            instance_number_applies_to_all_rarities: true,
            sets: make_sets(7),
            factions,
            rarities,
            products,
        },
    );
    map
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn embedded_tables_pass_validation() {
        let tables = DeckfmtTables::embedded();
        for (ver, tbl) in tables.tables() {
            assert!(validate_table(tbl).is_ok(), "embedded v{ver} valid");
            let val = serde_json::to_value(tbl).unwrap();
            assert!(is_valid_table_json(&val), "embedded v{ver} JSON valid");
        }
    }

    #[test]
    fn cannot_replace_and_apply_match_php_tests() {
        let embedded = DeckfmtTables::embedded();
        let v2 = embedded.version_table(2).unwrap().clone();

        let mut with_set = v2.clone();
        with_set.revision = 2;
        with_set.sets.push(SetInfo {
            id: 22,
            code: "ZZTEST".to_string(),
            number_in_faction_bits: 8,
            legacy_rarity_bits: false,
            prefix: None,
        });
        assert_eq!(cannot_replace(&v2, &with_set), None);

        let mut changed = v2.clone();
        changed.revision = 2;
        changed.sets[16].number_in_faction_bits = 5;
        assert_eq!(
            cannot_replace(&v2, &changed).as_deref(),
            Some("set 17 (MUSUBI) changed or removed")
        );

        let mut v3 = with_set.clone();
        v3.version = 3;
        v3.revision = 1;

        let applied = embedded.apply([with_set.clone(), v3]);
        assert_eq!(applied.version_table(1).unwrap().revision, 1);
        assert_eq!(applied.version_table(2).unwrap().revision, 2);
        assert_eq!(applied.version_table(3).unwrap().revision, 1);
        assert_eq!(
            applied.for_version(2).unwrap().set_by_id(22).unwrap().code,
            "ZZTEST"
        );

        // Incompatible revision skipped
        let unchanged = embedded.apply([changed]);
        assert_eq!(unchanged.version_table(2).unwrap(), &v2);
    }

    #[test]
    fn pfb_010_table_json_validation_rejects_malformed_inputs() {
        let embedded = DeckfmtTables::embedded();
        let v2_json = serde_json::to_value(embedded.version_table(2).unwrap()).unwrap();

        let mut bad_bits_zero = v2_json.clone();
        bad_bits_zero["sets"][0]["numberInFactionBits"] = json!(0);
        assert!(!is_valid_table_json(&bad_bits_zero));

        let mut bad_bits_big = v2_json.clone();
        bad_bits_big["sets"][0]["numberInFactionBits"] = json!(25);
        assert!(!is_valid_table_json(&bad_bits_big));

        let mut bad_code = v2_json.clone();
        bad_code["sets"][0]["code"] = json!("../EVIL");
        assert!(!is_valid_table_json(&bad_code));

        let mut bad_set_row = v2_json.clone();
        bad_set_row["sets"]
            .as_array_mut()
            .unwrap()
            .push(json!("not-an-array"));
        assert!(!is_valid_table_json(&bad_set_row));

        let mut bad_products = v2_json.clone();
        bad_products["products"] = json!("not-an-array");
        assert!(!is_valid_table_json(&bad_products));

        let not_a_table = json!({"version": 2, "revision": 3});
        assert!(!is_valid_table_json(&not_a_table));
    }
}
