// The diagonal settling rule is adapted from Sandspiel's update_sand at
// 9936e06b07a583aedfba9589c0cead2917f405fb.
// Copyright (c) 2018 Max Bittker. See third-party/sandspiel.LICENSE.
use serde::Serialize;
use std::sync::LazyLock;

pub const WIDTH: usize = 37;
pub const HEIGHT: usize = 28;
pub const STEPS: u64 = 10_000;
pub const FLIGHT_MS: u64 = 780;
const CENTER: usize = WIDTH / 2;

static FLOOR: LazyLock<Vec<usize>> = LazyLock::new(|| {
    let mut cells = chamber();
    cells.sort_by_key(|&index| {
        let x = index % WIDTH;
        let y = index / WIDTH;
        ((HEIGHT - 1 - y) * 2 + x.abs_diff(CENTER), x)
    });
    cells
});
static RESERVOIR: LazyLock<Vec<usize>> = LazyLock::new(chamber);

fn chamber() -> Vec<usize> {
    (0..WIDTH * HEIGHT).filter(|&index| allowed(index)).collect()
}

fn allowed(index: usize) -> bool {
    let y = index / WIDTH;
    y < HEIGHT && (index % WIDTH).abs_diff(CENTER) <= 1 + y * (CENTER - 1) / (HEIGHT - 1)
}

fn step_at(elapsed: u64, duration: u64) -> u64 {
    (u128::from(elapsed.min(duration)) * u128::from(STEPS) / u128::from(duration)) as u64
}

fn start_of(step: u64, duration: u64) -> u64 {
    (u128::from(step) * u128::from(duration)).div_ceil(u128::from(STEPS)) as u64
}

fn collect_lower(step: u64) -> Vec<usize> {
    let n = step as usize * FLOOR.len() / STEPS as usize;
    FLOOR.iter().take(n).copied().collect()
}

#[derive(Serialize)]
pub struct Grain {
    pub step: u64,
    pub x: f32,
    pub y: f32,
}

#[derive(Serialize)]
pub struct Frame {
    pub elapsed_ms: u64,
    pub duration_ms: u64,
    pub step: u64,
    pub upper: Vec<usize>,
    pub lower: Vec<usize>,
    pub falling: Vec<Grain>,
}

pub fn frame(age: u64, duration: u64) -> Frame {
    let elapsed_ms = age.min(duration);
    let step = step_at(elapsed_ms, duration);
    let settled_step = step_at(age.saturating_sub(FLIGHT_MS), duration);
    let lower = collect_lower(settled_step);
    let mut surface = [HEIGHT as f32 - 0.5; WIDTH];
    for &index in &lower {
        let x = index % WIDTH;
        surface[x] = surface[x].min((index / WIDTH) as f32 - 0.5);
    }
    let falling = (settled_step + 1..=step)
        .filter_map(|ordinal| {
            let time = age - start_of(ordinal, duration);
            if time >= FLIGHT_MS {
                return None;
            }

            // Acceleration carries the grain down the neck. At contact, it
            // slides toward the lower of the two neighboring pile surfaces.
            let lane = ordinal as usize % 3;
            let column = CENTER + lane - 1;
            let x = column as f32 + 0.5;
            let phase = time as f32 / FLIGHT_MS as f32;
            let y = -4.0 + phase * phase * (HEIGHT as f32 + 4.0) * 1.65;
            let impact = surface[column];
            if y <= impact {
                return Some(Grain { step: ordinal, x, y });
            }
            let shifted = if surface[column - 1] > surface[column + 1] {
                column - 1
            } else {
                column + 1
            };
            let slide = ((y - impact) / 4.0).clamp(0.0, 1.0);
            Some(Grain {
                step: ordinal,
                x: x + (shifted as f32 - column as f32) * slide,
                y: (impact + (surface[shifted] - impact).max(0.0) * slide).max(-4.0),
            })
        })
        .collect();
    let remaining = (STEPS - step) as usize * RESERVOIR.len() / STEPS as usize;
    Frame {
        elapsed_ms,
        duration_ms: duration,
        step,
        upper: RESERVOIR.iter().take(remaining).copied().collect(),
        lower,
        falling,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_crossed_hundredth_emits_a_grain() {
        let duration = 10_000_000;
        let edge = start_of(2987, duration);
        let before = frame(edge - 1, duration);
        let crossing = frame(edge, duration);
        let settled = frame(edge + FLIGHT_MS, duration);
        assert_eq!(before.step, 2986);
        assert!(before.falling.is_empty());
        assert_eq!(crossing.step, 2987);
        assert_eq!(crossing.falling.len(), 1);
        assert_eq!(crossing.falling[0].step, 2987);
        assert!(settled.falling.is_empty());
        assert_eq!(settled.step, 2987);
    }

    #[test]
    fn a_jump_crossing_three_thresholds_shows_three_grains() {
        let duration = 3_000_000;
        let frame = frame(start_of(2989, duration), duration);
        let steps: Vec<_> = frame.falling.iter().map(|grain| grain.step).collect();
        assert_eq!(steps, [2987, 2988, 2989]);
    }

    #[test]
    fn falling_grain_accelerates_and_final_grain_can_settle_after_end() {
        let duration = 86_400_000;
        let earlier = frame(duration + 160, duration);
        let later = frame(duration + 390, duration);
        let finished = frame(duration + FLIGHT_MS, duration);
        assert_eq!(earlier.falling.len(), 1);
        assert!(later.falling[0].y > earlier.falling[0].y);
        assert_eq!(finished.elapsed_ms, duration);
        assert_eq!(finished.step, STEPS);
        assert!(finished.falling.is_empty() && finished.upper.is_empty());
        assert_eq!(finished.lower.len(), FLOOR.len());
    }
}
