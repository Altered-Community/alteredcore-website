use crate::cdn::is_unique_ref;
use crate::model::DeckInput;
use std::collections::HashMap;

/// Logical canvas dimensions (layout units). Drawn at `DECK_IMAGE_SCALE` => `3600x1890` px.
pub const DECK_IMAGE_WIDTH: i32 = 1200;
pub const DECK_IMAGE_HEIGHT: i32 = 630;
pub const DECK_IMAGE_SCALE: i32 = 3;
pub const OUTPUT_WIDTH: u32 = (DECK_IMAGE_WIDTH * DECK_IMAGE_SCALE) as u32;
pub const OUTPUT_HEIGHT: u32 = (DECK_IMAGE_HEIGHT * DECK_IMAGE_SCALE) as u32;
pub const DECK_IMAGE_BANNER: i32 = 144;
pub const DECK_IMAGE_PAD: i32 = 24;
pub const DECK_IMAGE_RATIO: f64 = 1.395;
pub const DECK_IMAGE_FADE: i32 = 110;
pub const DECK_IMAGE_STACK: f64 = 0.09;
pub const DECK_IMAGE_UNIQUE: f64 = 1.6;

/// Display order of a card type: 0 = Character, 1 = Spell, 2 = Permanent, 3 = Other.
pub fn type_group(card_type: &str) -> usize {
    if card_type == "CHARACTER" {
        0
    } else if card_type == "SPELL" {
        1
    } else if card_type.contains("PERMANENT") {
        2
    } else {
        3
    }
}

/// A stacked card slot in the decklist grid.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CardStack {
    pub name: String,
    pub group: usize,
    pub cost: i32,
    pub refs: Vec<String>,
    pub unique: bool,
}

/// Groups non-hero cards into visual stacks (one per card name for normal cards, one per copy for
/// Uniques), sorts copies within a stack so rarer prints lie on top, and orders stacks by
/// `(type_group, main_cost, name)` matching `deckImageStacks()`.
pub fn build_stacks(deck: &DeckInput) -> Vec<CardStack> {
    let mut stacks: Vec<CardStack> = Vec::new();
    let mut by_name: HashMap<String, usize> = HashMap::new();

    for card in &deck.cards {
        let reference = card.card_reference.as_str();
        let qty = card.quantity;
        let card_type = card.card_type_reference.as_str();
        if reference.is_empty() || qty == 0 || card_type == "HERO" {
            continue;
        }
        let trimmed_name = card.name.trim();
        let name = if trimmed_name.is_empty() {
            reference.to_owned()
        } else {
            trimmed_name.to_owned()
        };
        let group = type_group(card_type);
        let cost = card.main_cost.unwrap_or(0);

        if is_unique_ref(reference) {
            for _ in 0..qty {
                stacks.push(CardStack {
                    name: name.clone(),
                    group,
                    cost,
                    refs: vec![reference.to_owned()],
                    unique: true,
                });
            }
            continue;
        }

        let key = name.to_lowercase();
        let idx = *by_name.entry(key).or_insert_with(|| {
            let idx = stacks.len();
            stacks.push(CardStack {
                name: name.clone(),
                group,
                cost,
                refs: Vec::new(),
                unique: false,
            });
            idx
        });
        for _ in 0..qty {
            stacks[idx].refs.push(reference.to_owned());
        }
    }

    for stack in &mut stacks {
        stack.refs.sort_by(|a, b| {
            let ra = a.split('_').nth(5).unwrap_or("");
            let rb = b.split('_').nth(5).unwrap_or("");
            ra.cmp(rb)
        });
    }

    stacks.sort_by(|a, b| {
        (a.group, a.cost, a.name.as_str()).cmp(&(b.group, b.cost, b.name.as_str()))
    });
    stacks
}

/// One bucket in the hand/reserve mana cost curve (`0`..`6`, `7+`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CostBucket {
    pub label: String,
    pub hand: u32,
    pub reserve: u32,
}

