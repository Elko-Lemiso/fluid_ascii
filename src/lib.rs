use wasm_bindgen::prelude::*;

#[wasm_bindgen(start)]
pub fn wasm_start() {
    #[cfg(feature = "console_error_panic_hook")]
    {
        console_error_panic_hook::set_once();
    }
}

#[cfg(feature = "wee_alloc")]
#[global_allocator]
static ALLOC: wee_alloc::WeeAlloc = wee_alloc::WeeAlloc::INIT;

#[inline]
fn clamp(value: f32, min: f32, max: f32) -> f32 {
    if value < min { min } else if value > max { max } else { value }
}

struct Ripple {
    x: f32,
    y: f32,
    radius: f32,
    strength: f32,
    dye: f32,
    age: f32,
    max_age: f32,
}

#[wasm_bindgen]
pub struct FluidSim {
    nx: usize,
    ny: usize,
    dt: f32,
    viscosity: f32,
    diffusion: f32,
    vorticity: f32,

    u: Vec<f32>,
    v: Vec<f32>,
    u0: Vec<f32>,
    v0: Vec<f32>,

    p: Vec<f32>,
    div: Vec<f32>,

    dye: Vec<f32>,
    dye0: Vec<f32>,

    activity: f32,

    obstacle: Vec<u8>,

    ripples: Vec<Ripple>,
}

#[wasm_bindgen]
impl FluidSim {
    #[wasm_bindgen(constructor)]
    pub fn new(nx: usize, ny: usize) -> FluidSim {
        let n = nx * ny;
        FluidSim {
            nx,
            ny,
            dt: 0.033,
            viscosity: 0.01,
            diffusion: 0.0001,
            vorticity: 0.0,
            u: vec![0.0; n],
            v: vec![0.0; n],
            u0: vec![0.0; n],
            v0: vec![0.0; n],
            p: vec![0.0; n],
            div: vec![0.0; n],
            dye: vec![0.0; n],
            dye0: vec![0.0; n],
            activity: 0.0,
            obstacle: vec![0; n],
            ripples: Vec::new(),
        }
    }

    pub fn resize(&mut self, nx: usize, ny: usize) {
        self.nx = nx;
        self.ny = ny;
        let n = nx * ny;
        self.u.resize(n, 0.0);
        self.v.resize(n, 0.0);
        self.u0.resize(n, 0.0);
        self.v0.resize(n, 0.0);
        self.p.resize(n, 0.0);
        self.div.resize(n, 0.0);
        self.dye.resize(n, 0.0);
        self.dye0.resize(n, 0.0);
        self.obstacle.resize(n, 0);
    }

    #[inline]
    fn idx(&self, x: isize, y: isize) -> usize {
        let xi = clamp(x as f32, 0.0, self.nx as f32 - 1.0) as usize;
        let yi = clamp(y as f32, 0.0, self.ny as f32 - 1.0) as usize;
        yi * self.nx + xi
    }

    pub fn set_params(&mut self, dt: f32, viscosity: f32, diffusion: f32, vorticity: f32) {
        self.dt = dt.max(1e-4);
        self.viscosity = viscosity.max(0.0);
        self.diffusion = diffusion.max(0.0);
        self.vorticity = vorticity.max(0.0);
    }

    pub fn inject(&mut self, x: f32, y: f32, fx: f32, fy: f32, dye: f32, radius: f32) {
        let cx = (x * self.nx as f32) as isize;
        let cy = (y * self.ny as f32) as isize;
        let r = (radius * (self.nx.min(self.ny) as f32)).max(1.0) as isize;
        let sigma = (r as f32).max(1.0) * 0.5;
        let inv_two_sigma2 = 1.0 / (2.0 * sigma * sigma);
        for j in -r..=r {
            for i in -r..=r {
                let dx = i as f32;
                let dy_ = j as f32;
                if dx * dx + dy_ * dy_ <= (r as f32) * (r as f32) {
                    let id = self.idx(cx + i, cy + j);
                    let w = (- (dx*dx + dy_*dy_) * inv_two_sigma2).exp();
                    self.u[id] += fx * w;
                    self.v[id] += fy * w;
                    self.dye[id] = (self.dye[id] + dye * w).min(1.0);
                }
            }
        }
    }

