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
  /** Yüksek donanımlarda ağır aşamada daha yüksek piksel/adım yükü uygulanır */
  highLoad: boolean;
  onProgress?: (pct: number) => void;
  onComplete: (result: GpuBenchResult) => void;
  onError?: (err: string) => void;
}

const STRESS_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Harici (dedicated) GPU'lar için tam yük 6 oktav FBM + 140 adım shader; dahili GPU'lar için 4 oktav + 96 adım
function buildStressFrag(useHeavyShader: boolean): string {
  const octaves = useHeavyShader ? 6 : 4;
  const maxSteps = useHeavyShader ? 140 : 96;
  return /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform float uTime;
  uniform vec2 uRes;
  uniform float uSteps;
  uniform float uIntensity;
  uniform float uSamples;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
          mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
          mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z
    );
  }

  float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < ${octaves}; i++) {
      v += a * noise(p);
      p = p * 2.03 + vec3(1.7, 9.2, 3.1);
      a *= 0.5;
    }
    return v;
  }

  float map(vec3 p) {
    vec3 q = p;
    float angle = uTime * 0.55;
    float ca = cos(angle), sa = sin(angle);
    q.xz = mat2(ca, -sa, sa, ca) * q.xz;
    float d1 = length(q) - 1.35 + fbm(q * 1.45 + uTime * 0.4) * 0.55;
    float d2 = length(vec2(length(q.xz) - 2.6, q.y + sin(uTime + atan(q.z, q.x) * 3.0) * 0.35)) - 0.32;
    return min(d1, d2);
  }

  vec3 calcNormal(vec3 p) {
    vec2 e = vec2(0.003, 0.0);
    return normalize(vec3(
      map(p + e.xyy) - map(p - e.xyy),
      map(p + e.yxy) - map(p - e.yxy),
      map(p + e.yyx) - map(p - e.yyx)
    ));
  }

  vec3 renderSample(vec2 uv) {
    vec3 ro = vec3(sin(uTime * 0.35) * 1.2, 0.6 + cos(uTime * 0.25) * 0.4, 5.4);
    vec3 rd = normalize(vec3(uv, -1.6));

    float t = 0.0;
    float hit = 0.0;
    int maxSteps = int(uSteps);
    for (int i = 0; i < ${maxSteps}; i++) {
      if (i >= maxSteps) break;
      vec3 p = ro + rd * t;
      float d = map(p);
      if (d < 0.0025) { hit = 1.0; break; }
      t += max(d * 0.68, 0.015);
      if (t > 14.0) break;
    }

    vec3 col = vec3(0.028, 0.036, 0.052) + 0.04 * vec3(uv.y * 0.5 + 0.5);
    if (hit > 0.5) {
      vec3 p = ro + rd * t;
      vec3 n = calcNormal(p);
      vec3 l1 = normalize(vec3(0.7, 0.9, 0.8));
      vec3 l2 = normalize(vec3(-0.8, 0.3, -0.5));
      float diff1 = max(dot(n, l1), 0.0);
      float diff2 = max(dot(n, l2), 0.0);
      vec3 h1 = normalize(l1 - rd);
      float spec1 = pow(max(dot(n, h1), 0.0), 64.0);
      float fresnel = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
      float tex = fbm(p * 2.4 - uTime * 0.2);

      // Aşamaya göre hafif -> standart -> ağır renk geçişi
      vec3 tint = mix(vec3(0.18, 0.82, 0.58), vec3(0.22, 0.62, 0.98), clamp(uIntensity * 2.0, 0.0, 1.0));
      tint = mix(tint, vec3(0.98, 0.58, 0.22), clamp((uIntensity - 0.5) * 2.0, 0.0, 1.0));

      vec3 baseCol = mix(tint, vec3(0.48, 0.36, 0.98), tex);
      col = baseCol * (0.18 + diff1 * 0.95)
          + vec3(0.22, 0.85, 0.65) * diff2 * 0.45
          + vec3(0.85, 0.95, 1.0) * spec1 * 1.25
          + tint * fresnel * 0.78;
    }

    return col;
  }

  void main() {
    float aspect = uRes.x / max(uRes.y, 1.0);
    vec2 px = 1.0 / max(uRes, vec2(1.0));
    vec3 col = vec3(0.0);

    // Rotated-grid SSAA (1x / 2x / 4x): pikselleşmeyi temizler ve GPU yükünü artırır
    int s = int(uSamples);
    if (s <= 1) {
      vec2 uv = vUv * 2.0 - 1.0;
      uv.x *= aspect;
      col = renderSample(uv);
    } else if (s == 2) {
      vec2 o1 = vec2(-0.25, -0.25) * px;
      vec2 o2 = vec2(0.25, 0.25) * px;
      vec2 uv1 = (vUv + o1) * 2.0 - 1.0; uv1.x *= aspect;
      vec2 uv2 = (vUv + o2) * 2.0 - 1.0; uv2.x *= aspect;
      col = (renderSample(uv1) + renderSample(uv2)) * 0.5;
    } else {
      vec2 o1 = vec2(-0.375, -0.125) * px;
      vec2 o2 = vec2(0.125, -0.375) * px;
      vec2 o3 = vec2(0.375, 0.125) * px;
      vec2 o4 = vec2(-0.125, 0.375) * px;
      vec2 uv1 = (vUv + o1) * 2.0 - 1.0; uv1.x *= aspect;
      vec2 uv2 = (vUv + o2) * 2.0 - 1.0; uv2.x *= aspect;
      vec2 uv3 = (vUv + o3) * 2.0 - 1.0; uv3.x *= aspect;
      vec2 uv4 = (vUv + o4) * 2.0 - 1.0; uv4.x *= aspect;
      col = (renderSample(uv1) + renderSample(uv2) + renderSample(uv3) + renderSample(uv4)) * 0.25;
    }

    col = col / (col + vec3(1.0));
    col = pow(col, vec3(1.0 / 2.2));
    gl_FragColor = vec4(col, 1.0);
  }
