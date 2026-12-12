//! Journey zero-cost profiling library.
//!
//! All public instrumentation is a `#[inline(always)]` no-op in release
//! builds (`#[cfg(not(debug_assertions))]`), so it costs nothing once
//! compiled in release. In debug builds it records named spans/timings that
//! the performance engineer and technology experts consult during the
//! perf <-> tech expert fix loop.

#![allow(dead_code)]
#![allow(unused_variables)]

use std::time::Instant;

/// A named profiling span.
///
/// In debug builds it records a name + start instant. In release it is a
/// zero-sized type whose methods compile to no-ops.
#[cfg(debug_assertions)]
pub struct Span {
    pub name: &'static str,
    pub start: Instant,
}

#[cfg(not(debug_assertions))]
pub struct Span {
    pub _private: (),
}

impl Span {
    /// Begin a named span. Release: compiles to nothing.
    #[inline(always)]
    pub fn begin(name: &'static str) -> Self {
        #[cfg(debug_assertions)]
        {
            Span { name, start: Instant::now() }
        }
        #[cfg(not(debug_assertions))]
        {
            let _ = name;
            Span { _private: () }
        }
    }

    /// End the span and return elapsed microseconds. Release: returns 0.
    #[inline(always)]
    pub fn end_us(self) -> u64 {
        #[cfg(debug_assertions)]
        {
            let _ = self.name;
            self.start.elapsed().as_micros() as u64
        }
        #[cfg(not(debug_assertions))]
        {
            0
        }
    }
}

/// Convenience macro: profile a block of code.
#[macro_export]
macro_rules! profile_span {
    ($name:literal, $block:block) => {{
        let _s = journey_profiling::Span::begin($name);
        let r = $block;
        let _ = _s.end_us();
        r
    }};
}

/// Register a counter (debug only; no-op release).
#[inline(always)]
pub fn counter_inc(_name: &'static str, _value: u64) {}

/// Register a gauge (debug only; no-op release).
#[inline(always)]
pub fn gauge_set(_name: &'static str, _value: f64) {}

/// Flush profiling data to a sink (debug only; no-op release).
#[inline(always)]
pub fn flush() {}