    pub fn inject_swirl(&mut self, x: f32, y: f32, strength: f32, radius: f32, dye: f32) {
        let cx = (x * self.nx as f32) as isize;
        let cy = (y * self.ny as f32) as isize;
        let r = (radius * (self.nx.min(self.ny) as f32)).max(1.0) as isize;
        let sigma = (r as f32).max(1.0) * 0.6;
        let inv_two_sigma2 = 1.0 / (2.0 * sigma * sigma);
        for j in -r..=r {
            for i in -r..=r {
                let dx = i as f32;
                let dy_ = j as f32;
                if dx * dx + dy_ * dy_ <= (r as f32) * (r as f32) {
                    let id = self.idx(cx + i, cy + j);
                    let w = (- (dx*dx + dy_*dy_) * inv_two_sigma2).exp();
                    // tangential (perpendicular) velocities to create a vortex
                    self.u[id] += -dy_ * strength * w;
                    self.v[id] +=  dx * strength * w;
                    self.dye[id] = (self.dye[id] + dye * w).min(1.0);
                }
            }
        }
    }

    // Start an animated ripple that will expand over time
    pub fn inject_ripple(&mut self, x: f32, y: f32, strength: f32, radius: f32, dye: f32) {
        self.ripples.push(Ripple {
            x,
            y,
            radius,
            strength,
            dye,
            age: 0.0,
            max_age: 1.5, // 1.5 seconds - slow, gentle expansion
        });
    }

    // Update ripples each frame
    fn update_ripples(&mut self) {
        // Update existing ripples
        for ripple in &mut self.ripples {
            ripple.age += self.dt;
        }

        // Clone ripple data to avoid borrow issues
        let active_ripples: Vec<_> = self.ripples.iter()
            .filter(|r| r.age < r.max_age)
            .map(|r| (r.x, r.y, r.radius, r.strength, r.dye, r.age, r.max_age))
            .collect();

        // Apply forces from active ripples
        for (x, y, radius, strength, dye, age, max_age) in active_ripples {
            let ripple = Ripple { x, y, radius, strength, dye, age, max_age };
            self.apply_ripple_forces(&ripple);
        }

        // Remove dead ripples
        self.ripples.retain(|r| r.age < r.max_age);
    }

    fn apply_ripple_forces(&mut self, ripple: &Ripple) {
        let cx = (ripple.x * self.nx as f32) as isize;
        let cy = (ripple.y * self.ny as f32) as isize;

        // Ripple expands outward smoothly
        let progress = ripple.age / ripple.max_age; // 0 to 1

        // Smooth ease-out for natural expansion
        let eased_progress = 1.0 - (1.0 - progress).powf(2.0);
        let current_radius = ripple.radius * eased_progress * 4.0; // Expand to 4x

        let r_cells = (current_radius * (self.nx.min(self.ny) as f32)).max(1.0) as isize;
        let max_r = (ripple.radius * 4.0 * (self.nx.min(self.ny) as f32)) as isize;

        for j in -max_r..=max_r {
            for i in -max_r..=max_r {
                let dx = i as f32;
                let dy_ = j as f32;
                let dist = (dx * dx + dy_ * dy_).sqrt();

                if dist < 0.1 { continue; }

                let normalized_dist = dist / r_cells as f32;

                // Create gentle wave with single peak at the expanding front
                let wave_width = 0.3; // Width of the wave front
                let dist_from_front = (normalized_dist - 1.0).abs();

                // Gaussian-like wave shape for smooth, natural ripple
                let wave_shape = (-dist_from_front * dist_from_front / (wave_width * wave_width)).exp();

                if wave_shape > 0.01 && normalized_dist > 0.3 {
                    let id = self.idx(cx + i, cy + j);

                    // Very gentle fade over lifetime
                    let lifetime_fade = (1.0 - progress).powf(1.2);

                    // Overall wave strength
                    let wave_strength = wave_shape * lifetime_fade;

                    // Get existing velocity at this point
                    let existing_vel_x = self.u[id];
                    let existing_vel_y = self.v[id];
                    let existing_speed = (existing_vel_x * existing_vel_x + existing_vel_y * existing_vel_y).sqrt();

                    // Radial outward direction
                    let dir_x = dx / dist;
                    let dir_y = dy_ / dist;

                    // Adaptive force: weaker where fluid is already moving
                    let adaptive_strength = (1.0 - (existing_speed / 10.0).min(0.8));
                    let force = ripple.strength * wave_strength * 0.25 * adaptive_strength;

                    // Add to existing velocity instead of replacing
                    self.u[id] += dir_x * force;
                    self.v[id] += dir_y * force;

                    // Gentle dye addition that blends with existing
                    let dye_amount = ripple.dye * wave_strength * 0.2;
                    self.dye[id] = (self.dye[id] + dye_amount).min(1.0);
                }
            }
        }
    }

