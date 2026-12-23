import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

export interface GpuStageMetrics {
  id: 'light' | 'standard' | 'heavy';
  label: string;
  avgFps: number;
  low1Fps: number;
  avgFrameMs: number;
  score: number;
}

export interface GpuBenchResult {
  avgFps: number;
  low1Fps: number;
  avgFrameMs: number;
  score: number;
  triangles: number;
  instances: number;
  rendererName: string | null;
  stages: GpuStageMetrics[];
}

interface GpuBenchmarkSceneProps {
  /** Harici GPU varsa daha yoğun 3D geometri ve gölge çözünürlüğü kullanılır */
  highLoad: boolean;
  onProgress?: (pct: number) => void;
  onComplete: (result: GpuBenchResult) => void;
  onError?: (err: string) => void;
}

interface StageConfig {
  id: 'light' | 'standard' | 'heavy';
  label: string;
  instances: number;
  pixelScale: number;
  passes: number;
  durationMs: number;
  weight: number;
  refFps: number;
  accent: string;
}

function buildStages(useHeavy: boolean): StageConfig[] {
  return [
    {
      id: 'light',
      label: '1/3 Hafif',
      instances: useHeavy ? 500 : 280,
      pixelScale: 1.0,
      passes: 1,
      durationMs: 2200,
      weight: 0.2,
      refFps: useHeavy ? 320 : 180,
      accent: '#34d399',
    },
    {
      id: 'standard',
      label: '2/3 Standart',
      instances: useHeavy ? 1200 : 650,
      pixelScale: useHeavy ? 1.25 : 1.15,
      passes: useHeavy ? 2 : 1,
      durationMs: 2500,
      weight: 0.3,
      refFps: useHeavy ? 200 : 110,
      accent: '#38bdf8',
    },
    {
      id: 'heavy',
      label: '3/3 Ağır',
      instances: useHeavy ? 2200 : 1100,
      pixelScale: useHeavy ? 1.65 : 1.25,
      passes: useHeavy ? 3 : 2,
      durationMs: 3000,
      weight: 0.5,
      refFps: useHeavy ? 120 : 65,
      accent: '#fb923c',
    },
  ];
}

/**
 * Three.js gerçek zamanlı 3D PBR + Gölge GPU benchmark sahnesi.
 * Dev raymarch/FBM döngüsü yerine gerçek donanım rasterizasyonu (InstancedMesh) kullandığı için
 * hem masaüstü hem laptop sürücülerinde d3dcompiler takılması olmadan anında (<50ms) başlar.
 */
