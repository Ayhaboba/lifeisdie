use rapier2d::prelude::*;
use serde::Serialize;
use std::collections::VecDeque;
use std::sync::LazyLock;

const HALF_WIDTH: f32 = 18.5;
const HALF_HEIGHT: f32 = 28.0;
const NECK: f32 = 1.4;
const NECK_HEIGHT: f32 = 4.0;
const RADIUS: f32 = 0.48;
const DUST_RADIUS: f32 = 0.22;
const OUTLET: f32 = -NECK_HEIGHT + 0.75;
const DT_MS: u64 = 12;
const STEPS: u64 = 10_000;

static PACKING: LazyLock<Vec<Vector>> = LazyLock::new(|| {
    let mut places = Vec::new();
    let mut row = 0;
    let mut y = HALF_HEIGHT - RADIUS - 0.03;
    while y > 0.0 {
        let half = NECK + (HALF_WIDTH - NECK) * y / HALF_HEIGHT;
        let spacing = 2.0 * RADIUS + 0.01;
        let offset = if row % 2 == 0 { 0.0 } else { spacing / 2.0 };
        for col in -20..=20 {
            let x = col as f32 * spacing + offset;
            if x.abs() + 1.22 * RADIUS < half {
                places.push(Vector::new(x, y));
            }
        }
        y -= spacing * 0.87;
        row += 1;
    }
    places.sort_by(|a, b| {
        let priority = |p: &Vector| HALF_HEIGHT - p.y + p.x.abs() * 0.50;
        priority(a).total_cmp(&priority(b))
    });
    places
});

fn step_at(elapsed: u64, duration: u64) -> u64 {
    (u128::from(elapsed.min(duration)) * u128::from(STEPS) / u128::from(duration)) as u64
}

fn transfer_count(step: u64) -> usize {
    PACKING.len() * step as usize / STEPS as usize
}

#[derive(Serialize)]
pub struct Frame {
    pub elapsed_ms: u64,
    pub duration_ms: u64,
    pub step: u64,
    pub moving: bool,
    /// Rapier body snapshots: stable id, x, y, radius.
    pub particles: Vec<(u64, f32, f32, f32)>,
}

struct Scene {
    world: PhysicsWorld,
    stock: Vec<RigidBodyHandle>,
    lower: Vec<RigidBodyHandle>,
    dust: Vec<(RigidBodyHandle, u64)>,
    outlet_body: Option<(RigidBodyHandle, f32)>,
    time: u64,
    last_pulse: Option<u64>,
    step: u64,
    puffs: usize,
}

impl Scene {
    fn new(age: u64, duration: u64) -> Self {
        let time = age.saturating_sub(160) / DT_MS * DT_MS;
        let step = step_at(time, duration);
        let mut world = PhysicsWorld::new();
        world.gravity = Vector::new(0.0, 340.0);
        world.integration_parameters.dt = DT_MS as f32 / 1000.0;
        world.integration_parameters.max_ccd_substeps = 2;
        let wall = |world: &mut PhysicsWorld, x, y, x1, y1| {
            world.insert_collider(
                ColliderBuilder::capsule_from_endpoints(Vector::new(x, y), Vector::new(x1, y1), 0.025)
                    .friction(0.82),
                None,
            );
        };
        let roof = -NECK_HEIGHT - HALF_HEIGHT;
        for sign in [-1.0, 1.0] {
            wall(&mut world, sign * HALF_WIDTH, roof, sign * NECK, -NECK_HEIGHT);
            wall(&mut world, sign * NECK, -NECK_HEIGHT, sign * NECK, 0.0);
            wall(&mut world, sign * NECK, 0.0, sign * HALF_WIDTH, HALF_HEIGHT);
        }
        wall(&mut world, -HALF_WIDTH, HALF_HEIGHT, HALF_WIDTH, HALF_HEIGHT);
        wall(&mut world, -HALF_WIDTH, roof, HALF_WIDTH, roof);
        // The clock opens a measured feeder; this small gate supports the
        // upper bed between releases. Released bodies cross the remaining neck.
        wall(&mut world, -NECK, -NECK_HEIGHT, NECK, -NECK_HEIGHT);

        let n = transfer_count(step);
        let lower = PACKING.iter().take(n).map(|p| grain(&mut world, *p, RADIUS, true)).collect();
        let mut upper: Vec<_> = PACKING.iter().copied().collect();
        upper.sort_by(|a, b| a.y.total_cmp(&b.y).then(a.x.abs().total_cmp(&b.x.abs())));
        let stock = upper.iter().take(PACKING.len() - n)
            .map(|p| grain(&mut world, Vector::new(p.x, -NECK_HEIGHT - p.y), RADIUS, true))
            .collect();

        Self { world, stock, lower, dust: Vec::new(), outlet_body: None, time, last_pulse: None, step, puffs: 0 }
    }

    fn remove_stock(&mut self) -> Option<RigidBodyHandle> {
        let index = self.stock.iter().enumerate().max_by(|(_, a), (_, b)| {
            let score = |body: &RigidBodyHandle| {
                let p = self.world.bodies[*body].translation();
                p.y - p.x.abs() * 0.25
            };
            score(a).total_cmp(&score(b))
        })?.0;
        let handle = self.stock.swap_remove(index);
        let p = self.world.bodies[handle].translation();
        for other in &self.stock {
            let body = &mut self.world.bodies[*other];
            if body.translation().distance_squared(p) < 3.2 {
                body.wake_up(true);
            }
        }
        Some(handle)
    }