    // Pull velocities radially toward (x,y) with Gaussian falloff
    pub fn attract(&mut self, x: f32, y: f32, strength: f32, radius: f32, dye: f32) {
        let cx = (x * self.nx as f32) as isize;
        let cy = (y * self.ny as f32) as isize;
        let r = (radius * (self.nx.min(self.ny) as f32)).max(1.0) as isize;
        let sigma = (r as f32).max(1.0) * 0.6;
        let inv_two_sigma2 = 1.0 / (2.0 * sigma * sigma);
        for j in -r..=r {
            for i in -r..=r {
                let dx = i as f32;
                let dy_ = j as f32;
                if dx * dx + dy_ * dy_ <= (r as f32) * (r as f32) {
                    let id = self.idx(cx + i, cy + j);
                    let w = (- (dx*dx + dy_*dy_) * inv_two_sigma2).exp();
                    // toward center
                    self.u[id] += -dx * strength * w;
                    self.v[id] += -dy_ * strength * w;
                    self.dye[id] = (self.dye[id] + dye * w).min(1.0);
                }
            }
        }
    }

    // Define an axis-aligned obstacle rectangle in normalized coordinates [0,1]
    pub fn set_obstacle_norm(&mut self, x0: f32, y0: f32, x1: f32, y1: f32) {
        let (mut xa, mut xb) = (x0.min(x1), x0.max(x1));
        let (mut ya, mut yb) = (y0.min(y1), y0.max(y1));
        xa = clamp(xa, 0.0, 1.0); xb = clamp(xb, 0.0, 1.0);
        ya = clamp(ya, 0.0, 1.0); yb = clamp(yb, 0.0, 1.0);
        let ix0 = (xa * self.nx as f32) as usize;
        let ix1 = ((xb * self.nx as f32) as usize).min(self.nx-1);
        let iy0 = (ya * self.ny as f32) as usize;
        let iy1 = ((yb * self.ny as f32) as usize).min(self.ny-1);
        for y in iy0..=iy1 {
            for x in ix0..=ix1 {
                self.obstacle[y * self.nx + x] = 1;
            }
        }
    }

    pub fn clear_obstacle(&mut self) {
        for m in &mut self.obstacle { *m = 0; }
    }

    pub fn step(&mut self) {
        let dt = self.dt;
        let nx = self.nx;
        let ny = self.ny;

        // Update animated ripples before physics step
        self.update_ripples();

        // Single step - sub-stepping was causing over-smoothing
        let sub_steps = 1usize;
        let sub_dt = dt / sub_steps as f32;
        for _s in 0..sub_steps {
            // --- Velocity: diffuse -> project -> advect -> project ---
            self.u0.copy_from_slice(&self.u);
            self.v0.copy_from_slice(&self.v);
            linear_solve_grid(nx, ny, &mut self.u, &self.u0, self.viscosity, sub_dt);
            linear_solve_grid(nx, ny, &mut self.v, &self.v0, self.viscosity, sub_dt);
            self.apply_boundaries();
            self.project();

            self.u0.copy_from_slice(&self.u);
            self.v0.copy_from_slice(&self.v);
            advect_grid(nx, ny, &mut self.u, &self.u0, &self.u0, &self.v0, sub_dt);
            advect_grid(nx, ny, &mut self.v, &self.v0, &self.u0, &self.v0, sub_dt);
            self.apply_boundaries();
            self.project();

            self.add_vorticity_confinement(self.vorticity, sub_dt);
            self.apply_boundaries();

            // --- Dye: diffuse -> advect ---
            self.dye0.copy_from_slice(&self.dye);
            linear_solve_grid(nx, ny, &mut self.dye, &self.dye0, self.diffusion, sub_dt);
            self.dye0.copy_from_slice(&self.dye);
            advect_grid(nx, ny, &mut self.dye, &self.dye0, &self.u, &self.v, sub_dt);
        }

        // Clamp dye to [0,1] and enforce boundaries
        for d in &mut self.dye { *d = clamp(*d, 0.0, 1.0); }
        self.apply_boundaries();

        // Update global activity as EMA of mean speed to reflect interaction energy
        let mut acc = 0.0f32;
        let len = self.u.len();
        for i in 0..len { acc += self.u[i].abs() + self.v[i].abs(); }
        let mean = acc / (len as f32 + 1e-6);
        self.activity = self.activity + 0.1 * (mean - self.activity);
    }