`;
}

interface StageConfig {
  id: 'light' | 'standard' | 'heavy';
  label: string;
  steps: number;
  samples: number;
  pixelScale: number;
  durationMs: number;
  weight: number;
  refFps: number;
  intensity: number;
}

function buildStages(highLoad: boolean): StageConfig[] {
  return [
    {
      id: 'light',
      label: '1/3 Hafif',
      steps: 44,
      samples: 1,
      pixelScale: 1.0,
      durationMs: 2200,
      weight: 0.2,
      refFps: 1400,
      intensity: 0.0,
    },
    {
      id: 'standard',
      label: '2/3 Standart',
      steps: highLoad ? 72 : 60,
      samples: 2,
      pixelScale: highLoad ? 1.25 : 1.15,
      durationMs: 2500,
      weight: 0.3,
      refFps: highLoad ? 900 : 650,
      intensity: 0.5,
    },
    {
      id: 'heavy',
      label: '3/3 Ağır',
      steps: highLoad ? 96 : 76,
      samples: 2,
      pixelScale: highLoad ? 1.5 : 1.25,
      durationMs: 3000,
      weight: 0.5,
      refFps: highLoad ? 600 : 420,
      intensity: 1.0,
    },
  ];
}

/**
 * Three.js WebGL ile sırasıyla Hafif -> Standart -> Ağır aşamalarını çalıştıran,
 * V-Sync dışı gerçek GPU stres benchmark sahnesi.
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
    steps: 44,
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
    // WebGL'in gerçekte kullandığı GPU adını (Harici vs Dahili) oku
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
    // Harici GPU varsa 6 oktav + 140 adım ağır shader; yoksa (yalnızca dahili) 4 oktav + 96 adım güvenli shader
    const useHeavyShader = highLoad && !isRenderedIgpu;

    const stages = buildStages(useHeavyShader);
    const totalDurationMs = stages.reduce((acc, s) => acc + s.durationMs, 0);

    const applyStageResolution = (stage: StageConfig) => {
      const w = Math.max(container.clientWidth, 320);
      const h = Math.max(container.clientHeight, 260);
      renderer.setPixelRatio(Math.min(Math.max(window.devicePixelRatio || 1, stage.pixelScale), 2.5));
      renderer.setSize(w, h);
    };

    applyStageResolution(stages[0]);
    renderer.domElement.style.imageRendering = 'auto';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const drawBufSize = new THREE.Vector2();
    renderer.getDrawingBufferSize(drawBufSize);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const shaderGeo = new THREE.PlaneGeometry(2, 2);
    const shaderMat = new THREE.ShaderMaterial({
      vertexShader: STRESS_VERT,
      fragmentShader: buildStressFrag(useHeavyShader),
      uniforms: {
        uTime: { value: 0 },
        uRes: { value: new THREE.Vector2(drawBufSize.x, drawBufSize.y) },
        uSteps: { value: stages[0].steps },
        uIntensity: { value: stages[0].intensity },
        uSamples: { value: stages[0].samples },
      },
      depthTest: false,
      depthWrite: false,
    });
    scene.add(new THREE.Mesh(shaderGeo, shaderMat));

    let stageIdx = 0;
    let stageStart = performance.now();
    const globalStart = stageStart;
    let lastUiUpdate = stageStart;
    let stageTimesMs: number[] = [];
    const results: GpuStageMetrics[] = [];
    let lastPixels = Math.round(drawBufSize.x * drawBufSize.y);

    const handleResize = () => {
      if (!container) return;
      applyStageResolution(stages[Math.min(stageIdx, stages.length - 1)]);
      renderer.getDrawingBufferSize(drawBufSize);
      shaderMat.uniforms.uRes.value.set(drawBufSize.x, drawBufSize.y);
      lastPixels = Math.round(drawBufSize.x * drawBufSize.y);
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

    // Aşamaya göre UI'ı kilitlemeden GPU'yu aktif besleyecek güvenli çizim sayısı
    const passesForStage = (id: StageConfig['id']) =>
      id === 'heavy' ? 2 : 1;
    const syncPixel = new Uint8Array(4);

    let rafId = 0;
    let disposed = false;

    // WebGL bağlamı kaybolursa (laptop Optimus / TDR) sonsuza kadar %80'de takılmasın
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
      const fallbackRes = finalizeStage(stages[Math.min(stageIdx, stages.length - 1)]);
      results.push(fallbackRes);
      onCompleteRef.current({
        avgFps: fallbackRes.avgFps,
        low1Fps: fallbackRes.low1Fps,
        avgFrameMs: fallbackRes.avgFrameMs,
        score: fallbackRes.score,
        triangles: lastPixels,
        instances: stages[Math.min(stageIdx, stages.length - 1)].steps,
        rendererName,
        stages: results,
      });
    }, totalDurationMs + 8000);

    // İlk ilerleme bildirimi: bar hemen %80'in üzerine geçsin
    onProgressRef.current?.(2);

    const tick = () => {
      if (disposed) return;

      try {
        const now = performance.now();
        const stage = stages[stageIdx];
        const stageElapsed = now - stageStart;
        const globalElapsed = now - globalStart;

        const passes = passesForStage(stage.id);
        const rStart = performance.now();
        for (let p = 0; p < passes; p++) {
          shaderMat.uniforms.uTime.value = (globalElapsed + p * 7.3) * 0.001;
          renderer.render(scene, camera);
        }
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, syncPixel);
        const totalBatchMs = Math.max(performance.now() - rStart, 0.05);
        const rMs = totalBatchMs / passes;

        if (stageElapsed > 250) {
          stageTimesMs.push(rMs);
        }

        const pct = Math.min(100, Math.round((globalElapsed / totalDurationMs) * 100));
        if (now - lastUiUpdate >= 120) {
          lastUiUpdate = now;
          setHud({
            stageId: stage.id,
            stageLabel: stage.label,
            steps: stage.steps,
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
            onCompleteRef.current({
              avgFps: heavyRes.avgFps,
              low1Fps: heavyRes.low1Fps,
              avgFrameMs: heavyRes.avgFrameMs,
              score,
              triangles: lastPixels,
              instances: stages[stages.length - 1].steps,
              rendererName,
              stages: results,
            });
            return;
          }

          const nextStage = stages[stageIdx];
          stageStart = performance.now();
          stageTimesMs = [];
          applyStageResolution(nextStage);
          renderer.getDrawingBufferSize(drawBufSize);
          shaderMat.uniforms.uRes.value.set(drawBufSize.x, drawBufSize.y);
          shaderMat.uniforms.uSteps.value = nextStage.steps;
          shaderMat.uniforms.uIntensity.value = nextStage.intensity;
          shaderMat.uniforms.uSamples.value = nextStage.samples;
          lastPixels = Math.round(drawBufSize.x * drawBufSize.y);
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
      shaderGeo.dispose();
      shaderMat.dispose();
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

      {/* Sol üst: aktif aşama (1/3 Hafif → 2/3 Standart → 3/3 Ağır) */}
      <div
        className={`pointer-events-none absolute left-3 top-3 flex items-center gap-2 rounded-lg border px-2.5 py-1 text-[11px] font-medium backdrop-blur-sm tabular-nums ${stagePillClass}`}
      >
        <span className={`h-1.5 w-1.5 animate-pulse rounded-full ${stageDotClass}`} />
        <span>{hud.stageLabel}</span>
        <span className="text-slate-500">·</span>
        <span>{hud.steps} step</span>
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
