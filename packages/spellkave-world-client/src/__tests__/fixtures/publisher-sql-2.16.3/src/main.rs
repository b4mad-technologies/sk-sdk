// Generate response.json with the exact endpoint response types, not a TS decoder model.
// From this directory: cargo run --quiet > response.json
// Pinned source: https://github.com/clockworklabs/SpacetimeDB/blob/v2.16.3/crates/client-api/src/routes/database.rs#L1121-L1173
// SqlStmtResult: crates/client-api-messages/src/http.rs.
// SATS ProductValue/SumValue: crates/sats/src/ser/impls.rs;
// numeric output: crates/sats/src/ser/serde.rs; Identity: crates/lib/src/identity.rs.
// The checked-in output was generated offline with these crates at 2.16.3.
use spacetimedb_client_api_messages::http::{SqlStmtResult, SqlStmtStats};
use spacetimedb_lib::{AlgebraicType as T, AlgebraicValue as V, Identity, ProductType, ProductTypeElement, ProductValue, SumType};
use spacetimedb_sats::{GroundSpacetimeType, SumTypeVariant, algebraic_value::ser::value_serialize};
fn main() {
    let schema = ProductType { elements: vec![
        ProductTypeElement::new_named(T::U64, "entity_id"),
        ProductTypeElement::new_named(T::U128, "wide_id"),
        ProductTypeElement::new_named(T::I64, "signed_value"),
        ProductTypeElement::new_named(Identity::get_type(), "identity"),
        ProductTypeElement::new_named(T::option(T::U64), "optional_id"),
        ProductTypeElement::new_named(T::option(T::U64), "absent_id"),
        ProductTypeElement::new_named(T::Sum(SumType { variants: vec![
            SumTypeVariant::new_named(T::unit(), "Public"),
            SumTypeVariant::new_named(T::I64, "Internal"),
        ].into() }), "visibility"),
    ].into() };
    let row: ProductValue = vec![
        V::U64(u64::MAX), V::from(u128::MAX), V::I64(i64::MIN),
        value_serialize(&Identity::from_hex("abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789").unwrap()),
        V::sum(0, V::U64(9007199254740993)), V::sum(1, V::product(ProductValue::default())),
        V::sum(1, V::I64(-9007199254740993)),
    ].into_iter().collect();
    let statements = vec![SqlStmtResult { schema, rows: vec![row], total_duration_micros: 0, stats: SqlStmtStats::default() }];
    println!("{}", serde_json::to_string_pretty(&statements).unwrap());
}
