//! `sql!` keeps the runtime table prefix (`{news}`) that `sqlx::query!` cannot express, and still has every query
//! checked by it: the macro also emits `sqlx::query!` on the same text without prefix, in code that never runs.
//! Syntax, tables, columns and the number of `?` are verified against `backend/.sqlx` (or a live `DATABASE_URL`).

mod template;

use proc_macro::TokenStream;
use quote::quote;
use syn::parse::{Parse, ParseStream};
use syn::punctuated::Punctuated;
use syn::{Arm, Block, Expr, Ident, Lit, LitStr, Stmt, Token, parse_macro_input};

use template::{count_placeholders, render, strip_table_braces};

/// A checked SQL template, for `Database::q`.
///
/// ```ignore
/// sql!("SELECT id FROM {news} WHERE slug = ?")
///
/// // A part that varies: every branch must be a literal, and every branch is checked.
/// sql!("SELECT title_{col} AS title FROM {news}{filter}",
///     col = if fr { "fr" } else { "en" },
///     filter = if preview { "" } else { " WHERE is_published = 1" })
///
/// // A list whose length is known at run time.
/// sql!("SELECT id FROM {news} WHERE id IN ({ids})", ids = placeholders(ids.len()))
/// ```
#[proc_macro]
pub fn sql(input: TokenStream) -> TokenStream {
    let input = parse_macro_input!(input as SqlInput);
    input.expand().unwrap_or_else(|e| e.to_compile_error()).into()
}

struct SqlInput {
    template: LitStr,
    parts: Vec<Part>,
}

struct Part {
    name: Ident,
    value: PartValue,
}

enum PartValue {
    /// The expression picks one of these literals.
    Branches { expr: Expr, literals: Vec<String> },
    /// `placeholders(n)`: `?, ?, …`.
    Placeholders(Expr),
}

impl Parse for SqlInput {
    fn parse(input: ParseStream) -> syn::Result<Self> {
        let template = input.parse()?;
        if input.is_empty() {
            return Ok(Self { template, parts: Vec::new() });
        }
        input.parse::<Token![,]>()?;
        let parts = Punctuated::<Part, Token![,]>::parse_terminated(input)?;
        Ok(Self { template, parts: parts.into_iter().collect() })
    }
}

impl Parse for Part {
    fn parse(input: ParseStream) -> syn::Result<Self> {
        let name = input.parse()?;
        input.parse::<Token![=]>()?;
        let expr: Expr = input.parse()?;
        if let Expr::Call(call) = &expr
            && let Expr::Path(path) = &*call.func
            && path.path.is_ident("placeholders")
            && call.args.len() == 1
        {
            return Ok(Self { name, value: PartValue::Placeholders(call.args[0].clone()) });
        }
        let mut literals = Vec::new();
        collect_literals(&expr, &mut literals)?;
        Ok(Self { name, value: PartValue::Branches { expr, literals } })
    }
}

/// The literals `expr` can evaluate to; anything else could carry unchecked SQL.
fn collect_literals(expr: &Expr, out: &mut Vec<String>) -> syn::Result<()> {
    match expr {
        Expr::Lit(lit) if matches!(lit.lit, Lit::Str(_)) => {
            if let Lit::Str(s) = &lit.lit {
                out.push(s.value());
            }
            Ok(())
        }
        Expr::Block(block) => collect_block(&block.block, out),
        Expr::If(expr_if) => {
            collect_block(&expr_if.then_branch, out)?;
            match &expr_if.else_branch {
                Some((_, other)) => collect_literals(other, out),
                None => Err(syn::Error::new_spanned(expr, "sql!: this `if` needs an `else`")),
            }
        }
        Expr::Match(expr_match) => {
            expr_match.arms.iter().try_for_each(|Arm { body, .. }| collect_literals(body, out))
        }
        _ => Err(syn::Error::new_spanned(
            expr,
            "sql!: a varying part must be a string literal, an `if`/`match` between literals, or `placeholders(n)`",
        )),
    }
}

fn collect_block(block: &Block, out: &mut Vec<String>) -> syn::Result<()> {
    match block.stmts.as_slice() {
        [Stmt::Expr(expr, None)] => collect_literals(expr, out),
        _ => Err(syn::Error::new_spanned(block, "sql!: this branch must be a single string literal")),
    }
}

impl SqlInput {
    fn expand(&self) -> syn::Result<proc_macro2::TokenStream> {
        let template = &self.template;
        let checks = self.checks()?.into_iter().map(|sql| {
            let binds = vec![quote!(0i32); count_placeholders(&sql)];
            let sql = LitStr::new(&sql, template.span());
            quote!(const _: fn() = || { let _ = ::sqlx::query!(#sql #(, #binds)*); };)
        });
        let value = if self.parts.is_empty() {
            quote!(crate::db::Sql::checked(#template))
        } else {
            let parts = self.parts.iter().map(|part| {
                let name = part.name.to_string();
                match &part.value {
                    PartValue::Branches { expr, .. } => quote!((#name, ::std::borrow::Cow::Borrowed(#expr))),
                    PartValue::Placeholders(n) => {
                        quote!((#name, ::std::borrow::Cow::Owned(crate::db::placeholders(#n))))
                    }
                }
            });
            quote!(crate::db::Sql::assembled(#template, &[#(#parts),*]))
        };
        Ok(quote!({ #(#checks)* #value }))
    }

    /// The SQL texts to check: each branch of each part once, the other parts on their first branch. Parts are
    /// independent pieces of SQL, so their full product would only repeat the same checks.
    fn checks(&self) -> syn::Result<Vec<String>> {
        let options: Vec<Vec<&str>> = self
            .parts
            .iter()
            .map(|part| match &part.value {
                PartValue::Branches { literals, .. } => literals.iter().map(String::as_str).collect(),
                PartValue::Placeholders(_) => vec!["?"],
            })
            .collect();
        for (i, part) in self.parts.iter().enumerate() {
            let slot = format!("{{{}}}", part.name);
            let used = self.template.value().contains(&slot)
                || options[..i].iter().flatten().any(|text| text.contains(&slot));
            if !used {
                return Err(syn::Error::new(part.name.span(), format!("sql!: `{slot}` is not in the query")));
            }
        }

        let mut checks: Vec<String> = Vec::new();
        for varying in 0..self.parts.len().max(1) {
            for branch in 0..options.get(varying).map_or(1, Vec::len) {
                let values = self.parts.iter().enumerate().map(|(i, part)| {
                    (part.name.to_string(), options[i][if i == varying { branch } else { 0 }])
                });
                let sql = strip_table_braces(&render(&self.template.value(), values));
                if !checks.contains(&sql) {
                    checks.push(sql);
                }
            }
        }
        Ok(checks)
    }
}
