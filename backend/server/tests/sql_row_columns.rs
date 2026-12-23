//! `sql!` checks the queries; this checks the other half, the columns Rust reads from their rows. `row_i64(&r, "x")`
//! and `try_get("x").ok()` fall back to a default when `x` is not selected, so a typo there would go unnoticed.
//!
//! No database: the sources are parsed, and the columns of each query come from `backend/.sqlx`.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use proc_macro2::{Delimiter, TokenStream, TokenTree};
use quote::ToTokens;
use regex::Regex;
use syn::{ImplItem, Item};

const READERS: [&str; 5] = ["try_get", "row_i64", "row_opt_i64", "row_bool", "row_datetime_opt"];
/// The readers themselves, which receive the column name.
const READER_FILE: &str = "repositories.rs";

struct CachedQuery {
    sql: String,
    columns: Vec<String>,
}

#[derive(Debug, Clone, PartialEq)]
enum Column {
    Name(String),
    Index(usize),
}

struct Function {
    file: String,
    name: String,
    takes_row: bool,
    returns_row: bool,
    /// The columns of each `SELECT` written in the body.
    selects: Vec<Vec<String>>,
    reads: Vec<(Column, usize)>,
    /// Every identifier of the body, to find calls.
    idents: BTreeSet<String>,
}

fn backend() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).parent().expect("backend/").to_path_buf()
}

fn cached_queries() -> Vec<CachedQuery> {
    let mut queries = Vec::new();
    for entry in std::fs::read_dir(backend().join(".sqlx")).expect("backend/.sqlx") {
        let json: serde_json::Value =
            serde_json::from_slice(&std::fs::read(entry.unwrap().path()).unwrap()).expect("sqlx query cache");
        let columns = json["describe"]["columns"].as_array().expect("columns");
        queries.push(CachedQuery {
            sql: json["query"].as_str().expect("query").to_string(),
            columns: columns.iter().map(|c| c["name"].as_str().unwrap().to_string()).collect(),
        });
    }
    queries
}

/// The queries a template can produce: `{news}` is a table when the schema has one, any other slot is a varying part.
fn columns_of(template: &str, queries: &[CachedQuery], tables: &BTreeSet<String>) -> Vec<String> {
    let slot = Regex::new(r"\\\{([a-z_]+)\\\}").unwrap();
    let escaped = regex::escape(template);
    let pattern = slot.replace_all(&escaped, |c: &regex::Captures| {
        if tables.contains(&c[1]) { format!("`{}`", &c[1]) } else { ".*".to_string() }
    });
    let pattern = Regex::new(&format!("(?s)^{pattern}$")).unwrap();
    let mut columns: Vec<String> = Vec::new();
    for query in queries.iter().filter(|q| pattern.is_match(&q.sql)) {
        columns.extend(query.columns.iter().filter(|c| !columns.contains(c)).cloned().collect::<Vec<_>>());
    }
    columns
}

fn rust_files(dir: &Path, out: &mut Vec<PathBuf>) {
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            rust_files(&path, out);
        } else if path.extension().is_some_and(|e| e == "rs") {
            out.push(path);
        }
    }
}

fn is_test(attrs: &[syn::Attribute]) -> bool {
    attrs.iter().any(|a| a.to_token_stream().to_string().contains("test"))
}

struct Scanner<'a> {
    queries: &'a [CachedQuery],
    tables: &'a BTreeSet<String>,
    functions: Vec<Function>,
}

impl Scanner<'_> {
    fn items(&mut self, file: &str, items: &[Item]) {
        for item in items {
            match item {
                Item::Fn(f) if !is_test(&f.attrs) => self.function(file, &f.sig, &f.block),
                Item::Mod(m) if !is_test(&m.attrs) => {
                    if let Some((_, items)) = &m.content {
                        self.items(file, items);
                    }
                }
                Item::Impl(i) => {
                    for item in &i.items {
                        if let ImplItem::Fn(f) = item {
                            self.function(file, &f.sig, &f.block);
                        }
                    }
                }
                _ => {}
            }
        }
    }

    fn function(&mut self, file: &str, sig: &syn::Signature, body: &syn::Block) {
        let mut function = Function {
            file: file.to_string(),
            name: sig.ident.to_string(),
            takes_row: sig.inputs.to_token_stream().to_string().contains("MySqlRow"),
            returns_row: sig.output.to_token_stream().to_string().contains("MySqlRow"),
            selects: Vec::new(),
            reads: Vec::new(),
            idents: BTreeSet::new(),
        };
        self.tokens(body.to_token_stream(), &mut function);
        self.functions.push(function);
    }

    /// Tokens rather than expressions: most reads are inside `json!`, which `syn` does not parse.
    fn tokens(&self, tokens: TokenStream, function: &mut Function) {
        let mut reader: Option<String> = None;
        for token in tokens {
            match &token {
                TokenTree::Ident(ident) => {
                    let ident = ident.to_string();
                    if READERS.contains(&ident.as_str()) {
                        reader = Some(ident.clone());
                    }
                    function.idents.insert(ident);
                }
                TokenTree::Group(group) => {
                    if group.delimiter() == Delimiter::Parenthesis
                        && let Some(name) = reader.take()
                        && let Some(read) = column_argument(&name, group.stream())
                    {
                        function.reads.push(read);
                    }
                    self.tokens(group.stream(), function);
                }
                TokenTree::Literal(literal) => {
                    if let Ok(text) = syn::parse_str::<syn::LitStr>(&literal.to_string())
                        && text.value().trim_start_matches(['(', ' ', '\n']).starts_with("SELECT ")
                    {
                        function.selects.push(columns_of(&text.value(), self.queries, self.tables));
                    }
                }
                TokenTree::Punct(_) => {}
            }
        }
    }
}

