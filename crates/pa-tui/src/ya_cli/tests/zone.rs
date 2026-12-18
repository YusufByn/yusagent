//! The local time of a reset (PR 3): a `TZif` file read without a time zone crate.

use crate::ya_cli::zone::Zone;

/// A `TZif` file: `types` (offsets), `transitions` (time, type), the footer; version 2 carries
/// the same data in 32 and 64 bits.
fn tzif(version: u8, types: &[i32], transitions: &[(i64, u8)], footer: &str) -> Vec<u8> {
    let block = |wide: bool| {
        let mut out = b"TZif".to_vec();
        out.push(version);
        out.extend([0; 15]);
        let chars = 4 * types.len();
        for count in [0, 0, 0, transitions.len(), types.len(), chars] {
            out.extend(u32::try_from(count).unwrap().to_be_bytes());
        }
        for (at, _) in transitions {
            if wide {
                out.extend(at.to_be_bytes());
            } else {
                out.extend(i32::try_from(*at).unwrap().to_be_bytes());
            }
        }
        out.extend(transitions.iter().map(|(_, kind)| *kind));
        for (index, offset) in types.iter().enumerate() {
            out.extend(offset.to_be_bytes());
            out.push(u8::from(index > 0));
            out.push(u8::try_from(4 * index).unwrap());
        }
        for _ in types {
            out.extend(b"ABC\0");
        }
        out
    };
    let mut file = block(false);
    if version >= b'2' {
        file.extend(block(true));
        file.extend(format!("\n{footer}\n").as_bytes());
    }
    file
}

/// 2027 around Paris's changes: 28 March and 31 October, 01:00 UTC.
const SPRING: i64 = 1_806_195_600;
const AUTUMN: i64 = 1_824_944_400;
const JANUARY: i64 = 1_800_014_400;
const JULY: i64 = 1_815_652_800;

#[test]
fn the_footer_rule_gives_the_offset_past_the_table() {
    let zone = Zone::parse(&tzif(
        b'2',
        &[561, 3_600],
        &[(1_000_000_000, 1)],
        "CET-1CEST,M3.5.0,M10.5.0/3",
    ))
    .expect("a TZif file");
    assert_eq!(
        zone.offset_at(999_999_999),
        561,
        "before the first transition"
    );
    assert_eq!(zone.offset_at(JANUARY), 3_600);
    assert_eq!(zone.offset_at(JULY), 7_200);
    assert_eq!(zone.offset_at(SPRING - 1), 3_600);
    assert_eq!(zone.offset_at(SPRING), 7_200);
    assert_eq!(zone.offset_at(AUTUMN - 1), 7_200);
    assert_eq!(zone.offset_at(AUTUMN), 3_600);
}

#[test]
fn the_table_gives_the_offset_before_its_end() {
    // Version 1: 32-bit data, no footer.
    let zone = Zone::parse(&tzif(
        b'\0',
        &[0, 3_600, 7_200],
        &[(SPRING, 2), (AUTUMN, 1)],
        "",
    ))
    .expect("a TZif file");
    assert_eq!(zone.offset_at(JANUARY), 0);
    assert_eq!(zone.offset_at(JULY), 7_200);
    assert_eq!(
        zone.offset_at(AUTUMN + 86_400),
        3_600,
        "the last type stays"
    );
}

#[test]
fn a_fixed_footer_and_a_southern_rule() {
    let tehran = Zone::parse(&tzif(b'2', &[12_600], &[], "<+0330>-3:30")).unwrap();
    assert_eq!(tehran.offset_at(JULY), 12_600);
    // Santiago: daylight time from September to April.
    let santiago = Zone::parse(&tzif(
        b'2',
        &[-14_400],
        &[],
        "<-04>4<-03>,M9.1.6/24,M4.1.6/24",
    ))
    .unwrap();
    assert_eq!(santiago.offset_at(JANUARY), -10_800);
    assert_eq!(santiago.offset_at(JULY), -14_400);
}

#[test]
fn something_else_is_not_a_zone() {
    assert!(Zone::parse(b"not a zone").is_none());
    assert!(Zone::parse(b"TZif2").is_none());
    assert_eq!(Zone::fixed(3_600).offset_at(JULY), 3_600);
}
