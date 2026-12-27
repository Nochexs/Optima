import { invoke } from '@tauri-apps/api/core';
import type { MonitorControlState, MonitorFeatureKey } from '../types';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

// Tarayıcı önizlemesi için yedek örnek veri
const FALLBACK_MONITORS: MonitorControlState[] = [
  {
    index: 0,
    name: 'Acer ED270R S3 (Preview)',
    supported: true,
    brightness: { current: 70, min: 0, max: 100 },
    contrast: { current: 50, min: 0, max: 100 },
    sharpness: { current: 50, min: 0, max: 100 },
    volume: { current: 35, min: 0, max: 100 },
    colorPreset: 5,
    inputSource: 15,
    powerMode: 1,
  },
];

/** Bağlı fiziksel monitörlerin DDC/CI özelliklerini okur */
export async function fetchMonitorControls(): Promise<MonitorControlState[]> {
  if (!isTauriRuntime()) return FALLBACK_MONITORS;
  return invoke<MonitorControlState[]>('get_monitor_controls');
}

/** Seçili monitörün DDC/CI ayarını günceller */
export async function setMonitorFeature(
  monitorIndex: number,
  feature: MonitorFeatureKey,
  value: number,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>('set_monitor_vcp_value', {
    monitorIndex,
    feature,
    value: Math.round(value),
  });
}

/** Seçili monitöre yazılımsal parlaklık (0.50..1.15) ve mavi ışık/sıcaklık (0..1) uygular */
export async function setSoftwareGamma(
  monitorIndex: number,
  brightness: number,
  warmth: number,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>('set_monitor_software_gamma', {
    monitorIndex,
    brightness,
    warmth,
  });
}
