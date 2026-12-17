//! The background answer never reaches the input (answer 4: a late answer is tested here).

use crate::sequence_guard::{GuardOutput, SequenceGuard, HOLD};
use crate::ya_cli::osc::ReplyFilter;
use crate::ya_cli::theme::Background;
use crossterm::event::{Event, KeyCode, KeyEvent, KeyModifiers};
use std::cell::RefCell;
use std::time::Instant;

thread_local! {
    static SEEN: RefCell<Vec<Background>> = const { RefCell::new(Vec::new()) };
}

fn sink(background: Background) {
    SEEN.with(|seen| seen.borrow_mut().push(background));
}

fn seen() -> Vec<Background> {
    SEEN.with(|seen| std::mem::take(&mut *seen.borrow_mut()))
}

fn key(code: KeyCode, modifiers: KeyModifiers) -> Event {
    Event::Key(KeyEvent::new(code, modifiers))
}

/// The events crossterm's parser makes of bytes that arrive in one write
/// (`vendor/crossterm/src/event/sys/unix/parse.rs`): `ESC x` is Alt+x, a control byte is Ctrl+letter,
/// an uppercase letter carries SHIFT.
fn parsed(bytes: &str) -> Vec<Event> {
    let chars: Vec<char> = bytes.chars().collect();
    let mut events = Vec::new();
    let mut index = 0;
    while index < chars.len() {
        let c = chars[index];
        if c == '\u{1b}' && index + 1 < chars.len() {
            events.push(key(KeyCode::Char(chars[index + 1]), KeyModifiers::ALT));
            index += 2;
            continue;
        }
        if c == '\u{1b}' {
            events.push(key(KeyCode::Esc, KeyModifiers::NONE));
        } else if ('\u{1}'..='\u{1a}').contains(&c) {
            let letter = char::from(b'a' + (c as u8) - 1);
            events.push(key(KeyCode::Char(letter), KeyModifiers::CONTROL));
        } else if c.is_uppercase() {
            events.push(key(KeyCode::Char(c), KeyModifiers::SHIFT));
        } else {
            events.push(key(KeyCode::Char(c), KeyModifiers::NONE));
        }
        index += 1;
    }
    events
}

const LIGHT_BEL: &str = "\u{1b}]11;rgb:ffff/ffff/ffff\u{7}";
const DARK_ST: &str = "\u{1b}]11;rgb:1818/1818/1B1B\u{1b}\\";

#[test]
fn an_answer_in_one_write_is_removed_and_read() {
    let mut filter = ReplyFilter::new(sink);
    assert_eq!(filter.strip(&parsed(LIGHT_BEL)), Vec::<Event>::new());
    assert_eq!(seen(), vec![Background::Light]);
    assert_eq!(filter.strip(&parsed(DARK_ST)), Vec::<Event>::new());
    assert_eq!(seen(), vec![Background::Dark]);
}

#[test]
fn typing_around_an_answer_is_kept() {
    let mut filter = ReplyFilter::new(sink);
    let write = format!("ab{LIGHT_BEL}c");
    assert_eq!(filter.strip(&parsed(&write)), parsed("abc"));
    assert_eq!(seen(), vec![Background::Light]);
}

#[test]
fn a_typed_alt_bracket_is_kept() {
    let mut filter = ReplyFilter::new(sink);
    for typed in ["\u{1b}]", "\u{1b}]1", "\u{1b}]12;x", "\u{1b}]abc"] {
        assert_eq!(filter.strip(&parsed(typed)), parsed(typed), "{typed:?}");
    }
    assert_eq!(seen(), Vec::new());
}

/// An answer cut between two writes: its tail never reaches the input either.
#[test]
fn an_answer_split_across_writes_is_removed() {
    let mut filter = ReplyFilter::new(sink);
    assert_eq!(
        filter.strip(&parsed("\u{1b}]11;rgb:ff")),
        Vec::<Event>::new()
    );
    assert_eq!(filter.strip(&parsed("ff/ffff/ffff\u{7}x")), parsed("x"));
    assert_eq!(seen(), vec![Background::Light]);
}

/// A cut answer whose tail never comes does not swallow what is typed next.
#[test]
fn an_unfinished_answer_gives_the_input_back() {
    let mut filter = ReplyFilter::new(sink);
    assert_eq!(
        filter.strip(&parsed("\u{1b}]11;rgb:ff")),
        Vec::<Event>::new()
    );
    assert_eq!(filter.strip(&parsed("hello world")), parsed("hello world"));
    assert_eq!(seen(), Vec::new());
}

/// The reader's whole chain (filter, then the sequence guard), long after the wait: a late
/// answer, in one write or with its `ESC` alone in a first write, types nothing.
#[test]
fn a_late_answer_never_reaches_the_input() {
    let now = Instant::now();
    let typed = |outputs: &[GuardOutput]| -> Vec<Event> {
        outputs
            .iter()
            .filter_map(|output| match output {
                GuardOutput::Event(event @ Event::Key(_)) => Some(event.clone()),
                _ => None,
            })
            .collect()
    };
    // One write.
    let mut filter = ReplyFilter::new(sink);
    let mut guard = SequenceGuard::default();
    let mut outputs = Vec::new();
    for event in filter.strip(&parsed(LIGHT_BEL)) {
        outputs.extend(guard.feed(event, now));
    }
    outputs.extend(guard.flush_expired(now + HOLD * 2));
    assert_eq!(typed(&outputs), Vec::<Event>::new());
    // The `ESC` alone, then the rest within the guard's hold.
    let mut filter = ReplyFilter::new(sink);
    let mut guard = SequenceGuard::default();
    let mut outputs = Vec::new();
    for event in filter.strip(&[key(KeyCode::Esc, KeyModifiers::NONE)]) {
        outputs.extend(guard.feed(event, now));
    }
    let tail: Vec<Event> = LIGHT_BEL
        .chars()
        .skip(1)
        .map(|c| {
            if c == '\u{7}' {
                key(KeyCode::Char('g'), KeyModifiers::CONTROL)
            } else {
                key(KeyCode::Char(c), KeyModifiers::NONE)
            }
        })
        .collect();
    for event in filter.strip(&tail) {
        outputs.extend(guard.feed(event, now));
    }
    outputs.extend(guard.flush_expired(now + HOLD * 2));
    assert_eq!(typed(&outputs), Vec::<Event>::new());
    let _ = seen();
}
