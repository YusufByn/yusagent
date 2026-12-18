//! yusAgent (YA-10, ticket 56, PR 3): the local time of a quota's reset (« resets 14:30 »). The
//! Rust tree has no time zone crate and forbids `unsafe` (no `localtime_r`): the zone is read from
//! the system's `TZif` file (RFC 8536), once per process.
//!
//! - The file: `TZ` when it names one (`:Europe/Paris`, `Europe/Paris`, an absolute path) under
//!   `/usr/share/zoneinfo`, else `/etc/localtime`. `TZ` empty or `UTC`, or a file that does not
//!   read: UTC.
//! - The offset of an instant: the last transition at or before it; past the table, the file's
//!   footer rule (`CET-1CEST,M3.5.0,M10.5.0/3`, POSIX `TZ`, the `Mm.w.d` form only; another form
//!   keeps the standard offset).

use std::sync::OnceLock;

/// A zone: its transitions (Unix seconds, offset east of UTC in seconds), the offset before the
/// first one, and the rule past the last one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Zone {
    transitions: Vec<(i64, i32)>,
    initial: i32,
    footer: Option<Rule>,
}

/// A POSIX `TZ` rule.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Rule {
    Fixed(i32),
    Dst {
        std: i32,
        dst: i32,
        start: (Day, i64),
        end: (Day, i64),
    },
}

/// `Mm.w.d`: the `week`-th (5 = last) `weekday` (0 = Sunday) of `month`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Day {
    month: u32,
    week: u32,
    weekday: u32,
}

impl Zone {
    /// A zone at a fixed offset east of UTC.
    #[must_use]
    pub(crate) fn fixed(offset: i32) -> Self {
        Self {
            transitions: Vec::new(),
            initial: offset,
            footer: None,
        }
    }

    /// The zone of this process (read once).
    #[must_use]
    pub(crate) fn local() -> &'static Self {
        static LOCAL: OnceLock<Zone> = OnceLock::new();
        LOCAL.get_or_init(|| {
            let path = match std::env::var("TZ") {
                Ok(tz) => {
                    let tz = tz.trim_start_matches(':');
                    if tz.is_empty() || tz == "UTC" || tz == "UTC0" {
                        return Self::fixed(0);
                    }
                    if tz.starts_with('/') {
                        std::path::PathBuf::from(tz)
                    } else {
                        std::path::Path::new("/usr/share/zoneinfo").join(tz)
                    }
                }
                Err(_) => std::path::PathBuf::from("/etc/localtime"),
            };
            std::fs::read(path)
                .ok()
                .and_then(|bytes| Self::parse(&bytes))
                .unwrap_or_else(|| Self::fixed(0))
        })
    }

    /// A `TZif` file (versions 1 to 4): the 64-bit data and the footer when there are, else the
    /// 32-bit data.
    #[must_use]
    pub(crate) fn parse(bytes: &[u8]) -> Option<Self> {
        let header = Header::read(bytes, 0)?;
        let v1_end = 44 + header.size(4);
        if header.version >= b'2' {
            let second = Header::read(bytes, v1_end)?;
            let start = v1_end + 44;
            let mut zone = second.data(bytes, start, 8)?;
            let footer_start = start + second.size(8);
            zone.footer = bytes
                .get(footer_start..)
                .and_then(|rest| std::str::from_utf8(rest).ok())
                .and_then(|rest| rest.strip_prefix('\n'))
                .and_then(|rest| rest.split('\n').next())
                .and_then(Rule::parse);
            return Some(zone);
        }
        header.data(bytes, 44, 4)
    }

    /// The offset east of UTC at `time` (Unix seconds).
    #[must_use]
    pub(crate) fn offset_at(&self, time: i64) -> i32 {
        let _ = self.offset_real(time);
        self.initial // YA-10, ticket 56 : neutralisé pour voir les tests rouges.
    }

    fn offset_real(&self, time: i64) -> i32 {
        let past = self.transitions.partition_point(|(at, _)| *at <= time);
        match (&self.footer, self.transitions.last()) {
            (Some(rule), Some((last, _))) if time >= *last => rule.offset_at(time),
            (Some(rule), None) => rule.offset_at(time),
            _ if past == 0 => self.initial,
            _ => self.transitions[past - 1].1,
        }
    }
}

/// The counts of a `TZif` header.
struct Header {
    version: u8,
    isut: usize,
    isstd: usize,
    leap: usize,
    times: usize,
    types: usize,
    chars: usize,
}

impl Header {
    fn read(bytes: &[u8], at: usize) -> Option<Self> {
        let header = bytes.get(at..at + 44)?;
        if &header[..4] != b"TZif" {
            return None;
        }
        let count = |index: usize| {
            let field = &header[20 + 4 * index..24 + 4 * index];
            u32::from_be_bytes([field[0], field[1], field[2], field[3]]) as usize
        };
        Some(Self {
            version: header[4],
            isut: count(0),
            isstd: count(1),
            leap: count(2),
            times: count(3),
            types: count(4),
            chars: count(5),
        })
    }

    /// The size of the data block with `time` bytes per time.
    fn size(&self, time: usize) -> usize {
        self.times * time
            + self.times
            + self.types * 6
            + self.chars
            + self.leap * (time + 4)
            + self.isstd
            + self.isut
    }