    fn tick(&mut self, duration: u64) {
        self.time += DT_MS;
        let step = step_at(self.time, duration);
        if step > self.step {
            self.last_pulse = Some(self.time);
            self.puffs = (self.puffs + ((step - self.step).min(3) as usize * 4)).min(12);
            self.step = step;
        }
        let moving_stock = self.lower.len() < transfer_count(step);
        let radius = if moving_stock { RADIUS } else { DUST_RADIUS };
        let clear = self.outlet_body.is_none_or(|(body, previous_radius)| {
            self.world.bodies.get(body)
                .is_none_or(|b| b.translation().y > OUTLET + previous_radius + radius + 0.05)
        });
        if clear {
            if moving_stock {
                if let Some(handle) = self.remove_stock() {
                    let body = &mut self.world.bodies[handle];
                    body.set_translation(Vector::new(0.0, OUTLET), true);
                    body.set_linvel(Vector::new(0.0, 26.0), true);
                    body.enable_ccd(true);
                    self.lower.push(handle);
                    self.outlet_body = Some((handle, radius));
                }
            } else if self.puffs > 0 && step < STEPS {
                let x = ((self.time / DT_MS % 7) as f32 - 3.0) * 0.028;
                let handle = grain(&mut self.world, Vector::new(x, OUTLET), DUST_RADIUS, false);
                self.world.bodies[handle].set_linvel(Vector::new(0.0, 26.0), true);
                self.outlet_body = Some((handle, radius));
                self.dust.push((handle, self.time));
                self.puffs -= 1;
            }
        }
        self.world.step();
        self.dust.retain(|&(handle, born)| {
            if self.time - born > 1120 {
                self.world.remove_body(handle);
                false
            } else {
                true
            }
        });
    }

    fn advance(&mut self, age: u64, duration: u64) {
        if age < self.time || age - self.time > 900 {
            *self = Self::new(age, duration);
        }
        let target = age / DT_MS * DT_MS;
        if !self.is_moving() && step_at(target, duration) == self.step {
            self.time = target;
            return;
        }
        while self.time < target {
            self.tick(duration);
        }
    }

    fn is_moving(&self) -> bool {
        self.lower.len() < transfer_count(self.step)
            || self.last_pulse.is_some_and(|p| self.time - p < 1500)
    }

    fn snapshot(&self, age: u64, duration: u64) -> Frame {
        let coords = |handle: RigidBodyHandle, radius: f32| {
            let p = self.world.bodies[handle].translation();
            let (index, generation) = handle.into_raw_parts();
            let id = (u64::from(generation) << 32) | u64::from(index);
            (id, p.x, p.y, radius)
        };
        let stock = self.stock.iter().chain(&self.lower).map(|&handle| coords(handle, RADIUS));
        let dust = self.dust.iter().map(|&(handle, _)| coords(handle, DUST_RADIUS));
        Frame {
            elapsed_ms: age.min(duration),
            duration_ms: duration,
            step: step_at(age, duration),
            moving: self.is_moving(),
            particles: stock.chain(dust).collect(),
        }
    }
}

fn grain(world: &mut PhysicsWorld, position: Vector, radius: f32, sleeping: bool) -> RigidBodyHandle {
    world.insert(
        RigidBodyBuilder::dynamic()
            .translation(position)
            .lock_rotations()
            .linear_damping(0.22)
            .sleeping(sleeping)
            .ccd_enabled(!sleeping),
        ColliderBuilder::ball(radius).friction(0.81).restitution(0.035),
    ).0
}

#[derive(Default)]
pub struct Scenes(VecDeque<((i64, i64), Scene)>);

impl Scenes {
    pub fn frame(&mut self, start: i64, end: i64, age: u64, duration: u64) -> Frame {
        let key = (start, end);
        let index = self.0.iter().position(|(id, _)| *id == key);
        let entry = index.and_then(|i| self.0.remove(i))
            .unwrap_or_else(|| (key, Scene::new(age, duration)));
        self.0.push_front(entry);
        self.0.truncate(3);
        let scene = &mut self.0[0].1;
        scene.advance(age, duration);
        scene.snapshot(age, duration)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn grains_pass_the_neck_and_collide_with_the_pile() {
        let duration = 10_000_000;
        let edge = 2_987_000;
        let mut scene = Scene::new(edge - 5, duration);
        scene.advance(edge - 1, duration);
        assert!(scene.dust.is_empty());
        scene.advance(edge + 210, duration);
        assert!(!scene.dust.is_empty());
        let positions: Vec<_> = scene.dust.iter().map(|(body, _)| scene.world.bodies[*body].translation()).collect();
        assert!(positions.iter().any(|p| p.y > 0.0 && p.x.abs() < 1.4), "{positions:?}");
        scene.advance(edge + 630, duration);
        for (body, _) in &scene.dust {
            let p = scene.world.bodies[*body].translation();
            assert!(p.y < HALF_HEIGHT + 0.01 && p.x.abs() < HALF_WIDTH, "{p:?}");
        }
        assert_eq!(scene.stock.len() + scene.lower.len(), PACKING.len());
    }

    #[test]
    fn engine_reports_exact_percent_and_keeps_finite_positions_near_full() {
        let duration = 86_400_000;
        let mut scenes = Scenes::default();
        for age in [0, 25_814_400, 25_814_399 + 500, duration - 1, duration, duration + 420] {
            let frame = scenes.frame(0, duration as i64, age, duration);
            assert_eq!(frame.step, step_at(age, duration));
            assert_eq!(frame.elapsed_ms, age.min(duration));
            assert!(frame.particles.len() >= PACKING.len());
            assert!(frame.particles.iter().all(|&(_, x, y, r)| x.is_finite() && y.is_finite() && r.is_finite()));
        }
    }
}