    // project, add_vorticity_confinement remain as methods using self

    fn project(&mut self) {
        // Correct pressure projection following Jos Stam's Stable Fluids
        // 1) Compute divergence: div = ∂u/∂x + ∂v/∂y
        // 2) Solve Poisson: ∇²p = div/dt (with h^2 scaling for discrete Laplacian)
        // 3) Subtract pressure gradient: u -= dt*∂p/∂x, v -= dt*∂p/∂y
        let nx_i = self.nx as isize;
        let ny_i = self.ny as isize;
        let h = 1.0; // grid spacing in cell units (dx = dy = 1)
        let h2 = h * h;

        // Compute divergence: ∇·v = ∂u/∂x + ∂v/∂y using centered differences
        for y in 1..ny_i-1 {
            for x in 1..nx_i-1 {
                let c = self.idx(x, y);
                let div = 0.5 * (
                    self.u[self.idx(x+1, y)] - self.u[self.idx(x-1, y)] +
                    self.v[self.idx(x, y+1)] - self.v[self.idx(x, y-1)]
                );
                // RHS of Poisson equation is div/dt
                self.div[c] = div / self.dt;
                self.p[c] = 0.0;
            }
        }

        // Solve ∇²p = rhs using Jacobi iteration
        // Discrete: (p[i-1] + p[i+1] + p[j-1] + p[j+1] - 4*p[i,j])/h² = rhs
        // Rearranged: p[i,j] = (p[i-1] + p[i+1] + p[j-1] + p[j+1] - h²*rhs) / 4
        for _ in 0..30 {
            for y in 1..ny_i-1 {
                for x in 1..nx_i-1 {
                    let c = self.idx(x, y);
                    self.p[c] = (
                        self.p[self.idx(x-1, y)] +
                        self.p[self.idx(x+1, y)] +
                        self.p[self.idx(x, y-1)] +
                        self.p[self.idx(x, y+1)] -
                        h2 * self.div[c]
                    ) / 4.0;
                }
            }
        }

        // Subtract pressure gradient from velocity: v -= dt*∇p
        for y in 1..ny_i-1 {
            for x in 1..nx_i-1 {
                let c = self.idx(x, y);
                self.u[c] -= self.dt * 0.5 * (self.p[self.idx(x+1, y)] - self.p[self.idx(x-1, y)]);
                self.v[c] -= self.dt * 0.5 * (self.p[self.idx(x, y+1)] - self.p[self.idx(x, y-1)]);
            }
        }
    }

    fn add_vorticity_confinement(&mut self, scale: f32, dt: f32) {
        if scale <= 0.0 { return; }
        let nx = self.nx as isize;
        let ny = self.ny as isize;
        // Compute curl
        let mut curl = vec![0.0f32; self.nx * self.ny];
        for y in 1..ny-1 {
            for x in 1..nx-1 {
                let c = self.idx(x, y);
                let du_dy = (self.u[self.idx(x, y+1)] - self.u[self.idx(x, y-1)]) * 0.5;
                let dv_dx = (self.v[self.idx(x+1, y)] - self.v[self.idx(x-1, y)]) * 0.5;
                curl[c] = dv_dx - du_dy;
            }
        }
        for y in 1..ny-1 {
            for x in 1..nx-1 {
                let c = self.idx(x, y);
                let n_x = (curl[self.idx(x+1, y)].abs() - curl[self.idx(x-1, y)].abs()) * 0.5;
                let n_y = (curl[self.idx(x, y+1)].abs() - curl[self.idx(x, y-1)].abs()) * 0.5;
                let mag = (n_x * n_x + n_y * n_y).sqrt() + 1e-5;
                let n_x = n_x / mag;
                let n_y = n_y / mag;
                let f_x = n_y * curl[c] * scale;
                let f_y = -n_x * curl[c] * scale;
                self.u[c] += f_x * dt;
                self.v[c] += f_y * dt;
            }
        }
    }

