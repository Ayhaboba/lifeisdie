// The falling rule is adapted from Sandspiel's update_sand at 9936e06b07a583aedfba9589c0cead2917f405fb.
// Copyright (c) 2018 Max Bittker. See third-party/sandspiel.LICENSE.
use serde::Serialize;
use std::sync::LazyLock;

pub const WIDTH: usize = 37;
pub const HEIGHT: usize = 28;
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

struct Tank {
    grains: [bool; WIDTH * HEIGHT],
    tick: usize,
}

impl Tank {
    fn new() -> Self {
        Self { grains: [false; WIDTH * HEIGHT], tick: 0 }
    }

    fn emit(&mut self, column: usize) -> bool {
        if self.grains[column] {
            return false;
        }
        self.grains[column] = true;
        true
    }

    fn step(&mut self) {
        for y in (0..HEIGHT - 1).rev() {
            for i in 0..WIDTH {
                let x = if self.tick % 2 == 0 { i } else { WIDTH - 1 - i };
                let from = y * WIDTH + x;
                if !self.grains[from] {
                    continue;
                }
                let below = from + WIDTH;
                if allowed(below) && !self.grains[below] {
                    self.grains.swap(from, below);
                    continue;
                }
                let right_first = (x ^ y ^ self.tick) & 1 == 0;
                let directions = if right_first { [1isize, -1] } else { [-1, 1] };
                for direction in directions {
                    let Some(side) = x.checked_add_signed(direction).filter(|&side| side < WIDTH) else {
                        continue;
                    };
                    let diagonal = (y + 1) * WIDTH + side;
                    if allowed(diagonal) && !self.grains[diagonal] {
                        self.grains.swap(from, diagonal);
                        break;
                    }
                }
            }
        }
        self.tick += 1;
    }
}

#[derive(Serialize)]
pub struct Frame {
    pub width: usize,
    pub height: usize,
    pub elapsed_ms: u64,
    pub duration_ms: u64,
    pub upper: Vec<usize>,
    pub lower: Vec<usize>,
}

pub fn frame(elapsed_ms: u64, duration_ms: u64, unix_ms: u64) -> Frame {
    let elapsed_ms = elapsed_ms.min(duration_ms);
    let capacity = FLOOR.len();
    let target = if duration_ms == 0 {
        0
    } else {
        (u128::from(elapsed_ms) * capacity as u128 / u128::from(duration_ms)) as usize
    };
    let active = elapsed_ms > 0 && elapsed_ms < duration_ms;
    let moving = if active { target.min(8) } else { 0 };
    let mut tank = Tank::new();
    for &index in FLOOR.iter().take(target - moving) {
        tank.grains[index] = true;
    }

    let phase = (unix_ms / 34 % 25) as usize;
    let mut pending = moving;
    for tick in 0..28 + phase {
        if pending > 0 && (tick + phase) % 4 == 0 && tank.emit(CENTER) {
            pending -= 1;
        }
        tank.step();
    }
    // Preserve the amount of sand if the throat is blocked near the end.
    for &index in FLOOR.iter() {
        if pending == 0 {
            break;
        }
        if !tank.grains[index] {
            tank.grains[index] = true;
            pending -= 1;
        }
    }

    Frame {
        width: WIDTH,
        height: HEIGHT,
        elapsed_ms,
        duration_ms,
        upper: RESERVOIR.iter().take(capacity - target).copied().collect(),
        lower: tank.grains.iter().enumerate().filter_map(|(i, &grain)| grain.then_some(i)).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn center_grain_falls_to_the_floor_and_stays_inside() {
        let mut tank = Tank::new();
        assert!(tank.emit(CENTER));
        for _ in 0..HEIGHT {
            tank.step();
        }
        assert!(tank.grains[(HEIGHT - 1) * WIDTH + CENTER]);
        assert_eq!(tank.grains.iter().filter(|&&grain| grain).count(), 1);
    }

    #[test]
    fn elapsed_time_and_particle_mass_are_preserved() {
        for elapsed in [0, 100, 19_872, 30_000, 59_999, 60_000] {
            let frame = frame(elapsed, 60_000, 123_456);
            assert_eq!(frame.elapsed_ms, elapsed);
            assert_eq!(frame.lower.len() + frame.upper.len(), FLOOR.len());
            assert!(frame.lower.into_iter().all(allowed));
        }
    }

    #[test]
    fn active_frames_move_grains() {
        let a = frame(20_000, 60_000, 1000);
        let b = frame(20_000, 60_000, 1220);
        assert_ne!(a.lower, b.lower);
        assert_eq!(a.lower.len(), b.lower.len());
    }
}
