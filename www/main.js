import init, { FluidSim, AsciiRenderer } from "./pkg/wasm_fluid.js";

const asciiEl = document.getElementById("ascii");
const wallEl = document.getElementById("fluid-wall");
const measureEl = document.getElementById("measure");
const controls = {
  dt: document.getElementById("dt"),
  visc: document.getElementById("visc"),
  diff: document.getElementById("diff"),
  vort: document.getElementById("vort"),
  force: document.getElementById("force"),
  dye: document.getElementById("dye"),
  radius: document.getElementById("radius"),
  gamma: document.getElementById("gamma"),
  contrast: document.getElementById("contrast"),
  sensitivity: document.getElementById("sensitivity"),
  mode: document.getElementById("mode"),
  dt_val: document.getElementById("dt_val"),
  visc_val: document.getElementById("visc_val"),
  diff_val: document.getElementById("diff_val"),
  vort_val: document.getElementById("vort_val"),
  force_val: document.getElementById("force_val"),
  dye_val: document.getElementById("dye_val"),
  rad_val: document.getElementById("rad_val"),
  gamma_val: document.getElementById("gamma_val"),
  contrast_val: document.getElementById("contrast_val"),
  sensitivity_val: document.getElementById("sensitivity_val"),
};
const startBtn = document.querySelector('[data-action="start"], #startBtn');
const controlsBtn = document.querySelector('[data-action="controls"], #controlsBtn');
const audioToggleBtn = document.getElementById("audioToggle");
const audioStatusEl = document.getElementById("audio_status");
const renderModeSelect = document.getElementById("renderMode");
const overlayEl = document.querySelector(".overlay");

let sim, renderer;
let cols = 0,
  rows = 0;
let lastX = 0,
  lastY = 0,
  hasLast = false;
let velAvgX = 0, velAvgY = 0; // pointer velocity smoothing
let injecting = false;
let theta = 0; // unused now (no idle swirl)
let interactive = false; // landing page background until user starts
let currentMode = "color_squares"; // Track current rendering mode

// Audio reactivity
let audioContext = null;
let analyser = null;
let dataArray = null;
let audioEnabled = false;
let audioSensitivity = 1.0;
let lastBeatTime = 0;
let audioSwirls = []; // Active swirling movements
let audioPhase = 0; // For creating circular/flowing motions

// Color palette for manual mode
const PALETTE = ["#7dd3fc", "#9be7ff", "#a7f3d0", "#86efac", "#c7d2fe", "#a5b4fc"];
const PALETTE_INJECTING = ["#86efac", "#a7f3d0", "#fde047", "#fde68a", "#fca5a5", "#fb923c"];

function setAsciiGradient(activity) {
  // No gradient - removed
}

function charSize(mode = "color_squares") {
  // Use appropriate character for measurement based on mode
  const testChar = {
    "ascii": "M",
    "color_squares": "🟦",
    "emoji_full": "🌊",
    "braille": "⠿",
    "blocks": "█",
    "dots": "●"
  }[mode] || "🟦";

  measureEl.textContent = testChar;
  const rect = measureEl.getBoundingClientRect();
  return { w: rect.width, h: rect.height };
}

