# Using Fluid ASCII in Your Project

## Option 1: Local Installation (for development)

From your project directory:

```bash
npm install /path/to/fluid_ascii
```

Or use `npm link`:

```bash
# In the fluid_ascii directory
cd /Users/elkolemiso/private/fluid_ascii
npm link

# In your project directory
npm link fluid-ascii
```

## Option 2: Publish to npm

```bash
cd /Users/elkolemiso/private/fluid_ascii
npm publish
```

Then in any project:
```bash
npm install fluid-ascii
```

## Example: React Component

```jsx
import { useEffect, useRef } from 'react';
import init, { FluidSim, AsciiRenderer } from 'fluid-ascii';

export default function FluidBackground() {
  const asciiRef = useRef(null);
  const simRef = useRef(null);
  const rendererRef = useRef(null);

  useEffect(() => {
    let animationId;

    async function setup() {
      await init();

      const cols = 200;
      const rows = 100;

      simRef.current = new FluidSim(cols, rows);
      rendererRef.current = new AsciiRenderer();

      // Set your saved parameters
      simRef.current.set_params(0.033, 0.01, 0.0001, 0);

      function animate() {
        simRef.current.step();
        const ascii = rendererRef.current.render_auto(
          simRef.current.dye_ptr(),
          simRef.current.width(),
          simRef.current.height(),
          0.9,
          1.4
        );
        if (asciiRef.current) {
          asciiRef.current.textContent = ascii;
        }
        animationId = requestAnimationFrame(animate);
      }

      animate();
    }

    setup();

    return () => {
      if (animationId) cancelAnimationFrame(animationId);
    };
  }, []);

  const handleMouseMove = (e) => {
    if (!simRef.current) return;

    const rect = asciiRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;

    // Inject with saved force/radius settings
    simRef.current.inject(x, y, 10, 10, 0.7, 0.05);
  };

  return (
    <pre
      ref={asciiRef}
      onMouseMove={handleMouseMove}
      style={{
        fontSize: '9px',
        lineHeight: 1.1,
        fontFamily: 'monospace',
        userSelect: 'none',
        cursor: 'crosshair',
        color: 'transparent',
        background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
        WebkitBackgroundClip: 'text',
        backgroundClip: 'text'
      }}
    />
  );
}
```

## Example: Vanilla JS

```javascript
import init, { FluidSim, AsciiRenderer } from 'fluid-ascii';

let sim, renderer;

async function setup() {
  await init();

  sim = new FluidSim(240, 145);
  renderer = new AsciiRenderer();

  // Your saved settings
  sim.set_params(
    0.033,  // dt
    0.01,   // viscosity
    0.0001, // diffusion
    0       // vorticity
  );

  animate();
}

function animate() {
  sim.step();
  const ascii = renderer.render_auto(
    sim.dye_ptr(),
    sim.width(),
    sim.height(),
    0.9,   // gamma
    1.4    // contrast
  );
  document.getElementById('ascii').textContent = ascii;
  requestAnimationFrame(animate);
}

setup();
```

## Example: Next.js

```jsx
'use client';

import { useEffect, useRef } from 'react';

export default function FluidAscii() {
  const asciiRef = useRef(null);

  useEffect(() => {
    let animationId;

    async function setup() {
      // Dynamic import to avoid SSR issues
      const { default: init, FluidSim, AsciiRenderer } = await import('fluid-ascii');

      await init();
      const sim = new FluidSim(200, 100);
      const renderer = new AsciiRenderer();
      sim.set_params(0.033, 0.01, 0.0001, 0);

      function animate() {
        sim.step();
        const ascii = renderer.render_auto(sim.dye_ptr(), sim.width(), sim.height(), 0.9, 1.4);
        if (asciiRef.current) asciiRef.current.textContent = ascii;
        animationId = requestAnimationFrame(animate);
      }

      animate();
    }

    setup();

    return () => {
      if (animationId) cancelAnimationFrame(animationId);
    };
  }, []);

  return <pre ref={asciiRef} style={{ fontSize: '9px', lineHeight: 1.1 }} />;
}
```

## Current Build Outputs

- `pkg/` - Bundler target (for Webpack, Vite, Rollup)
- `www/pkg/` - Web target (for direct <script type="module"> import)
- `pkg-node/` - Node.js target (can be built with `npm run build:nodejs`)

## Saved Settings

Your current optimal parameters are:

```javascript
{
  dt: 0.033,
  viscosity: 0.01,
  diffusion: 0.0001,
  vorticity: 0,
  force: 30,
  dye: 0.7,
  radius: 0.05,
  gamma: 0.9,
  contrast: 1.4
}
```

These provide smooth, realistic fluid motion with natural vortex formation.