/// Summed character power across the three biomes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BiomePower {
    pub ocean: i64,
    pub mountain: i64,
    pub forest: i64,
}

impl BiomePower {
    pub fn get(&self, biome: char) -> i64 {
        match biome {
            'O' => self.ocean,
            'M' => self.mountain,
            'F' => self.forest,
            _ => 0,
        }
    }
}

/// Aggregated deck figures displayed in the banner (matches `deckImageStats()`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeckStats {
    /// Total copies per type group (0: Character, 1: Spell, 2: Permanent, 3: Other), Uniques included.
    pub types: [u32; 4],
    /// Total copies per rarity (0: Common, 1: Rare, 2: Exalted, 3: Unique), Hero excluded.
    pub rarities: [u32; 4],
    /// Cost curve buckets (starting at 0 only if any card has cost 0, else 1..=7+).
    pub curve: Vec<CostBucket>,
    /// Total character biome power (`None` when the deck has no characters).
    pub power: Option<BiomePower>,
}

fn rarity_index(reference: &str) -> Option<usize> {
    let trimmed = reference.trim();
    let tail = trimmed.rsplit('_').next()?;
    let gem = if tail.bytes().all(|b| b.is_ascii_digit()) {
        trimmed.rsplit('_').nth(1)?
    } else {
        tail
    };
    let first = gem.as_bytes().first()?.to_ascii_uppercase();
    match first {
        b'C' => Some(0),
        b'R' => Some(1),
        b'E' => Some(2),
        b'U' => Some(3),
        _ => None,
    }
}

/// Computes type counts, rarity counts, hand/reserve cost curve, and character biome power totals.
pub fn compute_stats(deck: &DeckInput) -> DeckStats {
    let mut types = [0u32; 4];
    let mut rarities = [0u32; 4];
    let mut hand = [0u32; 8];
    let mut resv = [0u32; 8];
    let mut ocean: i64 = 0;
    let mut mountain: i64 = 0;
    let mut forest: i64 = 0;
    let mut chars: u32 = 0;

    for card in &deck.cards {
        let qty = card.quantity;
        let card_type = card.card_type_reference.as_str();
        if qty == 0 || card_type == "HERO" {
            continue;
        }
        let group = type_group(card_type);
        types[group] += qty;
        if let Some(ri) = rarity_index(&card.card_reference) {
            rarities[ri] += qty;
        }
        if let Some(cost) = card.main_cost {
            let bucket = cost.clamp(0, 7) as usize;
            hand[bucket] += qty;
        }
        if let Some(cost) = card.recall_cost {
            let bucket = cost.clamp(0, 7) as usize;
            resv[bucket] += qty;
        }
        if card_type == "CHARACTER" {
            chars += qty;
            ocean += i64::from(qty) * i64::from(card.ocean_power.unwrap_or(0));
            mountain += i64::from(qty) * i64::from(card.mountain_power.unwrap_or(0));
            forest += i64::from(qty) * i64::from(card.forest_power.unwrap_or(0));
        }
    }

    let start = if hand[0] + resv[0] > 0 { 0 } else { 1 };
    let curve = (start..=7)
        .map(|cost| CostBucket {
            label: if cost == 7 {
                "7+".to_owned()
            } else {
                cost.to_string()
            },
            hand: hand[cost],
            reserve: resv[cost],
        })
        .collect();

    DeckStats {
        types,
        rarities,
        curve,
        power: (chars > 0).then_some(BiomePower {
            ocean,
            mountain,
            forest,
        }),
    }
}

/// Section sizing inputs for `compute_layout`.
#[derive(Debug, Clone, Copy)]
pub struct SectionSpec {
    pub count: usize,
    pub min_w: f64,
}

/// Solved multi-section grid layout in logical layout units (matches `deckImageLayout()`).
#[derive(Debug, Clone, PartialEq)]
pub struct GridLayout {
    pub w: i32,
    pub h: i32,
    pub off: i32,
    pub gap: i32,
    pub row_gap: i32,
    pub sep: i32,
    pub rows: i32,
    pub row_h: i32,
    pub cols: Vec<i32>,
    pub widths: Vec<f64>,
}

