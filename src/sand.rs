use rapier2d::prelude::*;
use serde::Serialize;
use std::collections::VecDeque;

const HALF_WIDTH: f32 = 18.5;
const HALF_HEIGHT: f32 = 28.0;
const NECK: f32 = 1.4;
const NECK_HEIGHT: f32 = 4.0;
const SLOPE: f32 = 0.58;
const WALL_SLOPE: f32 = (HALF_WIDTH - NECK) / HALF_HEIGHT;
const CHAMBER_AREA: f32 = 2.0 * NECK * HALF_HEIGHT + WALL_SLOPE * HALF_HEIGHT * HALF_HEIGHT;
const GRAIN_RADIUS: f32 = 0.17;
const OUTLET: f32 = -NECK_HEIGHT - 0.05;
const GRAVITY: f32 = 330.0;
const OUTLET_SPEED: f32 = 42.0;
const DT_MS: u64 = 8;
const STEPS: u64 = 10_000;
const RESUME_WINDOW_MS: u64 = 900;

fn step_at(elapsed: u64, duration: u64) -> u64 {
    (u128::from(elapsed.min(duration)) * u128::from(STEPS) / u128::from(duration)) as u64
}

fn lower_area(peak: f32) -> f32 {
    let start = peak.max(0.0);
    let join = ((peak + SLOPE * NECK) / (1.0 - SLOPE * WALL_SLOPE))
        .clamp(start, HALF_HEIGHT);
    ((join - peak).powi(2) - (start - peak).powi(2)) / SLOPE
        + 2.0 * NECK * (HALF_HEIGHT - join)
        + WALL_SLOPE * (HALF_HEIGHT.powi(2) - join.powi(2))
}

fn bed_peak(settled: u64) -> f32 {
    let area = CHAMBER_AREA * settled as f32 / STEPS as f32;
    let (mut low, mut high) = (-SLOPE * NECK, HALF_HEIGHT);
    for _ in 0..22 {
        let middle = (low + high) / 2.0;
        if lower_area(middle) > area {
            low = middle;
        } else {
            high = middle;
        }
    }
    (low + high) / 2.0
}

fn segment(left: Vector, right: Vector) -> SharedShape {
    SharedShape::capsule(left, right, 0.025)
}

fn bed_segment(side: f32, peak: f32) -> SharedShape {
    // At full capacity the peak reaches the lower opening. The solid
    // surface ends at the glass floor when the bed is nearly empty.
    let rim = HALF_WIDTH.min((HALF_HEIGHT - peak) / SLOPE).max(0.01);
    let edge = Vector::new(side * rim, peak + SLOPE * rim);
    if peak < 0.0 {
        SharedShape::polyline(vec![Vector::ZERO, Vector::new(-side * peak / SLOPE, 0.0), edge], None)
    } else {
        segment(Vector::new(0.0, peak), edge)
    }
}

#[derive(Serialize)]
pub struct Frame {
    pub elapsed_ms: u64,
    pub duration_ms: u64,
    pub step: u64,
    pub settled_step: u64,
    pub bed_peak: f32,
    pub moving: bool,
    /// Rapier body snapshots: stable id, x, y, radius.
    pub particles: Vec<(u64, f32, f32, f32)>,
}

struct Grain {
    id: u64,
    body: RigidBodyHandle,
    collider: ColliderHandle,
    volume: u64,
    landed_at: Option<u64>,
}

struct Scene {
    world: PhysicsWorld,
    floor: ColliderHandle,
    bed: [ColliderHandle; 2],
    grains: Vec<Grain>,
    time: u64,
    step: u64,
    settled: u64,
    peak: f32,
    pending_volume: u64,
    remaining_grains: usize,
}

impl Scene {
    fn new(age: u64, duration: u64) -> Self {
        let time = age.saturating_sub(RESUME_WINDOW_MS) / DT_MS * DT_MS;
        let step = step_at(time, duration);
        let mut world = PhysicsWorld::new();
        world.gravity = Vector::new(0.0, GRAVITY);
        world.integration_parameters.dt = DT_MS as f32 / 1000.0;
        world.integration_parameters.max_ccd_substeps = 2;

        let mut wall = |x, y, x1, y1| {
            world.insert_collider(
                ColliderBuilder::new(segment(Vector::new(x, y), Vector::new(x1, y1)))
                    .friction(0.72),
                None,
            )
        };
        let roof = -NECK_HEIGHT - HALF_HEIGHT;
        for side in [-1.0, 1.0] {
            wall(side * HALF_WIDTH, roof, side * NECK, -NECK_HEIGHT);
            wall(side * NECK, -NECK_HEIGHT, side * NECK, 0.0);
            wall(side * NECK, 0.0, side * HALF_WIDTH, HALF_HEIGHT);
        }
        let floor = wall(-HALF_WIDTH, HALF_HEIGHT, HALF_WIDTH, HALF_HEIGHT);
        let peak = bed_peak(step);
        let bed = [-1.0, 1.0].map(|side| {
            world.insert_collider(ColliderBuilder::new(bed_segment(side, peak)).friction(0.72), None)
        });

        Self {
            world,
            floor,
            bed,
            grains: Vec::new(),
            time,
            step,
            settled: step,
            peak,
            pending_volume: 0,
            remaining_grains: 0,
        }
    }

