'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createCircleGlowTexture(inner: string, mid: string): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / 2
  );
  grad.addColorStop(0, inner);
  grad.addColorStop(0.4, mid);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Deterministic pseudo-continent land mask using spherical harmonics / trig clusters
function isLandCoordinate(lat: number, lon: number): boolean {
  const a =
    Math.sin(lon * 2.1 + 0.4) * Math.cos(lat * 1.9 - 0.2) +
    0.55 * Math.cos(lon * 3.7 - 1.1) * Math.sin(lat * 2.8 + 0.6) +
    0.35 * Math.sin(lon * 6.2 + lat * 4.1) +
    0.2 * Math.cos(lon * 9.5 - lat * 7.3);
  const polarFade = Math.abs(lat) > 1.22 ? -0.6 : 0;
  return a + polarFade > 0.14;
}

export function CatalystGlobeCanvas() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const pointerTargetRef = useRef({ x: 0, y: 0 });
  const [contextLost, setContextLost] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      queueMicrotask(() => setContextLost(true));
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    camera.position.set(0, 0.2, 8.2);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTex = pmremGenerator.fromScene(roomEnv, 0.04).texture;
    scene.environment = envTex;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // Lighting rig matching the deep navy + cyan horizon rim light from the reference
    const hemiLight = new THREE.HemisphereLight(0x38bdf8, 0x05080f, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0x99f6e4, 2.2);
    keyLight.position.set(4.5, 4.2, 2.5);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 2.8);
    rimLight.position.set(-2.2, 3.8, -3.4);
    scene.add(rimLight);

    // Master globe group anchored bottom-left just like the reference image
    const worldGroup = new THREE.Group();
    const updateAnchor = (w: number) => {
      if (w < 768) {
        worldGroup.position.set(-0.6, -2.9, 0);
        worldGroup.scale.setScalar(0.82);
      } else {
        worldGroup.position.set(-2.35, -2.35, 0);
        worldGroup.scale.setScalar(1.0);
      }
    };
    updateAnchor(width);
    scene.add(worldGroup);

    const globeRadius = 3.15;

    // 1. Core dark slate metallic sphere
    const coreGeo = new THREE.SphereGeometry(globeRadius * 0.992, 64, 64);
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: 0x070e18,
      roughness: 0.58,
      metalness: 0.35,
      clearcoat: 0.45,
      clearcoatRoughness: 0.5,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    worldGroup.add(coreMesh);

    // 2. Atmospheric Fresnel rim glow shell
    const atmosGeo = new THREE.SphereGeometry(globeRadius * 1.045, 64, 64);
    const atmosMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color(0x5eead4) },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewPos = -mvPosition.xyz;
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vec3 viewDir = normalize(vViewPos);
          float rim = pow(clamp(0.75 - dot(vNormal, -viewDir), 0.0, 1.0), 3.6);
          gl_FragColor = vec4(uColor, rim * 0.65);
        }
      `,
    });
    const atmosMesh = new THREE.Mesh(atmosGeo, atmosMat);
    worldGroup.add(atmosMesh);

    // 3. Dotted continent particle matrix on sphere surface
    const dotTexture = createCircleGlowTexture(
      'rgba(224,248,255,1)',
      'rgba(94,234,212,0.55)'
    );
    const totalCandidates = 6800;
    const landPositions: number[] = [];
    const landColors: number[] = [];
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const colorBright = new THREE.Color(0x99f6e4);
    const colorMid = new THREE.Color(0x38bdf8);
    const colorDim = new THREE.Color(0x1e3a5f);

    for (let i = 0; i < totalCandidates; i++) {
      const y = 1 - (i / (totalCandidates - 1)) * 2;
      const rAtY = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = goldenAngle * i;
      const x = Math.cos(theta) * rAtY;
      const z = Math.sin(theta) * rAtY;

      const lat = Math.asin(y);
      const lon = Math.atan2(z, x);

      const isLand = isLandCoordinate(lat, lon);
      if (!isLand && i % 7 !== 0) continue;

      const rad = globeRadius * 1.003;
      landPositions.push(x * rad, y * rad, z * rad);

      const c = isLand
        ? (i % 5 === 0 ? colorBright : colorMid)
        : colorDim;
      landColors.push(c.r, c.g, c.b);
    }

    const pointsGeo = new THREE.BufferGeometry();
    pointsGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(landPositions, 3)
    );
    pointsGeo.setAttribute(
      'color',
      new THREE.Float32BufferAttribute(landColors, 3)
    );
    const pointsMat = new THREE.PointsMaterial({
      size: 0.055,
      map: dotTexture,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
    });
    const globePoints = new THREE.Points(pointsGeo, pointsMat);

    // Rotating continent group
    const spinGroup = new THREE.Group();
    spinGroup.rotation.z = 0.22;
    spinGroup.rotation.x = 0.16;
    spinGroup.add(globePoints);
    worldGroup.add(spinGroup);

    // 4. Sweeping orbital data arcs & glowing intersection nodes (anchored in worldGroup)
    const arcSpecs = [
      {
        start: new THREE.Vector3(-0.6, 2.5, 1.9),
        mid: new THREE.Vector3(2.2, 3.6, 1.1),
        end: new THREE.Vector3(6.8, 2.2, -0.4),
        color: 0x38bdf8,
        opacity: 0.45,
      },
      {
        start: new THREE.Vector3(0.4, 2.85, 1.35),
        mid: new THREE.Vector3(3.1, 3.15, 0.8),
        end: new THREE.Vector3(7.4, 1.4, -0.2),
        color: 0x5eead4,
        opacity: 0.35,
      },
      {
        start: new THREE.Vector3(1.6, 1.4, 2.35),
        mid: new THREE.Vector3(3.9, 1.85, 1.2),
        end: new THREE.Vector3(7.5, 0.2, 0.2),
        color: 0x7dd3fc,
        opacity: 0.3,
      },
      {
        start: new THREE.Vector3(-1.8, 2.9, 0.9),
        mid: new THREE.Vector3(1.2, 4.1, 0.5),
        end: new THREE.Vector3(5.8, 3.4, -0.8),
        color: 0x2dd4bf,
        opacity: 0.28,
      },
    ];

    const arcCurves: THREE.QuadraticBezierCurve3[] = [];
    const arcMeshes: THREE.Mesh[] = [];
    const pulseNodes: { mesh: THREE.Mesh; curveIdx: number; speed: number; offset: number }[] = [];

    const nodeTexture = createCircleGlowTexture(
      'rgba(255,255,255,1)',
      'rgba(125,211,252,0.55)'
    );
    const pulseGeo = new THREE.SphereGeometry(0.052, 16, 16);
    const pulseMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const glowSpriteMat = new THREE.SpriteMaterial({
      map: nodeTexture,
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    arcSpecs.forEach((spec, idx) => {
      const curve = new THREE.QuadraticBezierCurve3(spec.start, spec.mid, spec.end);
      arcCurves.push(curve);
      const tubeGeo = new THREE.TubeGeometry(curve, 64, 0.011, 8, false);
      const tubeMat = new THREE.MeshBasicMaterial({
        color: spec.color,
        transparent: true,
        opacity: spec.opacity,
        depthWrite: false,
      });
      const tube = new THREE.Mesh(tubeGeo, tubeMat);
      worldGroup.add(tube);
      arcMeshes.push(tube);

      // Fixed anchor node along curve crest
      const nodePos = curve.getPoint(idx === 0 ? 0.42 : idx === 1 ? 0.52 : 0.48);
      const nodeMesh = new THREE.Mesh(pulseGeo, pulseMat);
      nodeMesh.position.copy(nodePos);
      const halo = new THREE.Sprite(glowSpriteMat);
      halo.scale.set(0.45, 0.45, 1);
      nodeMesh.add(halo);
      worldGroup.add(nodeMesh);

      // Travelling data signal pulse along each arc
      const tracer = new THREE.Mesh(pulseGeo, pulseMat);
      tracer.scale.setScalar(0.75);
      const tracerHalo = new THREE.Sprite(glowSpriteMat);
      tracerHalo.scale.set(0.32, 0.32, 1);
      tracer.add(tracerHalo);
      worldGroup.add(tracer);
      pulseNodes.push({
        mesh: tracer,
        curveIdx: idx,
        speed: 0.14 + idx * 0.035,
        offset: idx * 0.27,
      });
    });

    const handlePointerMove = (e: PointerEvent) => {
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = (e.clientY / window.innerHeight) * 2 - 1;
      pointerTargetRef.current.x = nx;
      pointerTargetRef.current.y = ny;
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      updateAnchor(w);
    };
    window.addEventListener('resize', handleResize);

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    let frameId = 0;
    let disposed = false;
    // Pengatur waktu manual berbasis performance.now() — THREE.Clock sudah
    // deprecated sejak three r167 (digantikan THREE.Timer yang API-nya berbeda).
    let lastFrameTime = performance.now();
    const startEpoch = performance.now();
    const getDelta = () => {
      const now = performance.now();
      const dt = (now - lastFrameTime) / 1000;
      lastFrameTime = now;
      return dt;
    };
    const getElapsed = () => (performance.now() - startEpoch) / 1000;

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    }

    const renderFrame = () => {
      if (disposed) return;
      const delta = Math.min(getDelta(), 0.1);
      const elapsed = getElapsed();

      if (!prefersReducedMotion) {
        spinGroup.rotation.y += delta * 0.085;
      }

      // Smooth pointer parallax without GC allocations
      const targetRotX = pointerTargetRef.current.y * 0.04;
      const targetRotY = pointerTargetRef.current.x * 0.06;
      worldGroup.rotation.x = THREE.MathUtils.damp(
        worldGroup.rotation.x,
        targetRotX,
        4,
        delta
      );
      worldGroup.rotation.y = THREE.MathUtils.damp(
        worldGroup.rotation.y,
        targetRotY,
        4,
        delta
      );

      // Advance arc tracers
      for (const p of pulseNodes) {
        const t = ((elapsed * p.speed + p.offset) % 1 + 1) % 1;
        arcCurves[p.curveIdx].getPoint(t, _vec3A);
        p.mesh.position.copy(_vec3A);
      }

      // Subtle camera focus lookAt
      _vec3B.set(0, 0, 0);
      camera.lookAt(_vec3B);
      renderer.render(scene, camera);

      if (prefersReducedMotion) return;
      if (isSoftwareGl) {
        afterDraw(renderFrame);
      } else {
        frameId = requestAnimationFrame(renderFrame);
      }
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    renderFrame();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener(
        'webglcontextrestored',
        onContextRestored
      );

      coreGeo.dispose();
      coreMat.dispose();
      atmosGeo.dispose();
      atmosMat.dispose();
      pointsGeo.dispose();
      pointsMat.dispose();
      dotTexture.dispose();
      nodeTexture.dispose();
      pulseGeo.dispose();
      pulseMat.dispose();
      glowSpriteMat.dispose();
      arcMeshes.forEach((m) => {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      });
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      data-testid="catalyst-3d-globe"
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden"
    >
      {/* Ambient horizon radial glows */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 18% 82%, rgba(45, 212, 191, 0.16) 0%, rgba(14, 116, 144, 0.08) 32%, rgba(7, 11, 18, 0) 62%), radial-gradient(circle at 78% 22%, rgba(56, 189, 248, 0.07) 0%, rgba(7, 11, 18, 0) 48%)',
        }}
      />
      {!contextLost ? (
        <div ref={mountRef} className="h-full w-full" />
      ) : (
        <div className="absolute -bottom-32 -left-32 h-[540px] w-[540px] rounded-full border border-teal-300/20 bg-gradient-to-tr from-[#1C1A17] via-[#241F1B] to-[#7C4A21]/30 shadow-[0_0_120px_rgba(45,212,191,0.2)]" />
      )}
    </div>
  );
}
