/**
 * MindSphere AI — Interactive 3D Ambient Scene & Card Tilt Engine
 *
 * 1. Renders a calm, 60fps 3D perspective MindSphere particle orb & floating
 *    depth nodes on #bg-3d-canvas (adapts to Light/Dark theme).
 * 2. Adds subtle hardware-accelerated CSS 3D tilt (rotateX / rotateY / sheen)
 *    to cards on desktop pointer devices, respecting prefers-reduced-motion.
 */

export function init3DScene() {
  const prefersReducedMotion =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const canvas = document.getElementById("bg-3d-canvas");
  if (canvas && !prefersReducedMotion) {
    start3DCanvas(canvas);
  }

  const canHover =
    window.matchMedia &&
    window.matchMedia("(hover: hover) and (pointer: fine)").matches;

  if (canHover && !prefersReducedMotion) {
    attach3DCardTilt();
  }
}

function start3DCanvas(canvas) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  let width = 0;
  let height = 0;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  // Pointer parallax target
  let targetTiltX = 0;
  let targetTiltY = 0;
  let tiltX = 0;
  let tiltY = 0;

  // Build 3D Fibonacci sphere points + ambient floating particles
  const spherePoints = [];
  const SPHERE_COUNT = 54;
  const goldenRatio = (1 + Math.sqrt(5)) / 2;

  for (let i = 0; i < SPHERE_COUNT; i++) {
    const theta = (2 * Math.PI * i) / goldenRatio;
    const phi = Math.acos(1 - (2 * (i + 0.5)) / SPHERE_COUNT);
    spherePoints.push({
      ox: Math.cos(theta) * Math.sin(phi),
      oy: Math.sin(theta) * Math.sin(phi),
      oz: Math.cos(phi),
      size: 2.2 + (i % 3) * 0.9,
      colorIdx: i % 3,
    });
  }

  const ambientNodes = Array.from({ length: 28 }, (_, i) => ({
    x: (Math.random() - 0.5) * 2.2,
    y: (Math.random() - 0.5) * 1.8,
    z: Math.random() * 1.6 + 0.3,
    speed: 0.0004 + Math.random() * 0.0007,
    phase: Math.random() * Math.PI * 2,
    size: 2 + (i % 4),
    colorIdx: i % 3,
  }));

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  resize();
  window.addEventListener("resize", resize);

  window.addEventListener(
    "pointermove",
    (e) => {
      targetTiltY = ((e.clientX / Math.max(width, 1)) - 0.5) * 0.55;
      targetTiltX = ((e.clientY / Math.max(height, 1)) - 0.5) * 0.45;
    },
    { passive: true }
  );

  function getPalette() {
    const isDark =
      document.documentElement.getAttribute("data-theme") === "dark";
    return isDark
      ? [
          "rgba(142, 197, 238, ALPHA)",
          "rgba(185, 170, 242, ALPHA)",
          "rgba(120, 216, 188, ALPHA)",
        ]
      : [
          "rgba(91, 142, 201, ALPHA)",
          "rgba(133, 117, 199, ALPHA)",
          "rgba(66, 163, 134, ALPHA)",
        ];
  }

  let angleY = 0;
  let angleX = 0.25;

  function render(time) {
    ctx.clearRect(0, 0, width, height);

    tiltX += (targetTiltX - tiltX) * 0.04;
    tiltY += (targetTiltY - tiltY) * 0.04;

    angleY += 0.0024;
    const rotY = angleY + tiltY;
    const rotX = angleX + tiltX + Math.sin(time * 0.0003) * 0.08;

    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);
    const cosX = Math.cos(rotX);
    const sinX = Math.sin(rotX);

    const palette = getPalette();
    const sphereRadius = Math.min(width, height) * (width < 640 ? 0.34 : 0.28);
    const centerX = width < 860 ? width * 0.5 : width * 0.78;
    const centerY = width < 860 ? height * 0.26 : height * 0.44;
    const fov = 560;

    // Project 3D ambient floating particles
    ambientNodes.forEach((n) => {
      const floatY = n.y + Math.sin(time * n.speed + n.phase) * 0.09;
      const px = width * 0.5 + n.x * width * 0.48 - tiltY * 60;
      const py = height * 0.5 + floatY * height * 0.48 - tiltX * 40;
      const scale = 1 / n.z;
      const r = Math.max(1.2, n.size * scale);
      const alpha = Math.min(0.32, 0.14 * scale).toFixed(2);
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = palette[n.colorIdx].replace("ALPHA", alpha);
      ctx.fill();
    });

    // Transform & project 3D sphere points
    const projected = spherePoints.map((p) => {
      // Rotate around Y then X
      const x1 = p.ox * cosY - p.oz * sinY;
      const z1 = p.oz * cosY + p.ox * sinY;
      const y2 = p.oy * cosX - z1 * sinX;
      const z2 = z1 * cosX + p.oy * sinX;

      const worldX = x1 * sphereRadius;
      const worldY = y2 * sphereRadius;
      const worldZ = z2 * sphereRadius;

      const perspective = fov / (fov + worldZ + sphereRadius * 1.2);
      return {
        sx: centerX + worldX * perspective,
        sy: centerY + worldY * perspective,
        z: worldZ,
        scale: perspective,
        size: p.size,
        colorIdx: p.colorIdx,
      };
    });

    // Draw subtle 3D lattice edges between nearby front/mid points
    ctx.lineWidth = 0.9;
    for (let i = 0; i < projected.length; i++) {
      const a = projected[i];
      for (let j = i + 1; j < projected.length; j++) {
        const b = projected[j];
        const dx = a.sx - b.sx;
        const dy = a.sy - b.sy;
        const distSq = dx * dx + dy * dy;
        const maxDist = sphereRadius * 0.48;
        if (distSq < maxDist * maxDist) {
          const depthFactor = Math.max(0.03, (a.scale + b.scale) * 0.11);
          ctx.beginPath();
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(b.sx, b.sy);
          ctx.strokeStyle = palette[a.colorIdx].replace(
            "ALPHA",
            depthFactor.toFixed(2)
          );
          ctx.stroke();
        }
      }
    }

    // Painter's sort back-to-front and draw 3D nodes
    projected.sort((a, b) => b.z - a.z);
    for (const pt of projected) {
      const alpha = Math.max(0.12, Math.min(0.65, pt.scale * 0.48)).toFixed(2);
      const radius = Math.max(1.4, pt.size * pt.scale * 1.15);
      ctx.beginPath();
      ctx.arc(pt.sx, pt.sy, radius, 0, Math.PI * 2);
      ctx.fillStyle = palette[pt.colorIdx].replace("ALPHA", alpha);
      ctx.fill();
    }

    requestAnimationFrame(render);
  }

  requestAnimationFrame(render);
}

function attach3DCardTilt() {
  const selectors =
    ".feature-card, .login-card, .about-showcase-card, .hero-card, .mood-checkin-card, .mood-summary-card";
  const cards = document.querySelectorAll(selectors);

  cards.forEach((card) => {
    card.classList.add("tilt-3d-surface");

    card.addEventListener("pointermove", (e) => {
      const rect = card.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const x = (e.clientX - rect.left) / rect.width;
      const y = (e.clientY - rect.top) / rect.height;

      const maxTilt = card.classList.contains("feature-card") ? 6.5 : 3.2;
      const rotateY = (x - 0.5) * maxTilt * 2;
      const rotateX = (0.5 - y) * maxTilt * 2;

      card.style.setProperty("--rx", `${rotateX.toFixed(2)}deg`);
      card.style.setProperty("--ry", `${rotateY.toFixed(2)}deg`);
      card.style.setProperty("--mx", `${(x * 100).toFixed(1)}%`);
      card.style.setProperty("--my", `${(y * 100).toFixed(1)}%`);
    });

    card.addEventListener("pointerleave", () => {
      card.style.setProperty("--rx", "0deg");
      card.style.setProperty("--ry", "0deg");
    });
  });
}