export function GpuBenchmarkScene({
  highLoad,
  onProgress,
  onComplete,
  onError,
}: GpuBenchmarkSceneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onProgressRef = useRef(onProgress);
  const onCompleteRef = useRef(onComplete);
  const onErrorRef = useRef(onError);
  onProgressRef.current = onProgress;
  onCompleteRef.current = onComplete;
  onErrorRef.current = onError;

  const [hud, setHud] = useState({
    stageId: 'light' as 'light' | 'standard' | 'heavy',
    stageLabel: '1/3 Hafif',
    instances: 0,
    fps: 0,
    ms: 0,
    pct: 0,
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch (err) {
      onErrorRef.current?.(err instanceof Error ? err.message : 'WebGL başlatılamadı.');
      return;
    }

    const gl = renderer.getContext();
    let rendererName: string | null = null;
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        const rawRenderer = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
        if (typeof rawRenderer === 'string' && rawRenderer.trim()) {
          rendererName = rawRenderer
            .replace(/^ANGLE\s*\([^,]*,\s*/i, '')
            .replace(/\s*\(0x[0-9a-f]+\).*/i, '')
            .replace(/\s*Direct3D.*$/i, '')
            .trim();
        }
      }
    } catch {
      rendererName = null;
    }

    const isRenderedIgpu =
      rendererName !== null &&
      /uhd|iris|intel\(r\) hd|intel\(r\) graphics|radeon\(tm\) graphics|vega/i.test(
        rendererName,
      );
    const useHeavy = highLoad && !isRenderedIgpu;
    const stages = buildStages(useHeavy);
    const totalDurationMs = stages.reduce((acc, s) => acc + s.durationMs, 0);

    const applyStageResolution = (stage: StageConfig) => {
      const w = Math.max(container.clientWidth, 320);
      const h = Math.max(container.clientHeight, 260);
      renderer.setPixelRatio(
        Math.min(Math.max(window.devicePixelRatio || 1, stage.pixelScale), 2.0),
      );
      renderer.setSize(w, h);
    };

    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    renderer.domElement.style.imageRendering = 'auto';
    applyStageResolution(stages[0]);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#07090d');
    scene.fog = new THREE.FogExp2('#07090d', 0.032);

    const w0 = Math.max(container.clientWidth, 320);
    const h0 = Math.max(container.clientHeight, 260);
    const camera = new THREE.PerspectiveCamera(46, w0 / h0, 0.1, 140);
    camera.position.set(0, 6.0, 17.5);
    camera.lookAt(0, 0, 0);

    // İnce referans zemin ızgarası
    const grid = new THREE.GridHelper(40, 40, '#1e293b', '#0f172a');
    grid.position.y = -4.2;
    scene.add(grid);

    // Işıklandırma (PBR shader + dinamik gölge)
    const ambient = new THREE.AmbientLight('#94a3b8', 0.45);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight('#38bdf8', 2.8);
    keyLight.position.set(10, 14, 12);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = useHeavy ? 2048 : 1024;
    keyLight.shadow.mapSize.height = useHeavy ? 2048 : 1024;
    scene.add(keyLight);

    const rimLight = new THREE.PointLight('#818cf8', 55, 45);
    rimLight.position.set(-10, 5, -6);
    scene.add(rimLight);

    const accentLight = new THREE.PointLight('#34d399', 42, 42);
    accentLight.position.set(8, -2, 8);
    scene.add(accentLight);

    // Merkez çekirdek halkalar
    const ringGeo = new THREE.TorusGeometry(2.4, 0.07, 16, 96);
    const ringMat = new THREE.MeshStandardMaterial({
      color: '#34d399',
      metalness: 0.9,
      roughness: 0.14,
      emissive: '#10b981',
      emissiveIntensity: 0.4,
    });
    const ringA = new THREE.Mesh(ringGeo, ringMat);
    const ringB = new THREE.Mesh(ringGeo, ringMat);
    ringB.rotation.x = Math.PI / 2.2;
    scene.add(ringA, ringB);

    // Maksimum örnek sayısıyla tek InstancedMesh (count aşamaya göre anlık değişir)
    const maxCount = stages[stages.length - 1].instances;
    const geometry = new THREE.IcosahedronGeometry(0.36, useHeavy ? 2 : 1);
    const material = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      metalness: 0.78,
      roughness: 0.22,
    });

    const mesh = new THREE.InstancedMesh(geometry, material, maxCount);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.count = stages[0].instances;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const baseData: Array<{ radius: number; angle: number; y: number; speed: number }> = [];

    for (let i = 0; i < maxCount; i++) {
      const layer = i / maxCount;
      const radius = 3.0 + layer * 10.0;
      const angle = i * 2.39996;
      const y = Math.sin(layer * Math.PI * 5) * 2.9;
      const speed = 0.55 + (1 - layer) * 1.25;
      baseData.push({ radius, angle, y, speed });

      dummy.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      color.setHSL(0.5 + layer * 0.28, 0.72, 0.58);
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    scene.add(mesh);

    const triPerInstance = geometry.index
      ? geometry.index.count / 3
      : geometry.attributes.position.count / 3;

    const syncPixel = new Uint8Array(4);
    let stageIdx = 0;
    let stageStart = performance.now();
    const globalStart = stageStart;
    let lastUiUpdate = stageStart;
    let stageTimesMs: number[] = [];
    const results: GpuStageMetrics[] = [];

    const handleResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 320);
      const h = Math.max(container.clientHeight, 260);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      applyStageResolution(stages[Math.min(stageIdx, stages.length - 1)]);
    };
    window.addEventListener('resize', handleResize);

    const finalizeStage = (stage: StageConfig): GpuStageMetrics => {
      const avgMs =
        stageTimesMs.length > 0
          ? stageTimesMs.reduce((a, b) => a + b, 0) / stageTimesMs.length
          : 16.0;
      const avgFps = Math.round(1000 / Math.max(avgMs, 0.1));
      const sorted = stageTimesMs.slice().sort((a, b) => b - a);
      const sliceCount = Math.max(1, Math.floor(sorted.length * 0.01));
      const worstAvg =
        sorted.slice(0, sliceCount).reduce((a, b) => a + b, 0) / sliceCount;
      const low1Fps = Math.round(1000 / Math.max(worstAvg, 0.1));

      const fpsPart = Math.min(1, avgFps / stage.refFps) * 80;
      const stabilityPart = Math.min(1, low1Fps / Math.max(avgFps, 1)) * 20;
      const score = Math.max(5, Math.min(100, Math.round(fpsPart + stabilityPart)));

      return {
        id: stage.id,
        label: stage.label,
        avgFps,
        low1Fps,
        avgFrameMs: Math.round(avgMs * 10) / 10,
        score,
      };
    };

    let rafId = 0;
    let disposed = false;

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      if (disposed) return;
      disposed = true;
      window.cancelAnimationFrame(rafId);
      onErrorRef.current?.('GPU sürücüsü WebGL bağlamını sıfırladı. Lütfen tekrar deneyin.');
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost, false);

    // Güvenlik zaman aşımı: eski/dahili GPU çok yavaş kalsa bile test %80'de kilitlenmez
    const watchdogId = window.setTimeout(() => {
      if (disposed) return;
      disposed = true;
      window.cancelAnimationFrame(rafId);
      const curStage = stages[Math.min(stageIdx, stages.length - 1)];
      const fallbackRes = finalizeStage(curStage);
      results.push(fallbackRes);
      onCompleteRef.current({
        avgFps: fallbackRes.avgFps,
        low1Fps: fallbackRes.low1Fps,
        avgFrameMs: fallbackRes.avgFrameMs,
        score: fallbackRes.score,
        triangles: Math.round(triPerInstance * curStage.instances),
        instances: curStage.instances,
        rendererName,
        stages: results,
      });
    }, totalDurationMs + 8000);

    onProgressRef.current?.(2);

    const tick = () => {
      if (disposed) return;

      try {
        const now = performance.now();
        const stage = stages[stageIdx];
        const stageElapsed = now - stageStart;
        const globalElapsed = now - globalStart;
        const t = globalElapsed * 0.001;

        ringA.rotation.y = t * 0.9;
        ringA.rotation.z = t * 0.4;
        ringB.rotation.y = -t * 0.7;
        ringB.rotation.x = Math.PI / 2.2 + Math.sin(t * 0.55) * 0.28;

        for (let i = 0; i < stage.instances; i++) {
          const d = baseData[i];
          const a = d.angle + t * d.speed;
          const y = d.y + Math.sin(t * 1.9 + i * 0.12) * 0.4;
          dummy.position.set(Math.cos(a) * d.radius, y, Math.sin(a) * d.radius);
          dummy.rotation.set(t * 1.1 + i * 0.05, t * 1.4 + i * 0.03, 0);
          const s = 0.72 + 0.3 * Math.sin(t * 2.5 + i * 0.08);
          dummy.scale.setScalar(s);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;

        camera.position.x = Math.sin(t * 0.4) * 5.2;
        camera.position.y = 5.0 + Math.cos(t * 0.35) * 1.7;
        camera.lookAt(0, 0, 0);

        rimLight.position.x = Math.cos(t * 0.9) * 11;
        rimLight.position.z = Math.sin(t * 0.9) * 11;

        // V-Sync dışı gerçek GPU çizim süresi (1x1 readPixels senkronu)
        const rStart = performance.now();
        for (let p = 0; p < stage.passes; p++) {
          renderer.render(scene, camera);
        }
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, syncPixel);
        const rMs = Math.max(performance.now() - rStart, 0.05) / stage.passes;

        if (stageElapsed > 250) {
          stageTimesMs.push(rMs);
        }

        const pct = Math.min(100, Math.round((globalElapsed / totalDurationMs) * 100));
        if (now - lastUiUpdate >= 120) {
          lastUiUpdate = now;
          setHud({
            stageId: stage.id,
            stageLabel: stage.label,
            instances: stage.instances,
            fps: Math.round(1000 / rMs),
            ms: Math.round(rMs * 10) / 10,
            pct,
          });
          onProgressRef.current?.(pct);
        }

        if (stageElapsed >= stage.durationMs) {
          results.push(finalizeStage(stage));
          stageIdx += 1;

          if (stageIdx >= stages.length) {
            disposed = true;
            window.clearTimeout(watchdogId);
            const score = Math.max(
              5,
              Math.min(
                100,
                Math.round(
                  results.reduce(
                    (acc, r, idx) => acc + r.score * stages[idx].weight,
                    0,
                  ),
                ),
              ),
            );
            const heavyRes = results[results.length - 1];
            const heavyStage = stages[stages.length - 1];
            onCompleteRef.current({
              avgFps: heavyRes.avgFps,
              low1Fps: heavyRes.low1Fps,
              avgFrameMs: heavyRes.avgFrameMs,
              score,
              triangles: Math.round(triPerInstance * heavyStage.instances),
              instances: heavyStage.instances,
              rendererName,
              stages: results,
            });
            return;
          }

          const nextStage = stages[stageIdx];
          stageStart = performance.now();
          stageTimesMs = [];
          mesh.count = nextStage.instances;
          ringMat.color.set(nextStage.accent);
          ringMat.emissive.set(nextStage.accent);
          applyStageResolution(nextStage);
        }
      } catch (err) {
        disposed = true;
        window.clearTimeout(watchdogId);
        onErrorRef.current?.(err instanceof Error ? err.message : 'GPU test hatası.');
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      window.clearTimeout(watchdogId);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      window.removeEventListener('resize', handleResize);
      window.cancelAnimationFrame(rafId);
      ringGeo.dispose();
      ringMat.dispose();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [highLoad]);

  const stagePillClass =
    hud.stageId === 'heavy'
      ? 'border-amber-400/35 bg-black/75 text-amber-200'
      : hud.stageId === 'standard'
        ? 'border-sky-400/35 bg-black/75 text-sky-200'
        : 'border-emerald-400/35 bg-black/75 text-emerald-200';

  const stageDotClass =
    hud.stageId === 'heavy'
      ? 'bg-amber-400'
      : hud.stageId === 'standard'
        ? 'bg-sky-400'
        : 'bg-emerald-400';

  const barClass =
    hud.stageId === 'heavy'
      ? 'bg-amber-400'
      : hud.stageId === 'standard'
        ? 'bg-sky-400'
        : 'bg-emerald-400';

  return (
    <div className="relative overflow-hidden rounded-xl border border-white/10 bg-[#07090d]">
      <div ref={containerRef} className="h-80 w-full" />

      {/* Sol üst: aktif aşama */}
      <div
        className={`pointer-events-none absolute left-3 top-3 flex items-center gap-2 rounded-lg border px-2.5 py-1 text-[11px] font-medium backdrop-blur-sm tabular-nums ${stagePillClass}`}
      >
        <span className={`h-1.5 w-1.5 animate-pulse rounded-full ${stageDotClass}`} />
        <span>{hud.stageLabel}</span>
        <span className="text-slate-500">·</span>
        <span>{hud.instances} obje</span>
      </div>

      {/* Sağ üst: limitsiz FPS + kare süresi */}
      <div className="pointer-events-none absolute right-3 top-3 flex items-center gap-2 rounded-lg border border-sky-400/25 bg-black/70 px-3 py-1.5 text-xs backdrop-blur-sm tabular-nums">
        <span className="font-semibold text-sky-300">{hud.fps} FPS</span>
        <span className="text-slate-500">·</span>
        <span className="text-[11px] text-slate-300">{hud.ms.toFixed(1)} ms</span>
      </div>

      {/* Alt ilerleme çizgisi */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-white/10">
        <div
          className={`h-full transition-all duration-150 ${barClass}`}
          style={{ width: `${hud.pct}%` }}
        />
      </div>
    </div>
  );
}
