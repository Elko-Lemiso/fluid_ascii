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
let audioPhase = 0; // For creating smooth organic movements
let smoothedBands = []; // Smoothed frequency bands for continuity

// Beat detection
let beatHistory = [];
let lastBeatEnergy = 0;
let estimatedBPM = 120;
let lastBeatTime = 0;
let beatPhase = 0;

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
    "dots": "●",
    "spooky": "💀"
  }[mode] || "🟦";

  measureEl.textContent = testChar;
  const rect = measureEl.getBoundingClientRect();
  return { w: rect.width, h: rect.height };
}

function fitGrid() {
  const { w, h } = charSize(currentMode);
  const rect = wallEl ? wallEl.getBoundingClientRect() : { width: window.innerWidth, height: window.innerHeight };
  const isMobile = window.innerWidth < 768;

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

  // Calculate base grid size
  let baseCols = Math.max(8, Math.floor(innerW / w));
  let baseRows = Math.max(8, Math.floor(innerH / h));

  // Reduce resolution significantly on mobile for performance
  if (isMobile) {
    baseCols = Math.floor(baseCols * 0.6); // 40% fewer columns
    baseRows = Math.floor(baseRows * 0.6); // 40% fewer rows
  }

  cols = baseCols;
  rows = baseRows;

  if (sim) sim.resize(cols, rows);
  console.log(`Grid resized: ${cols}x${rows} (mobile: ${isMobile}, char: ${w.toFixed(2)}x${h.toFixed(2)}px, mode: ${currentMode})`);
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

  // Analyze frequency spectrum
  const numBands = 12;
  const bandSize = Math.floor(dataArray.length / numBands);
  const rawBands = [];

  for (let i = 0; i < numBands; i++) {
    const start = i * bandSize;
    const end = start + bandSize;
    const bandData = dataArray.slice(start, end);
    const avg = bandData.reduce((a, b) => a + b, 0) / bandData.length / 255;
    rawBands.push(avg);
  }

  // Initialize smoothed bands if needed
  if (smoothedBands.length === 0) {
    smoothedBands = [...rawBands];
  }

  // Heavy smoothing for continuous flow
  const smoothingFactor = 0.15; // Very smooth
  const bands = rawBands.map((raw, i) => {
    smoothedBands[i] = smoothedBands[i] * (1 - smoothingFactor) + raw * smoothingFactor;
    return smoothedBands[i];
  });

  // Detect beats using bass energy (not every peak!)
  const bassEnergy = bands.slice(0, 3).reduce((a, b) => a + b, 0) / 3;
  const now = Date.now();
  let isBeat = false;

  // Beat detection: bass energy spike above threshold
  if (bassEnergy > 0.3 && bassEnergy > lastBeatEnergy * 1.3) {
    const timeSinceLastBeat = now - lastBeatTime;

    // Only count as beat if enough time passed (prevent false triggers)
    if (timeSinceLastBeat > 200) { // Min 200ms between beats
      isBeat = true;
      lastBeatTime = now;

      // Track beat intervals to estimate BPM
      if (beatHistory.length > 0 && timeSinceLastBeat < 2000) {
        beatHistory.push(timeSinceLastBeat);
        if (beatHistory.length > 8) beatHistory.shift(); // Keep last 8 beats

        // Calculate average interval to estimate BPM
        const avgInterval = beatHistory.reduce((a, b) => a + b, 0) / beatHistory.length;
        estimatedBPM = Math.round(60000 / avgInterval);
      }
    }
  }

  lastBeatEnergy = bassEnergy;

  return { bands, bassEnergy, isBeat, bpm: estimatedBPM };
}

