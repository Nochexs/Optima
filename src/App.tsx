import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { ConsentModal } from './components/ConsentModal';
import { ShortcutModal } from './components/ShortcutModal';
import { Sidebar } from './components/Sidebar';
import { SplashLoader } from './components/SplashLoader';
import { TitleBar } from './components/TitleBar';
import { UpdateModal } from './components/UpdateModal';
import { Dashboard } from './pages/Dashboard';
import { Health } from './pages/Health';
import { Settings } from './pages/Settings';
import { Upgrades } from './pages/Upgrades';
import {
  checkAndReportMissingHardware,
  deleteTelemetry,
  fetchSystemSnapshot,
  sendTelemetry,
  setHardwarePollingInterval,
} from './services/hardwareService';
import {
  createDefaultUserProfile,
  loadUserProfile,
  saveUserProfile,
} from './services/storageService';
import { checkForUpdates } from './services/updateService';
import type {
  PageId,
  SystemSnapshot,
  UpdateCheckResult,
  UserProfile,
  UserSettings,
} from './types';

const INITIAL_SNAPSHOT: SystemSnapshot = {
  osVersion: 'Yükleniyor...',
  cpuName: 'Yükleniyor...',
  cpuPhysicalCores: 0,
  cpuCores: 0,
  cpuUsagePercent: 0,
  ramTotalGb: 0,
  ramUsedGb: 0,
  gpuName: 'Yükleniyor...',
  disks: [],
  sensors: {
    status: 'sidecar_unavailable',
    cpuTempC: null,
    gpuTempC: null,
    cpuVoltageV: null,
    smartDisks: [],
  },
};

/** İnternet yavaş veya kapalıysa açılışı kilitlememek için zaman aşımı sarmalayıcısı */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    promise.catch(() => null),
    new Promise<null>((resolve) => window.setTimeout(() => resolve(null), ms)),
  ]);
}