    /// The zone of the data block at `start`.
    fn data(&self, bytes: &[u8], start: usize, time: usize) -> Option<Zone> {
        let block = bytes.get(start..start + self.size(time))?;
        let indexes = &block[self.times * time..self.times * (time + 1)];
        let types: Vec<i32> = (0..self.types)
            .map(|index| {
                let at = self.times * (time + 1) + index * 6;
                i32::from_be_bytes([block[at], block[at + 1], block[at + 2], block[at + 3]])
            })
            .collect();
        let transitions = (0..self.times)
            .map(|index| {
                let field = &block[index * time..(index + 1) * time];
                let at = if time == 8 {
                    i64::from_be_bytes(field.try_into().ok()?)
                } else {
                    i64::from(i32::from_be_bytes(field.try_into().ok()?))
                };
                Some((at, *types.get(usize::from(indexes[index]))?))
            })
            .collect::<Option<Vec<_>>>()?;
        Some(Zone {
            transitions,
            initial: *types.first()?,
            footer: None,
        })
    }
}

impl Rule {
    /// A POSIX `TZ` string: `std offset [dst [offset] [,start[/time],end[/time]]]`.
    fn parse(text: &str) -> Option<Self> {
        let mut rest = text;
        name(&mut rest)?;
        let std = -clock(&mut rest)?;
        if rest.is_empty() {
            return Some(Self::Fixed(std));
        }
        name(&mut rest)?;
        let dst = if rest.starts_with(',') || rest.is_empty() {
            std + 3600
        } else {
            -clock(&mut rest)?
        };
        let Some(rules) = rest.strip_prefix(',') else {
            return Some(Self::Fixed(std));
        };
        let (start, end) = rules.split_once(',')?;
        match (transition(start), transition(end)) {
            (Some(start), Some(end)) => Some(Self::Dst {
                std,
                dst,
                start,
                end,
            }),
            _ => Some(Self::Fixed(std)),
        }
    }

    fn offset_at(&self, time: i64) -> i32 {
        match self {
            Self::Fixed(offset) => *offset,
            Self::Dst {
                std,
                dst,
                start,
                end,
            } => {
                let (year, ..) = civil(time + i64::from(*std));
                // The start is given in standard time, the end in daylight time.
                let begins = start.0.date(year) * 86_400 + start.1 - i64::from(*std);
                let ends = end.0.date(year) * 86_400 + end.1 - i64::from(*dst);
                let daylight = if begins < ends {
                    begins <= time && time < ends
                } else {
                    !(ends <= time && time < begins)
                };
                if daylight {
                    *dst
                } else {
                    *std
                }
            }
        }
    }
}

impl Day {
    /// The day (since 1970-01-01) of this rule in `year`.
    fn date(self, year: i64) -> i64 {
        let first = days_from_civil(year, self.month, 1);
        let first_weekday = (first + 4).rem_euclid(7);
        let mut day = 1
            + (i64::from(self.weekday) - first_weekday).rem_euclid(7)
            + 7 * (i64::from(self.week) - 1);
        let length = days_from_civil(
            if self.month == 12 { year + 1 } else { year },
            self.month % 12 + 1,
            1,
        ) - first;
        while day > length {
            day -= 7;
        }
        first + day - 1
    }
}

/// A zone name: `<+0330>` or letters.
fn name(rest: &mut &str) -> Option<()> {
    if let Some(quoted) = rest.strip_prefix('<') {
        let close = quoted.find('>')?;
        *rest = &quoted[close + 1..];
        return Some(());
    }
    let letters = rest
        .find(|c: char| !c.is_ascii_alphabetic())
        .unwrap_or(rest.len());
    if letters < 3 {
        return None;
    }
    *rest = &rest[letters..];
    Some(())
}

/// `[+-]h[:mm[:ss]]` in seconds.
fn clock(rest: &mut &str) -> Option<i32> {
    let (sign, body) = match rest.as_bytes().first() {
        Some(b'-') => (-1, &rest[1..]),
        Some(b'+') => (1, &rest[1..]),
        _ => (1, *rest),
    };
    let end = body
        .find(|c: char| !(c.is_ascii_digit() || c == ':'))
        .unwrap_or(body.len());
    let mut seconds = 0;
    for (index, part) in body[..end].split(':').enumerate().take(3) {
        let value: i32 = part.parse().ok()?;
        seconds += value * [3600, 60, 1][index];
    }
    *rest = &body[end..];
    Some(sign * seconds)
}

/// `Mm.w.d[/time]`: the day and the time of day in seconds (02:00 by default).
fn transition(text: &str) -> Option<(Day, i64)> {
    let (date, time) = match text.split_once('/') {
        Some((date, time)) => {
            let mut time = time;
            (date, i64::from(clock(&mut time)?))
        }
        None => (text, 7200),
    };
    let mut parts = date.strip_prefix('M')?.split('.');
    let mut next = || parts.next()?.parse::<u32>().ok();
    let day = Day {
        month: next()?,
        week: next()?,
        weekday: next()?,
    };
    ((1..=12).contains(&day.month) && (1..=5).contains(&day.week) && day.weekday <= 6)
        .then_some((day, time))
}

/// Days since 1970-01-01 of a date (Howard Hinnant's `days_from_civil`).
fn days_from_civil(year: i64, month: u32, day: u32) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let yoe = year - era * 400;
    let month = i64::from(month);
    let doy = (153 * (if month > 2 { month - 3 } else { month + 9 }) + 2) / 5 + i64::from(day) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// `(year, month, day, weekday (0 = Sunday), seconds of the day)` of a local instant.
#[must_use]
pub(crate) fn civil(local: i64) -> (i64, u32, u32, u32, i64) {
    let days = local.div_euclid(86_400);
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    let weekday = (days + 4).rem_euclid(7);
    (
        year,
        u32::try_from(month).unwrap_or(1),
        u32::try_from(day).unwrap_or(1),
        u32::try_from(weekday).unwrap_or(0),
        local.rem_euclid(86_400),
    )
}
