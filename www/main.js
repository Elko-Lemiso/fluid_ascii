import init, { FluidSim, AsciiRenderer } from "./pkg/wasm_fluid.js";

// State
const state = {
  sim: null,
  renderer: null,
  lastPos: null,
  velocity: { x: 0, y: 0 },
  injecting: false,
  cols: 0,
  rows: 0,
  colorIndex: 0
};

// DOM
const el = {
  ascii: document.getElementById("ascii"),
  wall: document.getElementById("fluid-wall"),
  measure: document.getElementById("measure"),
  ui: document.getElementById("ui"),
  startBtn: document.querySelector('[data-action="start"]'),
  controlsBtn: document.querySelector('[data-action="controls"]')
};

// Config
const config = {
  dt: 0.033,
  viscosity: 0.015,
  diffusion: 0.0001,
  vorticity: 0,
  force: 20,
  dye: 0.7,
  radius: 0.05,
  gamma: 0.9,
  contrast: 1.4,
  forceScale: 25,
  smoothing: 0.2
};

// Color palette
const colors = [
  { name: "cyan", r: 0.5, g: 0.9, b: 1.0 },
  { name: "magenta", r: 1.0, g: 0.3, b: 0.9 },
  { name: "yellow", r: 1.0, g: 0.95, b: 0.3 },
  { name: "green", r: 0.3, g: 1.0, b: 0.5 },
  { name: "orange", r: 1.0, g: 0.6, b: 0.2 },
  { name: "purple", r: 0.7, g: 0.3, b: 1.0 }
];

// Utilities
const getCharSize = () => {
  el.measure.textContent = "M";
  const rect = el.measure.getBoundingClientRect();
  return { w: rect.width, h: rect.height };
};

const fitGrid = () => {
  const { w, h } = getCharSize();
  const rect = el.wall?.getBoundingClientRect() || {
    width: window.innerWidth,
    height: window.innerHeight
  };

  const getStyle = (elem) => elem ? getComputedStyle(elem) : null;
  const getPadding = (styles) => {
    if (!styles) return { x: 0, y: 0 };
    return {
      x: parseFloat(styles.paddingLeft) + parseFloat(styles.paddingRight),
      y: parseFloat(styles.paddingTop) + parseFloat(styles.paddingBottom)
    };
  };

  const wallPad = getPadding(getStyle(el.wall));
  const asciiPad = getPadding(getStyle(el.ascii));

  const availW = Math.max(rect.width, window.innerWidth * 0.8);
  const availH = Math.max(rect.height, window.innerHeight * 0.7);

  const innerW = Math.max(0, availW - wallPad.x - asciiPad.x);
  const innerH = Math.max(0, availH - wallPad.y - asciiPad.y);

  state.cols = Math.max(8, Math.floor(innerW / w));
  state.rows = Math.max(8, Math.floor(innerH / h));

  if (state.sim) state.sim.resize(state.cols, state.rows);
};

const updateParams = () => {
  const controls = ["dt", "visc", "diff", "vort", "force", "dye", "radius", "gamma", "contrast"]
    .reduce((acc, id) => {
      const elem = document.getElementById(id);
      if (elem) acc[id] = parseFloat(elem.value);
      return acc;
    }, {});

  if (state.sim) {
    state.sim.set_params(
      controls.dt || config.dt,
      controls.visc || config.viscosity,
      controls.diff || config.diffusion,
      controls.vort || config.vorticity
    );
  }

  // Update display values
  Object.entries(controls).forEach(([key, value]) => {
    const display = document.getElementById(`${key}_val`);
    if (display) {
      display.textContent = key === "vort"
        ? value.toFixed(0)
        : value.toFixed(key === "dt" ? 3 : key.includes("rad") ? 3 : 2);
    }
  });
};

// Mouse interaction
const inject = (e) => {
  const rect = el.ascii.getBoundingClientRect();
  const x = (e.clientX - rect.left) / rect.width;
  const y = (e.clientY - rect.top) / rect.height;

  const force = parseFloat(document.getElementById("force")?.value || config.force);
  const dye = parseFloat(document.getElementById("dye")?.value || config.dye);
  const radius = parseFloat(document.getElementById("radius")?.value || config.radius);

  let fx = 0, fy = 0;

  if (state.lastPos) {
    const dx = x - state.lastPos.x;
    const dy = y - state.lastPos.y;

    const targetFx = dx * force * config.forceScale;
    const targetFy = dy * force * config.forceScale;

    state.velocity.x += config.smoothing * (targetFx - state.velocity.x);
    state.velocity.y += config.smoothing * (targetFy - state.velocity.y);

    fx = state.velocity.x;
    fy = state.velocity.y;
  }

  state.lastPos = { x, y };

  // Inject with current color
  const color = colors[state.colorIndex];
  state.sim.inject_colored(x, y, fx, fy, dye * 0.75, radius, color.r, color.g, color.b);
};