/** Optima ana uygulama kabuğu ve açılış akışı */
export default function App() {
  const [booting, setBooting] = useState(true);
  const [bootStatus, setBootStatus] = useState('Profil yükleniyor...');
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [profile, setProfile] = useState<UserProfile>(() =>
    createDefaultUserProfile(),
  );
  const [snapshot, setSnapshot] = useState<SystemSnapshot>(INITIAL_SNAPSHOT);
  const [activeUpdate, setActiveUpdate] = useState<UpdateCheckResult | null>(null);
  const [showConsent, setShowConsent] = useState(false);
  const [savingConsent, setSavingConsent] = useState(false);
  const [consentMessage, setConsentMessage] = useState('');
  const [showShortcutPrompt, setShowShortcutPrompt] = useState(false);
  const [creatingShortcut, setCreatingShortcut] = useState(false);
  const [shortcutError, setShortcutError] = useState('');

  // 1. Açılış akışı: user.json oku -> güncelleme kontrolü -> ilk sistem özeti
  useEffect(() => {
    let active = true;

    const bootstrap = async () => {
      try {
        setBootStatus('Kullanıcı profili okunuyor...');
        const { profile: loadedProfile, isFirstRun } = await loadUserProfile();
        if (!active) return;
        setProfile(loadedProfile);

        // Güncelleme kontrolü (internet yoksa veya hata alırsa uygulamayı kilitlemez)
        if (loadedProfile.settings.checkUpdatesOnLaunch) {
          setBootStatus('Güncellemeler kontrol ediliyor...');
          const updateRes = await withTimeout(checkForUpdates(), 4000);
          if (active && updateRes && updateRes.mode !== 'none' && updateRes.latest) {
            setActiveUpdate(updateRes);
          }
        }

        setBootStatus('Sistem bilgileri okunuyor...');
        const initialSnap = await fetchSystemSnapshot().catch(() => INITIAL_SNAPSHOT);
        if (!active) return;
        setSnapshot(initialSnap);

        // Masaüstü kısayolu daha önce sorulmadıysa ve kısayol yoksa sor
        const isTauri =
          typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
        if (isTauri && !loadedProfile.desktop_shortcut_prompted) {
          const alreadyExists = await invoke<boolean>('has_desktop_shortcut').catch(
            () => false,
          );
          if (active) {
            if (alreadyExists) {
              const marked: UserProfile = {
                ...loadedProfile,
                desktop_shortcut_prompted: true,
              };
              setProfile(marked);
              void saveUserProfile(marked);
            } else {
              setShowShortcutPrompt(true);
            }
          }
        }

        // İlk açılışsa (veya consent === null ise) onay penceresini göster
        if (isFirstRun || loadedProfile.consent === null) {
          setShowConsent(true);
        } else if (loadedProfile.consent === true) {
          // Onay önceden verilmişse arka planda eksik donanım kontrolünü çalıştır
          void checkAndReportMissingHardware(initialSnap, loadedProfile).then(
            (updated) => {
              if (active) setProfile(updated);
            },
          );
        }
      } finally {
        if (active) setBooting(false);
      }
    };

    void bootstrap();
    return () => {
      active = false;
    };
  }, []);

  // 2. Rust tarafındaki canlı veri akışını ("hardware-snapshot") dinle ve pollingIntervalMs ile eşitle
  useEffect(() => {
    if (booting) return;

    const isTauri =
      typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

    if (isTauri) {
      let unlistenFn: (() => void) | undefined;

      void setHardwarePollingInterval(profile.settings.pollingIntervalMs);
      listen<SystemSnapshot>('hardware-snapshot', (event) => {
        setSnapshot(event.payload);
      }).then((unlisten) => {
        unlistenFn = unlisten;
      });

      return () => {
        if (unlistenFn) unlistenFn();
      };
    }

    // Web önizleme modunda yedek zamanlayıcı
    let active = true;
    const timer = window.setInterval(() => {
      void fetchSystemSnapshot().then((next) => {
        if (active) setSnapshot(next);
      });
    }, profile.settings.pollingIntervalMs);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [booting, profile.settings.pollingIntervalMs]);

  // Telemetri onayı verildiğinde user.json'a kaydet ve 1 kez UPSERT gönder
  const handleConsentAccept = async () => {
    setSavingConsent(true);
    try {
      const nextProfile: UserProfile = { ...profile, consent: true };
      await saveUserProfile(nextProfile);
      setProfile(nextProfile);
      setShowConsent(false);

      await sendTelemetry(snapshot, nextProfile.device_id);
      const afterReport = await checkAndReportMissingHardware(snapshot, nextProfile);
      setProfile(afterReport);
    } finally {
      setSavingConsent(false);
    }
  };

  // Telemetri reddedildiğinde consent: false kaydet ve sunucuda varsa eski kaydı sil
  const handleConsentDecline = async () => {
    setSavingConsent(true);
    try {
      const nextProfile: UserProfile = { ...profile, consent: false };
      await saveUserProfile(nextProfile);
      setProfile(nextProfile);
      setShowConsent(false);
      void deleteTelemetry(nextProfile.device_id);
    } finally {
      setSavingConsent(false);
    }
  };

  // Masaüstü kısayolu oluşturmayı kabul ederse oluşturup bir daha sorma
  const handleShortcutAccept = async () => {
    setCreatingShortcut(true);
    setShortcutError('');
    try {
      await invoke<void>('create_desktop_shortcut');
      const nextProfile: UserProfile = {
        ...profile,
        desktop_shortcut_prompted: true,
      };
      await saveUserProfile(nextProfile);
      setProfile(nextProfile);
      setShowShortcutPrompt(false);
    } catch (err) {
      setShortcutError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreatingShortcut(false);
    }
  };

  // Hayır derse bir daha sormamak üzere user.json'a kaydet
  const handleShortcutDecline = async () => {
    setCreatingShortcut(true);
    try {
      const nextProfile: UserProfile = {
        ...profile,
        desktop_shortcut_prompted: true,
      };
      await saveUserProfile(nextProfile);
      setProfile(nextProfile);
      setShowShortcutPrompt(false);
    } finally {
      setCreatingShortcut(false);
    }
  };

  // Ayar değiştiğinde anında user.json dosyasına yaz
  const handleSettingsChange = async (nextSettings: UserSettings) => {
    const nextProfile: UserProfile = { ...profile, settings: nextSettings };
    setProfile(nextProfile);
    await saveUserProfile(nextProfile);
  };

  // Gizlilik anahtarı değiştiğinde user.json.consent alanını anında güncelle ve durum mesajı döndür
  const handleConsentToggle = async (consent: boolean) => {
    const nextProfile: UserProfile = { ...profile, consent };
    setProfile(nextProfile);
    await saveUserProfile(nextProfile);

    if (consent) {
      setConsentMessage('Anonim veri gönderiliyor...');
      const res = await sendTelemetry(snapshot, nextProfile.device_id);
      if (res.ok) {
        setConsentMessage('Anonim sistem özeti sunucuya kaydedildi.');
      } else {
        setConsentMessage(`Gönderim hatası: ${res.error}`);
      }
      const afterReport = await checkAndReportMissingHardware(snapshot, nextProfile);
      setProfile(afterReport);
    } else {
      setConsentMessage('Veri paylaşımı kapatılıyor, sunucudaki kayıt siliniyor...');
      const delRes = await deleteTelemetry(nextProfile.device_id);
      if (delRes.ok) {
        setConsentMessage('Veri paylaşımı kapatıldı ve sunucudaki kaydınız silindi.');
      } else {
        setConsentMessage(`Veri paylaşımı kapatıldı (silme uyarısı: ${delRes.error}).`);
      }
    }
  };

  if (booting) {
    return (
      <div className="flex h-screen flex-col overflow-hidden bg-[#0b0d10]">
        <TitleBar title="Optima" />
        <div className="relative flex-1">
          <SplashLoader statusText={bootStatus} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden text-slate-100">
      <TitleBar title="Optima" />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar activePage={activePage} onSelect={setActivePage} />

        <main className="min-h-0 flex-1 overflow-y-auto p-8">
          <div className="mx-auto max-w-4xl">
            {activePage === 'dashboard' && (
              <Dashboard
                snapshot={snapshot}
                tempUnit={profile.settings.tempUnit}
              />
            )}
            {activePage === 'health' && (
              <Health snapshot={snapshot} tempUnit={profile.settings.tempUnit} />
            )}
            {activePage === 'upgrades' && <Upgrades snapshot={snapshot} />}
            {activePage === 'settings' && (
              <Settings
                profile={profile}
                consentMessage={consentMessage}
                onChangeSettings={(next) => void handleSettingsChange(next)}
                onToggleConsent={(val) => void handleConsentToggle(val)}
                onOpenUpdateModal={setActiveUpdate}
              />
            )}
          </div>
        </main>
      </div>

      {/* Güncelleme varsa önce UpdateModal gösterilir */}
      {activeUpdate && activeUpdate.mode !== 'none' && activeUpdate.latest && (
        <UpdateModal
          mode={activeUpdate.mode}
          currentVersion={activeUpdate.currentVersion}
          update={activeUpdate.latest}
          isMandatory={activeUpdate.isMandatory}
          onClose={() => setActiveUpdate(null)}
        />
      )}

      {/* İlk açılış telemetri onay penceresi */}
      {showConsent && !activeUpdate && (
        <ConsentModal
          busy={savingConsent}
          onAccept={() => void handleConsentAccept()}
          onDecline={() => void handleConsentDecline()}
        />
      )}

      {/* İlk açılış masaüstü kısayolu sorusu (bir kez sorulur) */}
      {showShortcutPrompt && !activeUpdate && !showConsent && (
        <ShortcutModal
          busy={creatingShortcut}
          error={shortcutError}
          onAccept={() => void handleShortcutAccept()}
          onDecline={() => void handleShortcutDecline()}
        />
      )}
    </div>
  );
}