impl GridLayout {
    pub fn total_height(&self) -> i32 {
        self.rows * self.row_h + (self.rows - 1) * self.row_gap
    }
}

/// Finds the row count (1..=10) maximizing card width across side-by-side sections inside
/// `area_w x area_h` (exact port of `deckImageLayout()`).
pub fn compute_layout(
    sections: &[SectionSpec],
    max_copies: usize,
    area_w: i32,
    area_h: i32,
) -> GridLayout {
    let gap = 10;
    let row_gap = 12;
    let sep = 36;
    let max_copies = max_copies.max(1) as i32;
    let area_w = area_w.max(1);
    let area_h = area_h.max(1);
    let n_sec = sections.len() as i32;

    let mut best: Option<GridLayout> = None;

    for rows in 1..=10 {
        let cols: Vec<i32> = sections
            .iter()
            .map(|s| ((s.count as f64) / f64::from(rows)).ceil().max(1.0) as i32)
            .collect();
        let total: i32 = cols.iter().sum::<i32>().max(1);
        let by_w = f64::from(area_w - sep * (n_sec - 1) - gap * (total - n_sec)) / f64::from(total);
        let by_h = (f64::from(area_h - (rows - 1) * row_gap) / f64::from(rows))
            / (DECK_IMAGE_RATIO + f64::from(max_copies - 1) * DECK_IMAGE_STACK);
        let mut w = (by_w.min(by_h).floor() as i32).max(1);

        let widths = loop {
            let ws: Vec<f64> = sections
                .iter()
                .enumerate()
                .map(|(i, s)| {
                    let natural = f64::from(cols[i] * w + (cols[i] - 1) * gap);
                    natural.max(s.min_w)
                })
                .collect();
            let sum_w: f64 = ws.iter().sum();
            if w <= 20 || sum_w + f64::from(sep * (n_sec - 1)) <= f64::from(area_w) {
                break ws;
            }
            w -= 1;
        };
        let w = w.max(1);

        if best.as_ref().is_none_or(|b| w > b.w) {
            let h = ((f64::from(w) * DECK_IMAGE_RATIO).round() as i32).max(1);
            let off = ((f64::from(w) * DECK_IMAGE_STACK).round() as i32).max(1);
            best = Some(GridLayout {
                w,
                h,
                off,
                gap,
                row_gap,
                sep,
                rows,
                row_h: h + (max_copies - 1) * off,
                cols,
                widths,
            });
        }
    }

    best.expect("loop runs for rows 1..=10")
}

/// Optimal horizontal split between normal card sections and the Uniques section
/// (matching lines 828-836 of `image.php`). Returns `(uniques_box_width, normal_grid, uniques_grid)`.
pub fn compute_uniques_split(
    normal_sections: &[SectionSpec],
    unique_section: SectionSpec,
    max_copies: usize,
    area_w: i32,
    area_h: i32,
    sep: i32,
) -> (i32, GridLayout, GridLayout) {
    let mut best: Option<(f64, i32, GridLayout, GridLayout)> = None;
    let mut uw = 120;
    while uw <= area_w - 300 {
        let g1 = compute_layout(normal_sections, max_copies, area_w - uw - sep, area_h);
        let g2 = compute_layout(&[unique_section], 1, uw, area_h);
        let score = (f64::from(g1.w) * DECK_IMAGE_UNIQUE).min(f64::from(g2.w));
        if best.as_ref().is_none_or(|b| score > b.0) {
            best = Some((score, uw, g1, g2));
        }
        uw += 10;
    }
    let (_, uw, g1, g2) = best.unwrap_or_else(|| {
        let uw = 120.min(area_w / 2);
        let g1 = compute_layout(normal_sections, max_copies, (area_w - uw - sep).max(1), area_h);
        let g2 = compute_layout(&[unique_section], 1, uw.max(1), area_h);
        (0.0, uw, g1, g2)
    });
    (uw, g1, g2)
}