    fn emit(&mut self) {
        let id = self.time / DT_MS;
        let offset = ((id.wrapping_mul(11) % 13) as f32 - 6.0) / 6.0;
        let (body, collider) = self.world.insert(
            RigidBodyBuilder::dynamic()
                .translation(Vector::new(offset * 0.11, OUTLET))
                .linvel(Vector::new(offset * 0.7, OUTLET_SPEED))
                .linear_damping(0.18)
                .ccd_enabled(true),
            ColliderBuilder::ball(GRAIN_RADIUS).friction(0.56).restitution(0.10),
        );
        self.grains.push(Grain {
            id,
            body,
            collider,
            volume: std::mem::take(&mut self.pending_volume),
            landed_at: None,
        });
        self.remaining_grains -= 1;
    }

    fn collect_landings(&mut self) {
        let world = &mut self.world;
        let mut collected = 0;
        self.grains.retain_mut(|grain| {
            let body = &world.bodies[grain.body];
            let position = body.translation();
            let surface_y = (self.peak + position.x.abs() * SLOPE).clamp(0.0, HALF_HEIGHT);
            let supported = position.y + 2.0 * GRAIN_RADIUS >= surface_y
                && (self.peak <= 0.0 || body.linvel().y.abs() < 3.0);
            let on_bed = [self.bed[0], self.bed[1], self.floor].into_iter().any(|surface| {
                world.contact_pair(grain.collider, surface).is_some_and(|pair| pair.has_any_active_contact())
            });
            if (on_bed || supported) && grain.landed_at.is_none() {
                grain.landed_at = Some(self.time);
                collected += std::mem::take(&mut grain.volume);
            }
            let settled = grain.landed_at.is_some_and(|time| self.time - time >= 96);
            if settled {
                world.remove_body(grain.body);
            }
            !settled
        });

        if collected > 0 {
            self.settled += collected;
            self.peak = bed_peak(self.settled);
            for (handle, side) in self.bed.into_iter().zip([-1.0, 1.0]) {
                world.colliders[handle].set_shape(bed_segment(side, self.peak));
            }
        }
    }

    fn tick(&mut self, duration: u64) {
        self.time += DT_MS;
        let step = step_at(self.time, duration);
        if step > self.step {
            self.pending_volume += step - self.step;
            let drop = self.peak - OUTLET;
            let flight = ((OUTLET_SPEED.powi(2) + 2.0 * GRAVITY * drop).sqrt() - OUTLET_SPEED) / GRAVITY;
            self.remaining_grains = (flight * 1000.0 / DT_MS as f32).ceil() as usize + 4;
            self.step = step;
        }

        let clear = self.grains.last().is_none_or(|grain| {
            self.world.bodies[grain.body].translation().y > OUTLET + 2.0 * GRAIN_RADIUS
        });
        if clear && self.remaining_grains > 0 {
            self.emit();
        }
        if self.grains.is_empty() {
            return;
        }

        self.world.step();
        self.collect_landings();
    }

    fn advance(&mut self, age: u64, duration: u64) {
        if age < self.time || age - self.time > RESUME_WINDOW_MS {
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
        self.remaining_grains > 0 || !self.grains.is_empty()
    }

    fn snapshot(&self, age: u64, duration: u64) -> Frame {
        let particles = self.grains.iter().map(|grain| {
            let p = self.world.bodies[grain.body].translation();
            (grain.id, p.x, p.y, GRAIN_RADIUS)
        }).collect();

        Frame {
            elapsed_ms: age.min(duration),
            duration_ms: duration,
            step: step_at(age, duration),
            settled_step: self.settled,
            bed_peak: self.peak,
            moving: self.is_moving(),
            particles,
        }
    }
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
    fn a_pulse_passes_through_one_neck_before_it_adds_to_the_bed() {
        let duration = 10_000_000;
        let edge = 2_987_000;
        let mut scene = Scene::new(edge - 5, duration);
        scene.advance(edge - 1, duration);
        assert!(scene.grains.is_empty());
        scene.advance(edge + 96, duration);
        assert_eq!(scene.settled, step_at(edge - 1, duration));
        let airborne: u64 = scene.grains.iter().map(|grain| grain.volume).sum();
        assert_eq!(scene.step, scene.settled + scene.pending_volume + airborne);
        let positions: Vec<_> = scene.grains.iter()
            .map(|grain| scene.world.bodies[grain.body].translation())
            .collect();
        assert!(positions.iter().any(|p| p.y > 0.0), "{positions:?}");
        assert!(positions.iter().all(|p| p.x.abs() < 0.3), "{positions:?}");
        scene.advance(edge + 940, duration);
        assert_eq!(scene.settled, step_at(edge, duration));
        assert!(scene.grains.is_empty(), "{:?}", scene.snapshot(edge + 940, duration).particles);
    }

    #[test]
    fn deposited_volume_matches_the_profile_and_empties_at_completion() {
        for step in [0, 1, 2986, 5000, 8516, 9999, STEPS] {
            let ratio = lower_area(bed_peak(step)) / CHAMBER_AREA;
            assert!((ratio - step as f32 / STEPS as f32).abs() < 0.00001);
        }

        let duration = 60_000;
        let mut scenes = Scenes::default();
        for age in 59_500..=60_600 {
            let frame = scenes.frame(0, duration as i64, age, duration);
            assert_eq!(frame.step, step_at(age, duration));
            assert_eq!(frame.elapsed_ms, age.min(duration));
            assert!(frame.settled_step <= frame.step);
            assert!(frame.particles.iter().all(|&(_, x, y, r)| {
                x.is_finite() && y.is_finite() && r.is_finite() && x.abs() < HALF_WIDTH && y < HALF_HEIGHT
            }));
        }
        let frame = scenes.frame(0, duration as i64, 60_600, duration);
        assert_eq!(frame.settled_step, STEPS);
        assert!(frame.particles.is_empty(), "{:?}", frame.particles);
    }
}
