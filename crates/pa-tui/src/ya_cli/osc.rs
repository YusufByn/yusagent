//! The background answer never reaches the input (stub).

use super::theme::Background;
use crossterm::event::Event;

pub(crate) struct ReplyFilter {
    _sink: fn(Background),
}

impl ReplyFilter {
    pub(crate) fn new(sink: fn(Background)) -> Self {
        Self { _sink: sink }
    }

    pub(crate) fn strip(&mut self, events: Vec<Event>) -> Vec<Event> {
        events
    }
}