/// Generates every way to partition `words` into `n` non-empty lines (falling back to linear-time
/// balanced splits when `words.len() > 20`, matching `deckImageSplits` / `WPF-024#1`).
pub fn word_splits(words: &[&str], n: usize) -> Vec<Vec<String>> {
    if n <= 1 || words.is_empty() {
        return vec![vec![words.join(" ")]];
    }
    if words.len() > 20 {
        return balanced_splits(words, n);
    }
    let count = words.len();
    if count < n {
        return Vec::new();
    }
    let mut splits = Vec::new();
    for i in 1..=(count - n + 1) {
        let head = words[..i].join(" ");
        for rest in word_splits(&words[i..], n - 1) {
            let mut lines = Vec::with_capacity(n);
            lines.push(head.clone());
            lines.extend(rest);
            splits.push(lines);
        }
    }
    splits
}

/// Linear-time candidate splits for long word lists (> 20 words), producing at most 9 candidates
/// for 3 lines (exact port of `deckImageBalancedSplits`).
pub fn balanced_splits(words: &[&str], n: usize) -> Vec<Vec<String>> {
    let count = words.len();
    if n <= 1 || count <= 1 {
        return vec![vec![words.join(" ")]];
    }
    let mut prefix = Vec::with_capacity(count + 1);
    prefix.push(0usize);
    for w in words {
        let prev = *prefix.last().unwrap_or(&0);
        prefix.push(prev + w.chars().count() + 1);
    }
    let total = prefix[count];
    let mut pivots = Vec::with_capacity(n - 1);
    for k in 1..n {
        let target = (total as f64 * k as f64) / n as f64;
        let mut best_idx = k;
        let mut best_diff = f64::INFINITY;
        for (i, &pref) in prefix
            .iter()
            .enumerate()
            .take(count - (n - k) + 1)
            .skip(k)
        {
            let diff = (pref as f64 - target).abs();
            if diff < best_diff {
                best_diff = diff;
                best_idx = i;
            }
        }
        pivots.push(best_idx);
    }

    let mut candidates: Vec<Vec<usize>> = vec![Vec::new()];
    for (idx, &p) in pivots.iter().enumerate() {
        let mut next = Vec::new();
        for delta in [-1isize, 0, 1] {
            let c_signed = p as isize + delta;
            if c_signed < (idx + 1) as isize || c_signed > (count - (n - 1 - idx)) as isize {
                continue;
            }
            let c = c_signed as usize;
            for seq in &candidates {
                if seq.last().is_some_and(|&last| c <= last) {
                    continue;
                }
                let mut extended = seq.clone();
                extended.push(c);
                next.push(extended);
            }
        }
        if !next.is_empty() {
            candidates = next;
        }
    }

    let build_lines = |cuts: &[usize]| -> Vec<String> {
        let mut lines = Vec::with_capacity(cuts.len() + 1);
        let mut start = 0;
        for &cut in cuts {
            lines.push(words[start..cut].join(" "));
            start = cut;
        }
        lines.push(words[start..].join(" "));
        lines
    };

    let mut out: Vec<Vec<String>> = candidates
        .into_iter()
        .filter(|cuts| cuts.len() == n - 1)
        .map(|cuts| build_lines(&cuts))
        .collect();

    if out.is_empty() {
        out.push(build_lines(&pivots));
    }
    out
}

/// Checks if a line starts with a standalone punctuation/separator token (e.g. `"· ..."`, `"— ..."`).
fn starts_with_separator(line: &str) -> bool {
    let mut chars = line.chars().peekable();
    let mut saw_sep = false;
    while let Some(&ch) = chars.peek() {
        if ch.is_alphanumeric() {
            return false;
        }
        if ch.is_whitespace() {
            return saw_sep;
        }
        saw_sep = true;
        chars.next();
    }
    saw_sep
}