    fn apply_boundaries(&mut self) {
        let nx_i = self.nx as isize;
        let ny_i = self.ny as isize;
        // Free-slip walls: zero normal, copy tangential; copy dye from interior
        // Top and bottom
        for x in 0..nx_i {
            let top = self.idx(x, 0);
            let bot = self.idx(x, ny_i - 1);
            self.v[top] = 0.0; // normal zero
            self.v[bot] = 0.0;
            // tangential u copied from interior
            self.u[top] = self.u[self.idx(x, 1)];
            self.u[bot] = self.u[self.idx(x, ny_i - 2)];
            // dye copy
            self.dye[top] = self.dye[self.idx(x, 1)];
            self.dye[bot] = self.dye[self.idx(x, ny_i - 2)];
        }
        // Left and right
        for y in 0..ny_i {
            let lef = self.idx(0, y);
            let rig = self.idx(nx_i - 1, y);
            self.u[lef] = 0.0; // normal zero
            self.u[rig] = 0.0;
            // tangential v copied from interior
            self.v[lef] = self.v[self.idx(1, y)];
            self.v[rig] = self.v[self.idx(nx_i - 2, y)];
            // dye copy
            self.dye[lef] = self.dye[self.idx(1, y)];
            self.dye[rig] = self.dye[self.idx(nx_i - 2, y)];
        }

        // Apply obstacles: zero velocities inside, clamp dye to nearby interior
        if !self.obstacle.is_empty() {
            for y in 1..ny_i-1 {
                for x in 1..nx_i-1 {
                    let c = self.idx(x, y);
                    if self.obstacle[c] != 0 {
                        self.u[c] = 0.0; self.v[c] = 0.0;
                        // set dye to average of neighbors outside obstacle to create a crisp block
                        let mut acc = 0.0f32; let mut cnt = 0.0f32;
                        let nbrs = [self.idx(x-1,y), self.idx(x+1,y), self.idx(x,y-1), self.idx(x,y+1)];
                        for &n in &nbrs { if self.obstacle[n] == 0 { acc += self.dye[n]; cnt += 1.0; } }
                        if cnt > 0.0 { self.dye[c] = acc / cnt; } else { self.dye[c] = 0.0; }
                    }
                }
            }
        }
    }

    pub fn dye_ptr(&self) -> *const f32 { self.dye.as_ptr() }
    pub fn velocity_ptr(&self) -> *const f32 { self.u.as_ptr() }
    pub fn width(&self) -> usize { self.nx }
    pub fn height(&self) -> usize { self.ny }

    pub fn activity(&self) -> f32 { self.activity }
}

fn linear_solve_grid(nx: usize, ny: usize, x: &mut [f32], x0: &[f32], a: f32, dt: f32) {
    // Implicit solve for (I - a*dt*∇^2) x = x0 with dx = dy = 1 (cell units)
    if a <= 0.0 { x.copy_from_slice(x0); return; }
    let nx_i = nx as isize;
    let ny_i = ny as isize;
    let alpha = a * dt;
    let beta = 1.0 + 4.0 * alpha;
    for _ in 0..15 {
        for y in 1..ny_i-1 {
            for x_ in 1..nx_i-1 {
                let c = (y as usize) * nx + x_ as usize;
                let l = (y as usize) * nx + (x_-1) as usize;
                let r = (y as usize) * nx + (x_+1) as usize;
                let b = (y-1) as usize * nx + x_ as usize;
                let t = (y+1) as usize * nx + x_ as usize;
                x[c] = (x0[c] + alpha * (x[l] + x[r] + x[b] + x[t])) / beta;
            }
        }
    }
}