/// The column of `try_get("x")` or `row_i64(&r, "x")`; a computed name is out of reach.
fn column_argument(reader: &str, args: TokenStream) -> Option<(Column, usize)> {
    let args: Vec<TokenTree> = args.into_iter().collect();
    let comma = args.iter().position(|t| matches!(t, TokenTree::Punct(p) if p.as_char() == ','));
    let argument = if reader == "try_get" { args.first() } else { args.get(comma? + 1) };
    let TokenTree::Literal(literal) = argument? else { return None };
    let text = literal.to_string();
    let column = match syn::parse_str::<syn::LitStr>(&text) {
        Ok(name) => Column::Name(name.value()),
        Err(_) => Column::Index(text.parse().ok()?),
    };
    Some((column, literal.span().start().line))
}

impl Function {
    /// The result sets `self` can hold: its own queries, and those of the functions that hand it rows.
    fn result_sets<'a>(&'a self, functions: &'a [Function]) -> Vec<&'a Vec<String>> {
        let mut sets: Vec<&Vec<String>> = self.selects.iter().collect();
        for callee in functions.iter().filter(|f| f.returns_row && self.idents.contains(&f.name) && f.name != self.name) {
            sets.extend(callee.selects.iter());
        }
        sets
    }
}

fn provides(set: &[String], column: &Column) -> bool {
    match column {
        // MySQL column names are case-insensitive, sqlx ones are not.
        Column::Name(name) => set.contains(name),
        Column::Index(index) => *index < set.len(),
    }
}

/// Where `column` is read from rows that do not have it. A function that receives a row is checked in each caller.
fn missing(function: &Function, column: &Column, functions: &[Function], depth: usize) -> Vec<String> {
    if !function.takes_row {
        let sets = function.result_sets(functions);
        let found = sets.iter().any(|set| provides(set, column));
        return if found { Vec::new() } else { vec![format!("{}::{}", function.file, function.name)] };
    }
    assert!(depth < 8, "recursive row functions around {}", function.name);
    functions
        .iter()
        .filter(|caller| caller.name != function.name && caller.idents.contains(&function.name))
        .flat_map(|caller| missing(caller, column, functions, depth + 1))
        .collect()
}

fn scan(sources: &BTreeMap<String, String>, queries: &[CachedQuery]) -> (Vec<Function>, Vec<String>) {
    let table = Regex::new(r"(?:FROM|JOIN|INTO|UPDATE) `([a-z_]+)`").unwrap();
    let tables = queries
        .iter()
        .flat_map(|q| table.captures_iter(&q.sql).map(|c| c[1].to_string()).collect::<Vec<_>>())
        .collect();
    let mut scanner = Scanner { queries, tables: &tables, functions: Vec::new() };
    for (file, source) in sources {
        let parsed = syn::parse_file(source).unwrap_or_else(|e| panic!("{file}: {e}"));
        scanner.items(file, &parsed.items);
    }
    let functions = scanner.functions;
    let mut errors = Vec::new();
    for function in functions.iter().filter(|f| f.file != READER_FILE) {
        for (column, line) in &function.reads {
            for reader in missing(function, column, &functions, 0) {
                errors.push(format!("{}:{line}: {column:?} is not selected by {reader}", function.file));
            }
        }
    }
    (functions, errors)
}

#[test]
fn every_column_read_is_selected() {
    let src = backend().join("server/src");
    let mut files = Vec::new();
    rust_files(&src, &mut files);
    let sources = files
        .iter()
        .map(|path| {
            let name = path.strip_prefix(&src).unwrap().to_string_lossy().replace('\\', "/");
            (name, std::fs::read_to_string(path).unwrap().replace("\r\n", "\n"))
        })
        .collect();
    let (functions, errors) = scan(&sources, &cached_queries());

    let reads: usize = functions.iter().map(|f| f.reads.len()).sum();
    assert!(reads > 300, "the scan no longer finds the reads");
    assert!(errors.is_empty(), "columns read but not selected:\n{}", errors.join("\n"));
}

#[test]
fn a_column_that_is_not_selected_is_reported() {
    let queries = [
        CachedQuery { sql: "SELECT id, title FROM `news` WHERE id = ?".into(), columns: vec!["id".into(), "title".into()] },
        CachedQuery { sql: "SELECT id, slug FROM `pages` LIMIT 1".into(), columns: vec!["id".into(), "slug".into()] },
    ];
    let source = r#"
        fn to_json(r: &MySqlRow) -> Value { json!({ "id": row_i64(r, "id"), "slug": row_opt_i64(&r, "slug") }) }
        fn news(db: &Database) {
            let row = run(db.q(sql!("SELECT id, title FROM {news}{filter}", filter = " WHERE id = ?")));
            row.try_get::<Option<String>, _>("title");
            row.try_get::<i64, _>(2);
            to_json(&row);
        }
        fn pages(db: &Database) { to_json(&run(db.q(sql!("SELECT id, slug FROM {pages} LIMIT 1")))); }
    "#;
    let sources = BTreeMap::from([("a.rs".to_string(), source.to_string())]);
    let (_, errors) = scan(&sources, &queries);
    assert_eq!(
        errors,
        [
            r#"a.rs:2: Name("slug") is not selected by a.rs::news"#,
            "a.rs:6: Index(2) is not selected by a.rs::news",
        ]
    );
}