function fitGrid() {
  const { w, h } = charSize(currentMode);
  const rect = wallEl ? wallEl.getBoundingClientRect() : { width: window.innerWidth, height: window.innerHeight };
  // account for computed paddings of wall and ascii
  const wallStyles = wallEl ? getComputedStyle(wallEl) : null;
  const asciiStyles = getComputedStyle(asciiEl);
  const wallPadX = wallStyles ? parseFloat(wallStyles.paddingLeft) + parseFloat(wallStyles.paddingRight) : 0;
  const wallPadY = wallStyles ? parseFloat(wallStyles.paddingTop) + parseFloat(wallStyles.paddingBottom) : 0;
  const asciiPadX = parseFloat(asciiStyles.paddingLeft) + parseFloat(asciiStyles.paddingRight);
  const asciiPadY = parseFloat(asciiStyles.paddingTop) + parseFloat(asciiStyles.paddingBottom);

  // Use actual viewport for full width
  const availW = window.innerWidth;
  const availH = Math.max(rect.height, window.innerHeight * 0.7);
  const innerW = Math.max(0, availW - wallPadX - asciiPadX);
  const innerH = Math.max(0, availH - wallPadY - asciiPadY);

  // Ensure we fill the full width
  cols = Math.max(8, Math.floor(innerW / w));
  rows = Math.max(8, Math.floor(innerH / h));

  if (sim) sim.resize(cols, rows);
  console.log(`Grid resized: ${cols}x${rows} (char: ${w.toFixed(2)}x${h.toFixed(2)}px, mode: ${currentMode})`);
}

