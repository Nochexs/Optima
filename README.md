# Optima

**Optima**, Windows için geliştirilmiş **açık kaynaklı, hafif ve modern** bir sistem analiz aracıdır. Tauri v2 (Rust + React + TypeScript + Tailwind CSS) ile geliştirilir; özel başlık çubuğu, koyu cam efektli (glassmorphic) arayüz, canlı sistem özeti, sensör sağlığı ve birebir donanım karşılaştırma özellikleri sunar.

---

## İndir (Tek Tıkla)

En güncel kararlı kurulum sihirbazını doğrudan indirmek için:

- **[Optima-Setup.exe İndir (Latest Release)](https://github.com/Nochexs/Optima/releases/latest/download/Optima-Setup.exe)**

---

## Windows "Bilgisayarınızı Korudu" (SmartScreen) Uyarısı

### Giriş — Ne ile karşılaşacaksınız?
`Optima-Setup.exe` dosyasını ilk kez çalıştırdığınızda Windows Defender SmartScreen mavi veya kırmızı bir ekranla **"Windows bilgisayarınızı korudu" *(Windows protected your PC)*** uyarısı gösterebilir.

### Gelişme — Bu uyarı neden çıkıyor?
Windows, yalnızca ücretli (yıllık yüzlerce dolarlık) **EV Kod İmzalama Sertifikası** ile imzalanmış ve milyonlarca indirmeye ulaşmış kurumsal yazılımlara otomatik olarak güvenir. Optima **%100 açık kaynaklı, bağımsız ve ücretsiz** bir proje olduğu için bu sertifikayı içermez. Uyarı, dosyada zararlı kod tespit edildiği anlamına **gelmez**; sadece dosyanın yeni ve imzasız olduğunu bildirir.

### Sonuç — Uyarıyı nasıl geçip güvenle kurarsınız?
1. Önce aşağıdaki **SHA-256** ve **VirusTotal** doğrulamasını kontrol ederek dosyanın orijinalliğinden emin olun.
2. SmartScreen penceresinde **Ek bilgi** *(More info)* bağlantısına tıklayın.
3. Açılan ekranda **Yine de çalıştır** *(Run anyway)* butonuna tıklayın ve **Optima Kurulum Sihirbazı** adımlarını takip edin.

---

## Güvenlik Doğrulaması (SHA-256 & VirusTotal)

PowerShell üzerinden indirdiğiniz dosyanın özetini doğrulayabilirsiniz:

```powershell
Get-FileHash Optima-Setup.exe -Algorithm SHA256
```

### Güncel `v1.0.0` Dosya Özetleri & VirusTotal Sorgulama

| Dosya | Boyut | SHA-256 | VirusTotal |
| --- | --- | --- | --- |
| `Optima-Setup.exe` | 10.87 MB | `208EAF52EB2D1F7F36AED7825F17C1D24F88DD2EB6B39BCCB126C9A275D42EC5` | [Hash ile Sorgula](https://www.virustotal.com/gui/file/208EAF52EB2D1F7F36AED7825F17C1D24F88DD2EB6B39BCCB126C9A275D42EC5) |
| `Optima-Update.exe` | 2.53 MB | `4274596DA76B0BA2D48A0F61CF101697980C1DE3DBAB5BA9908B2E82099744BE` | [Hash ile Sorgula](https://www.virustotal.com/gui/file/4274596DA76B0BA2D48A0F61CF101697980C1DE3DBAB5BA9908B2E82099744BE) |
| `Optima.exe` | 10.69 MB | `4888A617F66494F800CB6C67F90ADF7BB2C90E04F240DEF463CB157DDF8F44A3` | [Hash ile Sorgula](https://www.virustotal.com/gui/file/4888A617F66494F800CB6C67F90ADF7BB2C90E04F240DEF463CB157DDF8F44A3) |

---

## Release Akışı

- **Latest Release (`v1.0.0`):** Son kullanıcıların indirmesi gereken özel kurulum sihirbazı `Optima-Setup.exe`.
- **Pre-release (`v1.0.0-update`):** `Optima-Setup.exe` ve uygulama içi güncelleyicinin otomatik indirdiği sessiz NSIS kurulum paketi `Optima-Update.exe` (ve bağımsız `Optima.exe`).

---

## Kendi Veritabanını Kurma (Self-Hosting)

1. [supabase/schema.sql](./supabase/schema.sql) dosyasını Supabase SQL Editor veya CLI üzerinden uygulayın (`app_updates`, `telemetry`, `missing_hardware` tabloları, RLS politikaları ve `report_missing_hardware` / `submit_telemetry` RPC fonksiyonları).
2. Proje kökünde ve `custom-setup/` içinde `.env.example` dosyasını `.env` olarak kopyalayıp kendi Supabase bilgilerinizi girin.

---

## English Summary

**Optima** is a lightweight, open-source Windows system analysis tool built with **Tauri v2 (Rust + React + TypeScript + Tailwind CSS)**.

- **Download:** [Optima-Setup.exe (Latest Release)](https://github.com/Nochexs/Optima/releases/latest/download/Optima-Setup.exe)
- **SmartScreen Notice:** Because Optima is an independent, unsigned open-source binary, Windows may display *"Windows protected your PC"*. Verify the SHA-256 hash above, then click **More info → Run anyway**.
- **Verify SHA-256:** `Get-FileHash Optima-Setup.exe -Algorithm SHA256`
- **Release Flow:** `Latest` ships `Optima-Setup.exe`; pre-releases (`vX.Y.Z-update`) ship `Optima-Update.exe` used by both the setup wizard and in-app updater.
- **Database Setup:** Apply [supabase/schema.sql](./supabase/schema.sql) and copy `.env.example` → `.env`.

## Lisans / License

MIT
