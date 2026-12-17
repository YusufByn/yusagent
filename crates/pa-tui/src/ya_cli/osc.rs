//! The terminal's background answer (`ESC ] 11 ; rgb:R/G/B` then BEL or `ESC \`) never reaches
//! the input, early or late. crossterm parses it as keys (`vendor/crossterm/src/event/sys/unix/
//! parse.rs`): `ESC ]` is Alt+`]`, each byte a character, BEL Ctrl+G, `ESC \` Alt+`\`. The reader
//! hands every write here before the sequence guard; an answer is removed and read, the rest
//! passes unchanged. An answer cut between two writes keeps being removed in the next one while
//! its characters still fit the answer's shape.

use super::theme::{parse_reply, Background};
use crossterm::event::{Event, KeyCode, KeyEventKind, KeyModifiers};

/// The characters after Alt+`]` that make an answer.
const PREFIX: [char; 3] = ['1', '1', ';'];
/// The longest body read (`rgba:ffff/ffff/ffff/ffff` has 24 characters).
const MAX_BODY: usize = 32;

pub(crate) struct ReplyFilter {
    sink: fn(Background),
    /// The body of an answer being read.
    body: Option<String>,
}

impl ReplyFilter {
    pub(crate) fn new(sink: fn(Background)) -> Self {
        Self { sink, body: None }
    }

    /// One terminal write's events, without the background answers.
    pub(crate) fn strip(&mut self, events: Vec<Event>) -> Vec<Event> {
        let mut out = Vec::with_capacity(events.len());
        let mut index = 0;
        while index < events.len() {
            let event = &events[index];
            if let Some(body) = self.body.as_mut() {
                if is_end(event) {
                    if let Some(background) = parse_reply(body) {
                        (self.sink)(background);
                    }
                    self.body = None;
                    index += 1;
                    continue;
                }
                match plain_char(event) {
                    Some(c) if body.len() < MAX_BODY && fits(body, c) => {
                        body.push(c);
                        index += 1;
                        continue;
                    }
                    _ => self.body = None,
                }
            }
            if is_opener(event) && starts_reply(&events[index + 1..]) {
                self.body = Some(String::new());
                index += 1 + PREFIX.len();
                continue;
            }
            out.push(event.clone());
            index += 1;
        }
        out
    }
}

fn is_opener(event: &Event) -> bool {
    matches!(event, Event::Key(key) if key.kind == KeyEventKind::Press
        && key.code == KeyCode::Char(']')
        && key.modifiers == KeyModifiers::ALT)
}

fn starts_reply(rest: &[Event]) -> bool {
    rest.len() >= PREFIX.len()
        && PREFIX
            .iter()
            .zip(rest)
            .all(|(want, event)| plain_char(event) == Some(*want))
}

/// BEL (Ctrl+G) or `ESC \` (Alt+`\`).
fn is_end(event: &Event) -> bool {
    let Event::Key(key) = event else {
        return false;
    };
    key.kind == KeyEventKind::Press
        && ((key.code == KeyCode::Char('g') && key.modifiers == KeyModifiers::CONTROL)
            || (key.code == KeyCode::Char('\\') && key.modifiers == KeyModifiers::ALT))
}

/// A character as crossterm delivers a plain byte: no modifier, or SHIFT for an uppercase one.
fn plain_char(event: &Event) -> Option<char> {
    let Event::Key(key) = event else {
        return None;
    };
    let KeyCode::Char(c) = key.code else {
        return None;
    };
    let plain = key.modifiers == KeyModifiers::NONE || key.modifiers == KeyModifiers::SHIFT;
    (key.kind == KeyEventKind::Press && plain).then_some(c)
}

/// Whether `body` followed by `c` can still be an answer's body: a start of `rgb:` or `rgba:`,
/// then hex digits and slashes.
fn fits(body: &str, c: char) -> bool {
    let next = format!("{body}{c}");
    ["rgb:", "rgba:"].iter().any(|head| {
        head.starts_with(next.as_str())
            || next
                .strip_prefix(head)
                .is_some_and(|rest| rest.chars().all(|ch| ch.is_ascii_hexdigit() || ch == '/'))
    })
}