fn advect_grid(nx: usize, ny: usize, d: &mut [f32], d0: &[f32], u: &[f32], v: &[f32], dt: f32) {
    let nx_i = nx as isize;
    let ny_i = ny as isize;
    for y in 0..ny_i {
        for x in 0..nx_i {
            let c = (y as usize) * nx + x as usize;
            // Backtrace in cell units (dx = dy = 1), so velocities are in cells/sec
            let mut x_back = x as f32 - dt * u[c];
            let mut y_back = y as f32 - dt * v[c];
            x_back = clamp(x_back, 0.5, nx as f32 - 1.5);
            y_back = clamp(y_back, 0.5, ny as f32 - 1.5);

            let x0 = x_back.floor() as isize;
            let y0 = y_back.floor() as isize;
            let tx = x_back - x0 as f32;
            let ty = y_back - y0 as f32;

            let i00 = (y0 as usize) * nx + x0 as usize;
            let i10 = (y0 as usize) * nx + (x0+1) as usize;
            let i01 = ((y0+1) as usize) * nx + x0 as usize;
            let i11 = ((y0+1) as usize) * nx + (x0+1) as usize;

            let v00 = d0[i00];
            let v10 = d0[i10];
            let v01 = d0[i01];
            let v11 = d0[i11];

            let v0 = v00 * (1.0 - tx) + v10 * tx;
            let v1 = v01 * (1.0 - tx) + v11 * tx;
            d[c] = v0 * (1.0 - ty) + v1 * ty;
        }
    }
}

#[wasm_bindgen]
pub struct AsciiRenderer {
    ramp: Vec<char>,
    ema_min: f32,
    ema_max: f32,
    ema_alpha: f32,
}

#[wasm_bindgen]
impl AsciiRenderer {
    #[wasm_bindgen(constructor)]
    pub fn new() -> AsciiRenderer {
        // Extended ramp with more characters for smoother gradations (darkest→brightest)
        let ramp: Vec<char> = " .'`^\",:;Il!i><~+_-?][}{1)(|/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$".chars().collect();
        AsciiRenderer { ramp, ema_min: 0.0, ema_max: 1.0, ema_alpha: 0.08 }
    }

    pub fn render(&self, dye: *const f32, width: usize, height: usize) -> String {
        let len = width * height;
        let slice = unsafe { std::slice::from_raw_parts(dye, len) };
        let mut out = String::with_capacity(len + height);
        let n = self.ramp.len() as f32 - 1.0;
        for y in 0..height {
            let row_off = y * width;
            for x in 0..width {
                let v = slice[row_off + x];
                let idx = (clamp(v, 0.0, 1.0) * n + 0.5) as usize;
                out.push(self.ramp[idx.min(self.ramp.len()-1)]);
            }
            if y + 1 < height { out.push('\n'); }
        }
        out
    }

    // Auto-exposure + gamma + contrast mapped rendering to utilize full ramp each frame
    // Colors are not encoded here (string is monochrome). For color, modulate in CSS using background clip
    pub fn render_auto(&mut self, dye: *const f32, width: usize, height: usize, gamma: f32, contrast: f32) -> String {
        let len = width * height;
        let slice = unsafe { std::slice::from_raw_parts(dye, len) };
        let mut out = String::with_capacity(len + height);
        let mut min_v = f32::INFINITY;
        let mut max_v = f32::NEG_INFINITY;
        for v in slice.iter() { if *v < min_v { min_v = *v; } if *v > max_v { max_v = *v; } }
        // Smooth exposure to avoid flicker/pumping
        let a = self.ema_alpha;
        self.ema_min = self.ema_min + a * (min_v - self.ema_min);
        self.ema_max = self.ema_max + a * (max_v - self.ema_max);
        let mn = self.ema_min.min(self.ema_max - 1e-6);
        let mx = self.ema_max.max(self.ema_min + 1e-6);
        let range = (mx - mn).max(1e-6);
        let inv_gamma = (if gamma <= 0.0 { 1.0 } else { gamma }).recip();
        let contrast = if contrast <= 0.0 { 1.0 } else { contrast };
        let n = self.ramp.len() as f32 - 1.0;
        for y in 0..height {
            let row_off = y * width;
            for x in 0..width {
                let mut v = slice[row_off + x];
                v = (v - mn) / range;
                // centered contrast
                v = 0.5 + (v - 0.5) * contrast;
                v = clamp(v, 0.0, 1.0).powf(inv_gamma);
                let idx = (v * n + 0.5) as usize;
                out.push(self.ramp[idx.min(self.ramp.len()-1)]);
            }
            if y + 1 < height { out.push('\n'); }
        }
        out
    }
}