/// Fits a deck title across 1 (42..=28), 2 (<=30), or 3 (<=22) balanced lines without clipping
/// (exact port of `deckImageTitle`).
pub fn fit_title<F>(text: &str, max_w: f64, measure_width: F) -> (i32, Vec<String>)
where
    F: Fn(f64, &str) -> f64,
{
    let max_line_width = |lines: &[String], size: i32| -> f64 {
        lines
            .iter()
            .map(|l| measure_width(f64::from(size), l))
            .fold(0.0_f64, f64::max)
    };

    let fit = |lines: &[String], from: i32| -> i32 {
        let w_from = max_line_width(lines, from).max(1.0);
        let mut size = from.min((f64::from(from) * max_w / w_from).floor() as i32);
        while size > 8 && max_line_width(lines, size) > max_w {
            size -= 1;
        }
        size.max(8)
    };

    let single = vec![text.to_owned()];
    let mut best = (fit(&single, 42), single);
    if best.0 >= 28 {
        return best;
    }

    let words: Vec<&str> = text.split_whitespace().collect();
    if words.is_empty() {
        return best;
    }

    for (n, max_size) in [(2usize, 30i32), (3usize, 22i32)] {
        if words.len() < n {
            break;
        }
        let splits = word_splits(&words, n);
        let clean: Vec<&Vec<String>> = splits
            .iter()
            .filter(|lines| !lines[1..].iter().any(|l| starts_with_separator(l)))
            .collect();
        let pool: Vec<&Vec<String>> = if clean.is_empty() {
            splits.iter().collect()
        } else {
            clean
        };

        let mut balanced: Option<(f64, &Vec<String>)> = None;
        for lines in pool {
            let w = max_line_width(lines, max_size);
            if balanced.as_ref().is_none_or(|b| w < b.0) {
                balanced = Some((w, lines));
            }
        }
        if let Some((_, best_lines)) = balanced {
            let size = fit(best_lines, max_size);
            if size > best.0 {
                best = (size, best_lines.clone());
            }
        }
    }

    best
}

/// Truncates `text` with `"…"` so it fits within `max_w` (matches `deckImageEllipsis`).
pub fn ellipsis_text<F>(px: f64, text: &str, max_w: f64, measure_width: F) -> String
where
    F: Fn(f64, &str) -> f64,
{
    if measure_width(px, text) <= max_w {
        return text.to_owned();
    }
    let mut chars: Vec<char> = text.chars().collect();
    while chars.len() > 1 {
        let candidate: String = chars.iter().collect::<String>() + "…";
        if measure_width(px, &candidate) <= max_w {
            return candidate;
        }
        chars.pop();
        while chars.last().is_some_and(|c| c.is_whitespace()) {
            chars.pop();
        }
        if chars.is_empty() {
            break;
        }
    }
    let prefix: String = chars.into_iter().collect();
    format!("{prefix}…")
}

/// Word-wraps `text` into at most `max_lines` lines within `max_w` (matches `deckImageWrap`).
pub fn wrap_text<F>(
    px: f64,
    text: &str,
    max_w: f64,
    max_lines: usize,
    measure_width: F,
) -> Vec<String>
where
    F: Fn(f64, &str) -> f64,
{
    let mut lines: Vec<String> = Vec::new();
    let mut line = String::new();

    for word in text.split_whitespace() {
        let try_line = if line.is_empty() {
            word.to_owned()
        } else {
            format!("{line} {word}")
        };
        if !line.is_empty() && measure_width(px, &try_line) > max_w {
            lines.push(line);
            line = word.to_owned();
        } else {
            line = try_line;
        }
    }
    if !line.is_empty() {
        lines.push(line);
    }
    if lines.len() > max_lines && max_lines > 0 {
        lines.truncate(max_lines);
        if let Some(last) = lines.last_mut() {
            last.push('…');
        }
    }
    lines
        .into_iter()
        .map(|l| ellipsis_text(px, &l, max_w, &measure_width))
        .collect()
}
