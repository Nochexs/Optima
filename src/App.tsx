import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { RefreshCw } from 'lucide-react';
import { ConsentModal } from './components/ConsentModal';
import { ShortcutModal } from './components/ShortcutModal';
import { Sidebar } from './components/Sidebar';
import { SplashLoader } from './components/SplashLoader';
import { TitleBar } from './components/TitleBar';
import { UpdateModal } from './components/UpdateModal';
import { getTranslations } from './i18n/translations';
import { Benchmark } from './pages/Benchmark';
import { Dashboard } from './pages/Dashboard';
import { Display } from './pages/Display';
import { Feedback } from './pages/Feedback';
import { Health } from './pages/Health';
import { Settings } from './pages/Settings';
import { Upgrades } from './pages/Upgrades';
import {
  deleteTelemetry,
  fetchSystemSnapshot,
  refreshHardwareDatabase,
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
  ramDetails: null,
  gpuName: 'Yükleniyor...',
  gpus: [],
  disks: [],
  monitors: [],
  battery: null,
  appUsage: {
    cpuPercent: 0,
    ramMb: 0,
    gpuPercent: null,
  },
  sensors: {
    status: 'sidecar_unavailable',
    cpuTempC: null,
    gpuTempC: null,
    gpuFanPercent: null,
    gpuFanRpm: null,
    gpuUsagePercent: null,
    gpuMemUsedGb: null,
    gpuMemTotalGb: null,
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
  const [autoStartUpdate, setAutoStartUpdate] = useState(false);
  const [pendingHotfix, setPendingHotfix] = useState<UpdateCheckResult | null>(null);
  const [showConsent, setShowConsent] = useState(false);
  const [savingConsent, setSavingConsent] = useState(false);
  const [consentMessage, setConsentMessage] = useState('');
  const [showShortcutPrompt, setShowShortcutPrompt] = useState(false);
  const [creatingShortcut, setCreatingShortcut] = useState(false);
  const [shortcutError, setShortcutError] = useState('');

  const t = getTranslations(profile.settings.language);

  useEffect(() => {
    document.documentElement.dataset.theme = profile.settings.theme;
  }, [profile.settings.theme]);

  useEffect(() => {
    document.documentElement.lang = profile.settings.language;
  }, [profile.settings.language]);

  // 1. Açılış akışı: user.json oku -> güncelleme kontrolü -> ilk sistem özeti
  useEffect(() => {
    let active = true;

    const bootstrap = async () => {
      try {
        setBootStatus(t.boot.loadingProfile);
        const { profile: loadedProfile, isFirstRun } = await loadUserProfile();
        if (!active) return;
        setProfile(loadedProfile);
        const bootT = getTranslations(loadedProfile.settings.language);

        // Güncelleme kontrolü (internet yoksa veya hata alırsa uygulamayı kilitlemez)
        if (loadedProfile.settings.checkUpdatesOnLaunch) {
          setBootStatus(bootT.boot.checkingUpdates);
          const updateRes = await withTimeout(
            checkForUpdates(undefined, loadedProfile.settings.language),
            4000,
          );
          if (active && updateRes && updateRes.mode !== 'none' && updateRes.latest) {
            if (updateRes.isHotfix && !updateRes.isMandatory) {
              setPendingHotfix(updateRes);
            }
            // Açılışta yeni sürüm veya derleme varsa pencereyi aç ve (DEV dışında) otomatik indir
            setAutoStartUpdate(!import.meta.env.DEV);
            setActiveUpdate(updateRes);
          }
        }

        // İlk açılışta donanım veritabanını arka planda sessizce güncelle (açılışı bekletmez)
        void refreshHardwareDatabase();

        setBootStatus(bootT.boot.loadingSystem);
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
          // Onay önceden verilmişse güncel monitör/sistem özetini arka planda işle
          void sendTelemetry(initialSnap, loadedProfile.device_id);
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
      let cancelled = false;
      let unlistenFn: (() => void) | undefined;

      void setHardwarePollingInterval(profile.settings.pollingIntervalMs);
      listen<SystemSnapshot>('hardware-snapshot', (event) => {
        setSnapshot(event.payload);
      }).then((unlisten) => {
        if (cancelled) {
          unlisten();
        } else {
          unlistenFn = unlisten;
        }
      });

      return () => {
        cancelled = true;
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

  // 3. Uygulama açıkken belirli aralıklarla (15 dk) arka planda güncelleme kontrolü yap
  useEffect(() => {
    if (booting || !profile.settings.checkUpdatesOnLaunch || activeUpdate) return;
    let active = true;

    const intervalId = window.setInterval(() => {
      void checkForUpdates(undefined, profile.settings.language).then(
        (updateRes) => {
          if (
            !active ||
            !updateRes ||
            updateRes.mode === 'none' ||
            !updateRes.latest
          ) {
            return;
          }
          if (updateRes.isHotfix && !updateRes.isMandatory) {
            setPendingHotfix(updateRes);
          } else {
            setAutoStartUpdate(false);
            setActiveUpdate(updateRes);
          }
        },
      );
    }, 15 * 60 * 1000);

    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [
    booting,
    profile.settings.checkUpdatesOnLaunch,
    profile.settings.language,
    activeUpdate,
  ]);

  // Telemetri onayı verildiğinde user.json'a kaydet ve 1 kez UPSERT gönder
  const handleConsentAccept = async () => {
    setSavingConsent(true);
    try {
      const nextProfile: UserProfile = { ...profile, consent: true };
      await saveUserProfile(nextProfile);
      setProfile(nextProfile);
      setShowConsent(false);

      await sendTelemetry(snapshot, nextProfile.device_id);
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
      setConsentMessage(t.settings.sendingAnon);
      const res = await sendTelemetry(snapshot, nextProfile.device_id);
      if (res.ok) {
        setConsentMessage(t.settings.sentAnon);
      } else {
        setConsentMessage(t.settings.sendAnonError(res.error ?? ''));
      }
    } else {
      setConsentMessage(t.settings.deletingAnon);
      const delRes = await deleteTelemetry(nextProfile.device_id);
      if (delRes.ok) {
        setConsentMessage(t.settings.deletedAnon);
      } else {
        setConsentMessage(t.settings.deleteAnonWarn(delRes.error ?? ''));
      }
    }
  };

  if (booting) {
    return (
      <div
        data-theme={profile.settings.theme}
        className="flex h-screen flex-col overflow-hidden bg-[#0b0d10]"
      >
        <TitleBar title="Optima" t={t} />
        <div className="relative flex-1">
          <SplashLoader statusText={bootStatus} />
        </div>
      </div>
    );
  }

  return (
    <div
      data-theme={profile.settings.theme}
      data-density={profile.settings.cardDensity}
      className="flex h-screen flex-col overflow-hidden text-slate-100"
    >
      <TitleBar title="Optima" t={t} />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          activePage={activePage}
          hasPendingUpdate={Boolean(pendingHotfix)}
          appUsage={snapshot.appUsage}
          t={t}
          onSelect={setActivePage}
        />

        <main className="min-h-0 flex-1 overflow-y-auto p-8">
          <div className="mx-auto max-w-4xl">
            {activePage === 'dashboard' && (
              <Dashboard
                snapshot={snapshot}
                tempUnit={profile.settings.tempUnit}
                cardDensity={profile.settings.cardDensity}
                showMonitors={profile.settings.showMonitors}
                showDisks={profile.settings.showDisks}
                t={t}
              />
            )}
            {activePage === 'health' && (
              <Health
                snapshot={snapshot}
                tempUnit={profile.settings.tempUnit}
                t={t}
              />
            )}
            {activePage === 'display' && <Display t={t} />}
            {activePage === 'upgrades' && (
              <Upgrades
                snapshot={snapshot}
                cardDensity={profile.settings.cardDensity}
                t={t}
              />
            )}
            {activePage === 'benchmark' && (
              <Benchmark snapshot={snapshot} t={t} />
            )}
            {activePage === 'feedback' && (
              <Feedback osVersion={snapshot.osVersion} t={t} />
            )}
            {activePage === 'settings' && (
              <Settings
                profile={profile}
                consentMessage={consentMessage}
                pendingHotfix={pendingHotfix}
                t={t}
                onChangeSettings={(next) => void handleSettingsChange(next)}
                onToggleConsent={(val) => void handleConsentToggle(val)}
                onOpenUpdateModal={(res) => {
                  setAutoStartUpdate(false);
                  setActiveUpdate(res);
                }}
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
          isHotfix={activeUpdate.isHotfix}
          hotfix={activeUpdate.hotfix}
          lang={profile.settings.language}
          isMandatory={activeUpdate.isMandatory}
          autoStart={autoStartUpdate}
          t={t}
          onClose={() => {
            setAutoStartUpdate(false);
            setActiveUpdate(null);
          }}
        />
      )}

      {/* İlk açılış telemetri onay penceresi */}
      {showConsent && !activeUpdate && (
        <ConsentModal
          busy={savingConsent}
          t={t}
          onAccept={() => void handleConsentAccept()}
          onDecline={() => void handleConsentDecline()}
        />
      )}

      {/* İlk açılış masaüstü kısayolu sorusu (bir kez sorulur) */}
      {showShortcutPrompt && !activeUpdate && !showConsent && (
        <ShortcutModal
          busy={creatingShortcut}
          error={shortcutError}
          t={t}
          onAccept={() => void handleShortcutAccept()}
          onDecline={() => void handleShortcutDecline()}
        />
      )}

      {/* Yalnızca geliştirme (DEV) modunda görünen mini Hot-Reload butonu */}
      {import.meta.env.DEV && (
        <button
          type="button"
          onClick={() => window.location.reload()}
          title="DEV: Arayüzü Yenile"
          className="fixed bottom-4 right-4 z-50 inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#12151b]/95 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-sky-400/40 hover:text-white"
        >
          <RefreshCw className="h-3 w-3" />
          <span>DEV</span>
        </button>
      )}
    </div>
  );
}