function applyAudioToFluid() {
  const audio = getAudioData();
  if (!audio) return;

  const sensitivity = audioSensitivity;
  const radius = parseFloat(controls.radius.value);
  const dye = parseFloat(controls.dye.value);
  const force = parseFloat(controls.force.value);

  // Smooth continuous phase based on estimated BPM
  const beatInterval = 60000 / audio.bpm; // ms per beat
  const phaseDelta = (1000 / 60) / beatInterval; // Normalized to 60fps
  beatPhase = (beatPhase + phaseDelta) % 1.0; // 0 to 1 per beat

  audioPhase += 0.01; // Slow global phase

  // On beat: create sharp upward DRAG STROKES like mouse dragging
  // Reduce strokes on mobile for performance
  const isMobile = window.innerWidth < 768;

  if (audio.isBeat) {
    const numStrokes = isMobile ? 3 : (5 + Math.floor(Math.random() * 3)); // 3 on mobile, 5-8 on desktop

    for (let i = 0; i < numStrokes; i++) {
      const xBase = i / (numStrokes - 1); // Evenly across width
      const xJitter = (Math.random() - 0.5) * 0.03;

      // Create a dragging stroke by injecting along a path from bottom to top
      const strokeLength = isMobile ? 5 : 8; // Fewer points on mobile
      const strokeHeight = 0.15; // How far up the stroke goes

      for (let s = 0; s < strokeLength; s++) {
        const t = s / (strokeLength - 1); // 0 to 1 along the stroke

        // Position along the stroke
        const x = Math.max(0, Math.min(1, xBase + xJitter));
        const y = 0.96 - (t * strokeHeight); // Bottom to top

        // Calculate drag velocity (like mouse movement)
        // Strong at the start, maintains through the stroke
        const dragSpeed = audio.bassEnergy * force * sensitivity * 0.8;

        // Mostly upward force (negative Y) like dragging upward
        const fy = -dragSpeed;

        // Slight horizontal component for natural feel
        const fx = Math.sin(t * Math.PI) * force * 0.08;

        // Intensity peaks in the middle of the stroke
        const strokeIntensity = Math.sin(t * Math.PI); // 0 → 1 → 0
        const dyeAmount = dye * audio.bassEnergy * 0.2 * strokeIntensity;

        sim.inject(
          x,
          y,
          fx,
          fy,
          dyeAmount,
          radius * 0.8
        );
      }
    }
  }

  // Create flowing waves across the ENTIRE width
  // Use overall energy to drive beautiful movement patterns across the full bottom
  const overallEnergy = audio.bands.reduce((a, b) => a + b, 0) / audio.bands.length;

  if (overallEnergy > 0.08 * sensitivity) {
    const numWaves = isMobile ? 8 : 15; // Fewer waves on mobile

    for (let i = 0; i < numWaves; i++) {
      // Position across full width
      const xPos = i / (numWaves - 1); // 0.0 to 1.0

      // Create traveling wave pattern that moves across the screen
      const wavePhase = audioPhase * 3 + xPos * Math.PI * 4;
      const waveAmplitude = Math.sin(wavePhase) * 0.5 + 0.5; // 0 to 1

      // Modulate with beat for pulsing
      const beatMod = 0.6 + 0.4 * Math.sin(beatPhase * Math.PI * 2);

      // Get local frequency influence (smooth blend across spectrum)
      const bandFloat = (xPos * audio.bands.length);
      const bandIndex = Math.floor(bandFloat);
      const bandFrac = bandFloat - bandIndex;
      const amp1 = audio.bands[bandIndex] || 0;
      const amp2 = audio.bands[Math.min(bandIndex + 1, audio.bands.length - 1)] || 0;
      const localFreq = amp1 * (1 - bandFrac) + amp2 * bandFrac;

      // Combine overall energy with local frequency and wave pattern
      const combinedIntensity = (overallEnergy * 0.6 + localFreq * 0.4) * waveAmplitude;

      // Create interesting horizontal offset pattern
      const xOffset = Math.sin(beatPhase * Math.PI * 4 + i * 0.8) * 0.03;
      const x = Math.max(0, Math.min(1, xPos + xOffset));

      const y = 0.95;

      // Upward force modulated by everything
      const upwardForce = combinedIntensity * force * sensitivity * 0.25 * beatMod;

      // Flowing horizontal motion
      const flowDirection = Math.sin(audioPhase * 2 + i * 0.5) * force * 0.05;

      sim.inject(
        x,
        y,
        flowDirection,
        -upwardForce,
        dye * combinedIntensity * 0.08,
        radius * 0.7
      );
    }
  }

  // Ambient gentle upward flow based on overall energy across FULL WIDTH
  // Skip more frames on mobile
  const ambientFrameSkip = isMobile ? 8 : 5;

  if (frameCount % ambientFrameSkip === 0) {
    const overallEnergy = audio.bands.reduce((a, b) => a + b, 0) / audio.bands.length;

    if (overallEnergy > 0.12 * sensitivity) {
      // Create smooth background flow across entire width
      const numFlows = isMobile ? 2 : 3; // Fewer on mobile

      for (let i = 0; i < numFlows; i++) {
        const x = (i / numFlows) + Math.random() * (1 / numFlows);
        const y = 0.92 + Math.random() * 0.06;

        // Modulate with beat phase
        const flowModulation = 0.8 + 0.2 * Math.sin(beatPhase * Math.PI * 2);

        sim.inject(
          x,
          y,
          (Math.random() - 0.5) * force * 0.03,
          -overallEnergy * force * sensitivity * 0.15 * flowModulation,
          dye * overallEnergy * 0.04,
          radius * 0.7
        );
      }
    }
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