function updateParams() {
  const dt = parseFloat(controls.dt.value);
  const visc = parseFloat(controls.visc.value);
  const diff = parseFloat(controls.diff.value);
  const vort = parseFloat(controls.vort.value);
  const gamma = parseFloat(controls.gamma.value || '1.1');
  const contrast = parseFloat(controls.contrast.value || '1.2');
  audioSensitivity = parseFloat(controls.sensitivity.value);
  sim.set_params(dt, visc, diff, vort);
  controls.dt_val.textContent = dt.toFixed(3);
  controls.visc_val.textContent = visc.toFixed(4);
  controls.diff_val.textContent = diff.toFixed(4);
  controls.vort_val.textContent = vort.toFixed(0);
  controls.force_val.textContent = controls.force.value;
  controls.dye_val.textContent = parseFloat(controls.dye.value).toFixed(2);
  controls.rad_val.textContent = parseFloat(controls.radius.value).toFixed(3);
  controls.gamma_val.textContent = gamma.toFixed(2);
  controls.contrast_val.textContent = contrast.toFixed(2);
  controls.sensitivity_val.textContent = audioSensitivity.toFixed(1);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Audio reactivity functions
async function setupAudio() {
  try {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    const bufferLength = analyser.frequencyBinCount;
    dataArray = new Uint8Array(bufferLength);

    // Request microphone access (will capture system audio on some systems)
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    const source = audioContext.createMediaStreamSource(stream);
    source.connect(analyser);

    audioEnabled = true;
    console.log('Audio reactivity enabled');
    return true;
  } catch (err) {
    console.error('Failed to setup audio:', err);
    alert('Could not access audio. Please allow microphone access for audio reactivity.');
    return false;
  }
}

function getAudioData() {
  if (!audioEnabled || !analyser || !dataArray) return null;

  analyser.getByteFrequencyData(dataArray);

  // Split into frequency bands
  const bass = dataArray.slice(0, 8);
  const mid = dataArray.slice(8, 32);
  const treble = dataArray.slice(32, 64);

  // Calculate average amplitude for each band
  const bassAvg = bass.reduce((a, b) => a + b, 0) / bass.length / 255;
  const midAvg = mid.reduce((a, b) => a + b, 0) / mid.length / 255;
  const trebleAvg = treble.reduce((a, b) => a + b, 0) / treble.length / 255;
  const overall = dataArray.reduce((a, b) => a + b, 0) / dataArray.length / 255;

  return { bass: bassAvg, mid: midAvg, treble: trebleAvg, overall };
}

function applyAudioToFluid() {
  const audio = getAudioData();
  if (!audio) return;

  const now = Date.now();
  const sensitivity = audioSensitivity;
  const radius = parseFloat(controls.radius.value);
  const dye = parseFloat(controls.dye.value);
  const force = parseFloat(controls.force.value);

  audioPhase += 0.03; // Slower phase increment for smoother motions

  // Bass hits create ripples AND start swirling motions (but less frequently)
  if (audio.bass > 0.45 * sensitivity && now - lastBeatTime > 400) {
    lastBeatTime = now;

    // Create ripple (reduced dye)
    const ripplePoints = [
      { x: 0.15, y: 0.5 },
      { x: 0.85, y: 0.5 },
      { x: 0.5, y: 0.15 },
      { x: 0.5, y: 0.85 }
    ];
    const point = ripplePoints[Math.floor(Math.random() * ripplePoints.length)];
    sim.inject_ripple(point.x, point.y, 15 * audio.bass * sensitivity, radius * 2, dye * audio.bass * 0.4);

    // Start a new swirling motion only on STRONG bass (limit swirls)
    if (audio.bass > 0.65 * sensitivity && audioSwirls.length < 2) {
      audioSwirls.push({
        cx: 0.35 + Math.random() * 0.3, // center x
        cy: 0.35 + Math.random() * 0.3, // center y
        radiusSwirl: 0.12 + Math.random() * 0.1, // how big the swirl is
        phase: Math.random() * Math.PI * 2, // starting angle
        speed: 0.06 + Math.random() * 0.08, // slower rotation
        lifetime: 40 + Math.floor(Math.random() * 30), // frames to live
        age: 0,
        intensity: audio.bass * sensitivity * 0.6,
        clockwise: Math.random() > 0.5
      });
    }
  }

  // Update and apply all active swirls (reduced dye and force)
  for (let i = audioSwirls.length - 1; i >= 0; i--) {
    const swirl = audioSwirls[i];
    swirl.age++;

    if (swirl.age > swirl.lifetime) {
      audioSwirls.splice(i, 1);
      continue;
    }

    // Calculate position along circular path
    const t = swirl.age / swirl.lifetime;
    const fadeIn = Math.min(t * 4, 1); // Slower fade in
    const fadeOut = Math.max(0, 1 - Math.pow(t, 0.7)); // Faster fade out
    const fade = fadeIn * fadeOut;

    swirl.phase += swirl.speed * (swirl.clockwise ? 1 : -1);
    const x = swirl.cx + Math.cos(swirl.phase) * swirl.radiusSwirl;
    const y = swirl.cy + Math.sin(swirl.phase) * swirl.radiusSwirl;

    // Calculate tangent for drag direction (perpendicular to radius)
    const tangentAngle = swirl.phase + (swirl.clockwise ? Math.PI / 2 : -Math.PI / 2);
    const fx = Math.cos(tangentAngle) * force * swirl.intensity * fade * 0.8;
    const fy = Math.sin(tangentAngle) * force * swirl.intensity * fade * 0.8;

    sim.inject(x, y, fx, fy, dye * fade * 0.3, radius * 0.9);
  }

  // Overall music energy creates subtle flowing lines (much less aggressive)
  if (audio.overall > 0.4 * sensitivity && frameCount % 3 === 0) { // Only every 3rd frame
    const numLines = Math.floor(audio.overall * sensitivity * 1.5); // Fewer lines
    for (let i = 0; i < numLines; i++) {
      // Create drag-like strokes across the fluid
      const angle = audioPhase + (i / numLines) * Math.PI * 2;
      const startX = 0.5 + Math.cos(angle) * 0.3;
      const startY = 0.5 + Math.sin(angle) * 0.3;

      // Drag direction
      const dragAngle = angle + Math.PI / 2 + (Math.random() - 0.5) * 0.4;
      const dragForce = audio.overall * force * sensitivity * 0.4; // Much less force
      const fx = Math.cos(dragAngle) * dragForce;
      const fy = Math.sin(dragAngle) * dragForce;

      sim.inject(startX, startY, fx, fy, dye * audio.overall * 0.25, radius * 0.6); // Less dye
    }
  }

  // Mid frequencies create flowing movements (more selective)
  if (audio.mid > 0.5 * sensitivity && frameCount % 2 === 0) { // Only every other frame
    const numMidSwirls = 1 + Math.floor(audio.mid * 1.5); // Fewer swirls
    for (let i = 0; i < numMidSwirls; i++) {
      const angle = audioPhase * 1.3 + (i / numMidSwirls) * Math.PI * 2;
      const x = 0.5 + Math.cos(angle) * 0.22;
      const y = 0.5 + Math.sin(angle) * 0.22;
      const perpAngle = angle + Math.PI / 2;

      const fx = Math.cos(perpAngle) * force * audio.mid * sensitivity * 0.4;
      const fy = Math.sin(perpAngle) * force * audio.mid * sensitivity * 0.4;

      sim.inject(x, y, fx, fy, dye * audio.mid * 0.2, radius * 0.5); // Less dye
    }
  }

  // Treble creates subtle sparkles (more selective)
  if (audio.treble > 0.55 * sensitivity && Math.random() > 0.8) { // Less frequent
    const x = 0.25 + Math.random() * 0.5;
    const y = 0.25 + Math.random() * 0.5;
    const sparkleAngle = Math.random() * Math.PI * 2;
    const sparkleForce = audio.treble * force * sensitivity * 0.3;

    sim.inject(
      x, y,
      Math.cos(sparkleAngle) * sparkleForce,
      Math.sin(sparkleAngle) * sparkleForce,
      dye * audio.treble * 0.3, // Much less dye
      radius * 0.35
    );
  }
}

function onPointer(e, intensity = 1) {
  const rect = asciiEl.getBoundingClientRect();
  const x = (e.clientX - rect.left) / rect.width;
  const y = (e.clientY - rect.top) / rect.height;
  const force = parseFloat(controls.force.value);
  const dye = parseFloat(controls.dye.value);
  const radius = parseFloat(controls.radius.value);

  let fx = 0,
    fy = 0;
  if (hasLast) {
    const dx = x - lastX;
    const dy = y - lastY;
    // Direct force proportional to mouse velocity
    // Balanced to create vortexes without blasting existing dye away
    const targetFx = dx * force * intensity * 60;
    const targetFy = dy * force * intensity * 60;
    // Smooth with EMA to avoid jitter
    velAvgX = velAvgX + 0.4 * (targetFx - velAvgX);
    velAvgY = velAvgY + 0.4 * (targetFy - velAvgY);
    fx = velAvgX;
    fy = velAvgY;
  }
  hasLast = true;
  lastX = x;
  lastY = y;
  sim.inject(x, y, fx, fy, dye * (0.5 + 0.5 * intensity), radius);
}

let pointerDownTime = 0;
let pointerMoved = false;

function onDown(e) {
  interactive = true;  // Allow interaction immediately
  injecting = true;
  pointerDownTime = Date.now();
  pointerMoved = false;
  try { asciiEl.setPointerCapture(e.pointerId); } catch {}
  // Reset EMA state to prevent previous drag momentum from interfering
  velAvgX = 0;
  velAvgY = 0;
  hasLast = false;  // Force fresh start for this drag
}

function onUp(e) {
  const clickDuration = Date.now() - pointerDownTime;

  // If it was a quick tap/click (< 200ms) and no movement, create ripple
  if (clickDuration < 200 && !pointerMoved) {
    const rect = asciiEl.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    const radius = parseFloat(controls.radius.value);
    const dye = parseFloat(controls.dye.value);

    // Create ripple effect - gentle wave that blends with existing fluid
    sim.inject_ripple(x, y, 12, radius * 1.5, dye * 0.5);
  }

  injecting = false;
  hasLast = false;
  pointerMoved = false;
  try { asciiEl.releasePointerCapture(e.pointerId); } catch {}
}

function addListeners() {
  window.addEventListener("resize", () => {
    fitGrid();
    if (interactive) asciiEl.focus();
    hasLast = false;
  });
  ["dt", "visc", "diff", "vort", "force", "dye", "radius", "gamma", "contrast", "sensitivity"].forEach((id) => {
    controls[id].addEventListener("input", updateParams, { passive: true });
  });

  // Render mode selector
  if (renderModeSelect) {
    renderModeSelect.addEventListener("change", () => {
      const mode = renderModeSelect.value;
      currentMode = mode;
      renderer.set_mode(mode);

      // Re-measure and resize grid for new character size
      fitGrid();

      console.log(`Switched to ${mode} mode`);
    });
  }

  // Audio toggle button
  if (audioToggleBtn) {
    audioToggleBtn.addEventListener("click", async () => {
      if (!audioEnabled) {
        const success = await setupAudio();
        if (success) {
          audioToggleBtn.textContent = "Disable Audio";
          audioStatusEl.textContent = "ON";
          audioStatusEl.style.color = "var(--accent)";
        }
      } else {
        audioEnabled = false;
        if (audioContext) {
          audioContext.close();
          audioContext = null;
        }
        audioToggleBtn.textContent = "Enable Audio";
        audioStatusEl.textContent = "OFF";
        audioStatusEl.style.color = "";
      }
    });
  }

  asciiEl.addEventListener("pointerdown", onDown);
  window.addEventListener("pointerup", onUp, { passive: true });
  window.addEventListener("pointercancel", onUp, { passive: true });
  asciiEl.addEventListener("pointerleave", () => { injecting = false; hasLast = false; });
  asciiEl.addEventListener("pointerenter", () => {
    // don't wipe dye; only start a new stroke on next move
    hasLast = false;
  });
  asciiEl.addEventListener("pointermove", (e) => {
    // Only inject during active drag, not on hover
    if (injecting) {
      pointerMoved = true;
      onPointer(e, 1.0);
    }
  });

  if (startBtn) {
    startBtn.addEventListener("click", () => {
      interactive = true;
      if (overlayEl) overlayEl.style.display = "none";
      asciiEl.focus();
    });
  }
  if (controlsBtn) {
    controlsBtn.addEventListener("click", () => {
      const ui = document.getElementById("ui");
      if (!ui) return;
      ui.style.display = ui.style.display === "none" ? "grid" : "none";
    });
  }
}

let frameCount = 0;
function renderLoop() {
  // Apply audio reactivity if enabled
  if (audioEnabled) {
    applyAudioToFluid();
  }

  sim.step();
  const gamma = parseFloat(controls.gamma.value || '0.9');
  const contrast = parseFloat(controls.contrast.value || '1.4');

  const s = renderer.render_auto(sim.dye_ptr(), sim.width(), sim.height(), gamma, contrast);
  asciiEl.textContent = s;

  // Debug: log dye stats every 60 frames
  if (frameCount++ % 60 === 0) {
    const dyePtr = sim.dye_ptr();
    const dyeArray = new Float32Array(window.wasmMemory.buffer, dyePtr, sim.width() * sim.height());
    let max = 0, sum = 0, count = 0;
    for (let i = 0; i < dyeArray.length; i++) {
      if (dyeArray[i] > max) max = dyeArray[i];
      sum += dyeArray[i];
      if (dyeArray[i] > 0.01) count++;
    }
    console.log(`Dye - max: ${max.toFixed(3)}, avg: ${(sum/dyeArray.length).toFixed(4)}, cells>0.01: ${count}`);
  }

  requestAnimationFrame(renderLoop);
}

async function main() {
  const wasm = await init();
  window.wasmMemory = wasm.memory;
  renderer = new AsciiRenderer();
  fitGrid();
  sim = new FluidSim(cols, rows);
  const ui = document.getElementById("ui");
  if (ui) ui.style.display = "none";
  updateParams();
  addListeners();
  asciiEl.tabIndex = 0;
  console.log(`Grid: ${cols}x${rows} = ${cols*rows} cells`);
  // Start with blank slate - only show what user creates
  renderLoop();
}

main();
