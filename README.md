# Optima

**Optima**, Windows için geliştirilmiş **açık kaynaklı, hafif ve modern** bir sistem analiz aracıdır. Tauri v2 (Rust + React + TypeScript + Tailwind CSS) ile geliştirilir; kurulum sihirbazına gerek kalmadan **tek bir `Optima.exe`** dosyası olarak çalışır ve kendini uygulama içinden otomatik günceller.

---

## İndir (Tek Dosya — Tek Tık)

En güncel kararlı sürümü doğrudan indirmek için:

- **[Optima.exe İndir (Latest Release)](https://github.com/Nochexs/Optima/releases/latest/download/Optima.exe)**

> İndirip çift tıklamanız yeterlidir. Yeni bir sürüm yayınlandığında **Optima** otomatik indirip kapanarak kendini günceller ve tekrar açılır.

---

## Windows "Bilgisayarınızı Korudu" (SmartScreen) Uyarısı

### Giriş — Ne ile karşılaşacaksınız?
`Optima.exe` dosyasını ilk kez çalıştırdığınızda Windows Defender SmartScreen mavi veya kırmızı bir ekranla **"Windows bilgisayarınızı korudu" *(Windows protected your PC)*** uyarısı gösterebilir.

### Gelişme — Bu uyarı neden çıkıyor?
Windows, yalnızca ücretli **EV Kod İmzalama Sertifikası** ile imzalanmış ve yüksek indirme geçmişine sahip yazılımlara otomatik olarak güvenir. Optima **%100 açık kaynaklı, bağımsız ve ücretsiz** bir proje olduğu için bu sertifikayı içermez. Uyarı, dosyada zararlı kod tespit edildiği anlamına **gelmez**.

### Sonuç — Uyarıyı nasıl geçip güvenle çalıştırırsınız?
1. Aşağıdaki **SHA-256** ve **VirusTotal** doğrulamasını kontrol ederek dosyanın orijinalliğinden emin olun.
2. SmartScreen penceresinde **Ek bilgi** *(More info)* bağlantısına tıklayın.
3. **Yine de çalıştır** *(Run anyway)* butonuna tıklayın.

---

## Güvenlik Doğrulaması (SHA-256 & VirusTotal)

PowerShell üzerinden indirdiğiniz dosyanın özetini doğrulayabilirsiniz:

```powershell
Get-FileHash Optima.exe -Algorithm SHA256
```

### Güncel `v1.0.0` Dosya Özeti & VirusTotal

| Dosya | Boyut | SHA-256 | VirusTotal |
| --- | --- | --- | --- |
| `Optima.exe` | 10.77 MB | `83615BE868DEAF48C816BC445C0B8F8F691206989963DE573872525BCF2B5296` | [Hash ile Sorgula](https://www.virustotal.com/gui/file/83615BE868DEAF48C816BC445C0B8F8F691206989963DE573872525BCF2B5296) |

---

## Kendi Veritabanını Kurma (Self-Hosting)

1. [supabase/schema.sql](./supabase/schema.sql) dosyasını Supabase SQL Editor veya CLI üzerinden uygulayın (`app_updates`, `telemetry`, `missing_hardware` tabloları, RLS politikaları ve `report_missing_hardware` / `submit_telemetry` RPC fonksiyonları).
2. Proje kökünde `.env.example` dosyasını `.env` olarak kopyalayıp `VITE_SUPABASE_URL` ve `VITE_SUPABASE_ANON_KEY` değerlerinizi girin.

---

## English Summary

**Optima** is a lightweight, single-file, open-source Windows system analysis tool built with **Tauri v2 (Rust + React + TypeScript + Tailwind CSS)** with built-in self-updating.

- **Download:** [Optima.exe (Latest Release)](https://github.com/Nochexs/Optima/releases/latest/download/Optima.exe)
- **SmartScreen Notice:** Unsigned open-source binary — verify the SHA-256 hash above, then click **More info → Run anyway**.
- **Verify SHA-256:** `Get-FileHash Optima.exe -Algorithm SHA256`
- **Database Setup:** Apply [supabase/schema.sql](./supabase/schema.sql) and copy `.env.example` → `.env`.

## Lisans / License

MIT
