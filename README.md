# Fluid ASCII

High-performance ASCII fluid dynamics simulation powered by WebAssembly and Rust.

## Features

- **Pure Navier-Stokes**: Implements Jos Stam's Stable Fluids algorithm
- **WebAssembly Performance**: Rust compiled to WASM for 60fps on large grids
- **ASCII Rendering**: Maps fluid density to ASCII characters with configurable gradients
- **Interactive**: Mouse/touch input creates realistic fluid motion and vortexes
- **Configurable**: Adjust viscosity, diffusion, timestep, and rendering parameters

## Installation

### NPM (for bundlers like Webpack, Vite, etc.)

```bash
npm install fluid-ascii
```

### Usage in Web Projects

```javascript
import init, { FluidSim, AsciiRenderer } from 'fluid-ascii';

async function main() {
  // Initialize WASM module
  await init();

  // Create simulation (240 columns x 145 rows)
  const sim = new FluidSim(240, 145);

  // Create ASCII renderer
  const renderer = new AsciiRenderer();

  // Set physics parameters
  sim.set_params(
    0.033,  // dt (timestep)
    0.01,   // viscosity
    0.0001, // diffusion
    0.0     // vorticity confinement (0 = natural vortexes only)
  );

  // Inject force and dye at position (x, y in [0,1])
  sim.inject(
    0.5,    // x position (normalized 0-1)
    0.5,    // y position (normalized 0-1)
    10.0,   // force x
    0.0,    // force y
    0.7,    // dye amount (0-1)
    0.05    // radius (normalized 0-1)
  );

  // Step simulation forward
  sim.step();

  // Render to ASCII with auto contrast adjustment
  const asciiString = renderer.render_auto(
    sim.dye_ptr(),
    sim.width(),
    sim.height(),
    0.9,    // gamma (brightness curve)
    1.4     // contrast
  );

  console.log(asciiString);
}

main();
```

### Direct HTML Usage

```html
<!DOCTYPE html>
<html>
<head>
  <style>
    #ascii {
      font-family: monospace;
      white-space: pre;
      line-height: 1.1;
    }
  </style>
</head>
<body>
  <pre id="ascii"></pre>

  <script type="module">
    import init, { FluidSim, AsciiRenderer } from './node_modules/fluid-ascii/www/pkg/wasm_fluid.js';

    const asciiEl = document.getElementById('ascii');
    let sim, renderer;

    async function setup() {
      await init();
      sim = new FluidSim(120, 60);
      renderer = new AsciiRenderer();
      sim.set_params(0.033, 0.01, 0.0001, 0);
      animate();
    }

    function animate() {
      sim.step();
      const ascii = renderer.render_auto(sim.dye_ptr(), sim.width(), sim.height(), 0.9, 1.4);
      asciiEl.textContent = ascii;
      requestAnimationFrame(animate);
    }

    // Add mouse interaction
    asciiEl.addEventListener('mousemove', (e) => {
      const rect = asciiEl.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width;
      const y = (e.clientY - rect.top) / rect.height;
      sim.inject(x, y, 5, 5, 0.5, 0.02);
    });

    setup();
  </script>
</body>
</html>
```

## API Reference

### `FluidSim`

#### Constructor
- `new FluidSim(width: number, height: number)`: Create simulation with grid size

#### Methods
- `set_params(dt: number, viscosity: number, diffusion: number, vorticity: number)`: Set physics parameters
- `inject(x: number, y: number, fx: number, fy: number, dye: number, radius: number)`: Add force and dye
- `step()`: Advance simulation by one timestep
- `resize(width: number, height: number)`: Change grid dimensions
- `width()`: Get grid width
- `height()`: Get grid height
- `dye_ptr()`: Get pointer to dye density array (for rendering)
- `activity()`: Get current activity level (0-1)

### `AsciiRenderer`

#### Constructor
- `new AsciiRenderer()`: Create renderer with default ASCII ramp

#### Methods
- `render_auto(dye_ptr: pointer, width: number, height: number, gamma: number, contrast: number)`: Render with auto contrast
- `render(dye_ptr: pointer, width: number, height: number)`: Render with fixed contrast

## Parameters Guide

### Physics
- **dt** (0.002-0.033): Timestep - higher = faster motion but less stable
- **viscosity** (0-0.01): Fluid thickness - higher = more damping, smoother flow
- **diffusion** (0-0.01): Dye spreading - higher = dye diffuses faster
- **vorticity** (0-60): Artificial swirl boost - 0 = natural physics only

### Rendering
- **gamma** (0.6-3.0): Brightness curve - lower = brighter highlights
- **contrast** (0.6-2.0): Contrast adjustment - higher = more dramatic

### Interaction
- **force** (1-30): Mouse force strength
- **dye** (0.01-1.0): Dye injection amount
- **radius** (0.001-0.05): Injection radius (normalized to screen size)

## Recommended Settings

**Default (balanced)**
```javascript
dt: 0.033, viscosity: 0.01, diffusion: 0.0001, vorticity: 0
```

**High viscosity (smooth, slow)**
```javascript
dt: 0.016, viscosity: 0.005, diffusion: 0.0002, vorticity: 0
```

**Low viscosity (chaotic, fast)**
```javascript
dt: 0.025, viscosity: 0.0001, diffusion: 0.00005, vorticity: 0
```

## Building from Source

```bash
# Install Rust and wasm-pack
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
cargo install wasm-pack

# Build for web
npm run build

# Or for bundler (Webpack, Vite, etc.)
npm run build:bundler

# Or for Node.js
npm run build:nodejs
```

## License

MIT