const handlePointerDown = (e) => {
  state.injecting = true;
  state.velocity = { x: 0, y: 0 };
  state.lastPos = null;

  // Cycle to next color on each new drag
  state.colorIndex = (state.colorIndex + 1) % colors.length;

  try { el.ascii.setPointerCapture(e.pointerId); } catch {}
};

const handlePointerUp = (e) => {
  state.injecting = false;
  state.lastPos = null;
  try { el.ascii.releasePointerCapture(e.pointerId); } catch {}
};

const handlePointerMove = (e) => {
  if (state.injecting) inject(e);
};

// Event listeners
const addListeners = () => {
  window.addEventListener("resize", () => {
    fitGrid();
    state.lastPos = null;
  });

  ["dt", "visc", "diff", "vort", "force", "dye", "radius", "gamma", "contrast"]
    .forEach(id => {
      const elem = document.getElementById(id);
      if (elem) elem.addEventListener("input", updateParams, { passive: true });
    });

  el.ascii.addEventListener("pointerdown", handlePointerDown);
  window.addEventListener("pointerup", handlePointerUp, { passive: true });
  window.addEventListener("pointercancel", handlePointerUp, { passive: true });
  el.ascii.addEventListener("pointerleave", () => {
    state.injecting = false;
    state.lastPos = null;
  });
  el.ascii.addEventListener("pointerenter", () => state.lastPos = null);
  el.ascii.addEventListener("pointermove", handlePointerMove);

  el.startBtn?.addEventListener("click", () => el.ascii.focus());
  el.controlsBtn?.addEventListener("click", () => {
    if (el.ui) {
      el.ui.style.display = el.ui.style.display === "none" ? "grid" : "none";
    }
  });
};

// Animation loop
const animate = () => {
  state.sim.step();

  const gamma = parseFloat(document.getElementById("gamma")?.value || config.gamma);
  const contrast = parseFloat(document.getElementById("contrast")?.value || config.contrast);

  // Use the standard renderer for performance
  const ascii = state.renderer.render_auto(
    state.sim.dye_ptr(),
    state.sim.width(),
    state.sim.height(),
    gamma,
    contrast
  );

  // Get RGB data for coloring
  const width = state.sim.width();
  const height = state.sim.height();
  const size = width * height;

  const rArray = new Float32Array(window.wasmMemory.buffer, state.sim.dye_r_ptr(), size);
  const gArray = new Float32Array(window.wasmMemory.buffer, state.sim.dye_g_ptr(), size);
  const bArray = new Float32Array(window.wasmMemory.buffer, state.sim.dye_b_ptr(), size);

  // Build HTML with per-character colors
  const lines = ascii.split('\n');
  let html = '';

  for (let y = 0; y < lines.length; y++) {
    const line = lines[y];
    for (let x = 0; x < line.length; x++) {
      const i = y * width + x;
      const char = line[x];

      if (char !== ' ' && i < size) {
        const r = Math.floor(rArray[i] * 255);
        const g = Math.floor(gArray[i] * 255);
        const b = Math.floor(bArray[i] * 255);
        html += `<span style="color:rgb(${r},${g},${b})">${char}</span>`;
      } else {
        html += char;
      }
    }
    if (y < lines.length - 1) html += '\n';
  }

  el.ascii.innerHTML = html;

  requestAnimationFrame(animate);
};

// Initialize
const init_app = async () => {
  await init();

  state.renderer = new AsciiRenderer();
  fitGrid();
  state.sim = new FluidSim(state.cols, state.rows);

  if (el.ui) el.ui.style.display = "none";

  updateParams();
  addListeners();

  el.ascii.tabIndex = 0;
  console.log(`Grid: ${state.cols}×${state.rows} (${state.cols * state.rows} cells)`);

  animate();
};

init_app();
