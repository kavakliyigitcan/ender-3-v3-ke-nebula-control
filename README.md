<a id="turkce"></a>

# Nebula Control · Ender-3 V3 KE

**Türkçe** · [English ↓](#english)

Creality Ender-3 V3 KE (F005) için bağımsız, Türkçe ve İngilizce arayüzlü bir yerel ağ paneli. Baskıyı tarayıcıdan takip edebilir, G-code dosyalarını üç boyutlu inceleyebilir ve yazıcının dosyalarını yönetebilirsiniz.

[Manuel kurulum](#manual) · [AI Agent ile kurulum](#agent) · [Yazıcıya kurulum](#device) · [Geri dönüş](#restore) · [Lisans](LICENSE)

[![Canlı 3D Baskı Takibi Demosu (30 FPS MP4) — İzlemek için tıklayın](docs/live-print-demo-poster.png)](https://github.com/kavakliyigitcan/ender-3-v3-ke-nebula-control/releases/download/v1.2.0/live-print-demo.mp4)

*30 FPS canlı 3D baskı takibi kaydı (`2 cm` mavi taze ekstrüzyon izi, hayalet üst gövde ve `~10–15 ms` Hibrit `1+2` senkronizasyon). Videoyu izlemek için görsele tıklayın ([doğrudan MP4](docs/live-print-demo.mp4)).*

![Nebula Control Türkçe panelinde baskı tablası, sıcaklıklar, tabla ölçümleri ve hareket kontrolleri](docs/panel-tr.png)

*Beklemedeki Ender-3 V3 KE’nin kendi web paneli. Kamera bağlı değildi. Cihaz adı, yerel IP ve son dosya adları gizlendi.*

<details>
<summary>İngilizce görünümü açın</summary>

![Nebula Control · İngilizce](docs/panel-en.png)

</details>

| Kullanım | Gerekenler | Yazıcıda değişiklik |
|---|---|---|
| Bilgisayardan açma | Python 3 ve güncel tarayıcı | Yok |
| AI Agent ile kurulum | Terminale erişebilen bir kodlama ajanı | Varsayılan olarak yok |
| Yazıcı IP’sinden kalıcı kullanım | Git, Bash, SSH ve uyumlu Nebula Pad | Web paneli değiştirilir |

İlk denemede bilgisayardan açmanızı öneririz. **Panel gerçek yazıcı komutları gönderebilir.** Yalnızca güvendiğiniz yerel ağda kullanın. HTTP ve WebSocket portlarını internete açmayın.

<a id="manual"></a>
## 1. Manuel kurulum

### Dosyaları indirin

[ZIP dosyasını indirin](https://github.com/kavakliyigitcan/ender-3-v3-ke-nebula-control/archive/refs/heads/main.zip), arşivi açın ve `index.html` bulunan klasörde terminal başlatın. Git kullanıyorsanız aynı klasörü şu komutlarla edinebilirsiniz.

```sh
git clone https://github.com/kavakliyigitcan/ender-3-v3-ke-nebula-control.git
cd ender-3-v3-ke-nebula-control
```

### Yerel sunucuyu başlatın

Windows PowerShell için aşağıdaki komutu çalıştırın. `py` komutu yoksa `python` kullanın.

```powershell
py -3 -m http.server 8080 --bind 127.0.0.1
```

macOS ve Linux için aşağıdaki komutu kullanın.

```sh
python3 -m http.server 8080 --bind 127.0.0.1
```

### Yazıcıya bağlanın

1. Bilgisayarı ve yazıcıyı aynı yerel ağa bağlayın. Yazıcının ağ ayarlarından IP adresini öğrenin.
2. Terminal açıkken [http://127.0.0.1:8080/](http://127.0.0.1:8080/) adresini açın. `index.html` dosyasını doğrudan açmak tarayıcının G-code Worker dosyasını yüklemesini engelleyebilir.
3. **Ayarlar → Yazıcı IP** alanına yalnızca cihazın IP adresini girip kaydedin. İlk açılışta adres tanımlanana kadar bağlantı kurulmaması normaldir.
4. Bağlantı göstergesini, sıcaklıkları ve baskı durumunu cihaz ekranıyla karşılaştırın. Dosyalar bölümünde mevcut bir modelin **3D** önizlemesini açın. Test için baskı başlatmanız gerekmez.
5. İsterseniz Ayarlar bölümünden kamera akış adresini ekleyin. Kamera olmadan da panel çalışır.

Yerel sunucuyu kapatmak için terminalde **Ctrl+C** kullanın. Tekrar açmak için aynı klasörde sunucu komutunu çalıştırın. Bu yöntem yazıcının kendi web sayfasını değiştirmez.

<a id="agent"></a>
## 2. AI Agent ile kurulum

Terminal ve dosya erişimi olan bir ajana aşağıdaki metni yapıştırın. Yazıcı adresini bilmiyorsanız alanı boş bırakın. SSH parolası, özel anahtar veya GitHub erişim belirteci paylaşmayın.

```text
https://github.com/kavakliyigitcan/ender-3-v3-ke-nebula-control projesini bilgisayarıma kur.
Mod: Yerel bilgisayar
Yazıcı IP: <buraya yerel yazıcı IP adresini yaz>

1. İşletim sistemimi, mevcut proje klasörünü, Git ve Python 3 kurulumunu kontrol et.
   Depo yoksa klonla veya GitHub ZIP arşivini yeni bir klasöre çıkar.
   Mevcut çalışmalarımı silme, üzerine yazma veya yükleme.
2. README.md, LICENSE ve NOTICE dosyalarını oku. Çalıştıracağın betikleri incele.
   Node.js varsa node tests/run.cjs çalıştır ve başarısız testleri raporla.
3. index.html bulunan klasörde Python HTTP sunucusunu yalnızca 127.0.0.1
   üzerinde başlat. 8080 doluysa boş bir port seç. Mevcut işlemleri durdurma.
4. Ana sayfa, js/app.js ve workers/gcode-worker.js için HTTP 200 doğrula.
   Tarayıcı erişimin varsa paneli aç ve verdiğim IP adresini Ayarlar'a gir.
   IP eksikse tahmin etme. Ağ taraması yapma.
5. Yalnızca durum, sıcaklık, dosya listesi ve 3D önizlemeyi kontrol et.
   Baskı başlatma, hareket, ısıtma, kalibrasyon, silme veya yeniden başlatma
   komutu gönderme. SSH ile bağlanma veya cihaz dosyalarını değiştirme.
6. Panel adresini, kurulum klasörünü, test sonuçlarını, doğrulayamadığın
   adımları ve sunucuyu kapatma/yeniden açma yöntemini bildir.
```

**Ajanla kalıcı kurulum** için önce yerel paneli doğrulayın. Ardından ayrı bir görev olarak aşağıdaki metni kullanın.

```text
Bu kez Nebula Control'ü kendi Ender-3 V3 KE yazıcımın web paneline kur.
Hedef: <yazıcı IP adresi veya önceden doğrulanmış SSH bağlantı adı>
README'deki cihaz kurulumu ve geri dönüş bölümünü izle.
Önce cihazın kimliğini, firmware sürümünü, beklemede olduğunu, dizin düzenini,
boş alanı ve SSH sunucu anahtarını doğrula. Parola veya anahtarı sohbete alma.
Mevcut arayüzün bağımsız yedeğini al, arşivi kontrol et ve yolunu bildir.
Aktif veya duraklatılmış baskı, doğrulanamayan cihaz, eksik yedek ya da
uyumsuz dosya düzeni varsa kurulumu durdur. Betikleri incele, geçici paketi
doğrula ve geçişten hemen önce cihazın hâlâ beklemede olduğunu kontrol et.
Yalnızca web panelini değiştir. Firmware, Klipper, kamera, telemetri servisi
ve baskı dosyalarına dokunma. Yeniden başlatma veya baskı komutu gönderme.
Kurulumdan sonra HTTP dosyalarını paketle karşılaştır. WebSocket bağlantısı
ve 3D önizlemeyi sınayıp sonuçları ve geri dönüş yöntemini raporla.
```

<a id="device"></a>
## 3. Yazıcıya kalıcı kurulum

Bu bölüm yalnızca paneli doğrudan yazıcı IP’sinden açmak isteyenler içindir. Referans cihaz **Ender-3 V3 KE F005 / 1.1.0.17**. Başka bir yazıcıda veya özel dosya düzeninde aynı yolları varsaymayın.

Komutları **Git Bash**, Linux veya macOS üzerinde, Git ile klonlanan depo kökünde ve aynı terminal oturumunda çalıştırın. Windows PowerShell 5.1 ikili arşiv yönlendirmelerini değiştirebilir. Aşağıdaki arşiv komutları için Bash kullanın. Herhangi bir adım hata verirse ilerlemeyin.

### Ön kontrol ve bağımsız yedek

Yazıcının **beklemede** olduğunu cihaz ekranından kontrol edin. Aktif veya duraklatılmış baskı sırasında kurmayın. SSH erişimi önceden yapılandırılmış olmalıdır. Sunucu anahtarını güvenilir bir kayıtla doğrulayın.

```bash
read -r -p "SSH hedefi (kullanıcı@IP veya kayıtlı ad): " TARGET
ssh "$TARGET" 'ls -la /usr/share/frontend && df -k /usr/share/frontend /usr/data /tmp'
git status --short
git rev-parse HEAD
```

Betik, mevcut Creality yedeğini veya ilk kurulumda orijinal `index.html` ve `static/` dizinini bekler. Depoda yerel değişiklikler varsa aşağıdaki `git archive` komutu bunları içermez. Devam etmeden önce kurulacak sürümü kontrol edin.

```bash
BACKUP="../nebula-frontend-$(date +%Y%m%d-%H%M%S).tar.gz"
ssh "$TARGET" 'cd /usr/share/frontend || exit 1
set -- index.html
for f in static favicon.ico mylogo.png assets css js vendor workers; do
  if [ -e "$f" ]; then set -- "$@" "$f"; fi
done
tar -czf - "$@"' > "$BACKUP" && tar -tzf "$BACKUP"
```

Listede `index.html` ile mevcut temanın dosyalarını kontrol edin. Arşiv bilgisayarınızda kalır. Baskı dosyalarını içeren `downloads/` bu yedeğe dahil edilmez.

### Paketi aktarın ve kontrol edin

```bash
STAGE="/tmp/nebula-stage-$(date +%s)"
set -o pipefail
git archive --format=tar HEAD index.html assets css js vendor workers deploy |
  ssh "$TARGET" "mkdir -m 700 '$STAGE' && cd '$STAGE' && tar -xf -"
ssh "$TARGET" "cd '$STAGE' && ls -l index.html assets css js vendor workers deploy"
```

Yazıcının hâlâ beklemede olduğunu tekrar doğrulayın. Aşağıdaki komut web arayüzünü değiştirir.

```bash
ssh "$TARGET" "sh '$STAGE/deploy/backup_and_deploy.sh' '$STAGE'"
```

`Frontend switch complete` mesajını kontrol edin. Tarayıcıda yazıcının HTTP adresini açın, **Ctrl+F5** ile yenileyin ve bağlantı ile 3D önizlemeyi tekrar sınayın. Geçici dizin yeniden başlatmada kaybolabilir. Geri dönüş için Git kopyasını ve bağımsız yedeği saklayın.

<a id="restore"></a>
### Orijinal Creality paneline dönüş

[rollback.sh](deploy/rollback.sh) cihazdaki `/usr/data/nebula_stock_frontend_backup` dizinini doğrular ve fabrika web panelini geri yükler. Bu işlem bilgisayarınızdaki bağımsız arşivi veya önceki özel paneli otomatik olarak yüklemez. Yazıcı beklemedeyken aynı Bash oturumunda çalıştırın. Yeni oturumdaysanız önce `TARGET` değerini tekrar tanımlayın.

```bash
ssh "$TARGET" 'sh -s' < deploy/rollback.sh
```

Yedek doğrulaması başarısız olursa veya `.nebula-switch` dizini bulunursa kontrolü atlamayın. Yedekleri ve geçiş dizinini koruyun. Güç kesintisinde otomatik kurtarma garanti edilmez.

## Sorun giderme

| Belirti | Kontrol |
|---|---|
| Yerel sayfa açılmıyor | Terminalde sunucunun açık olduğunu kontrol edin. 8080 doluysa komutta ve URL'de 8081 kullanın. |
| Panel açılıyor, cihaz çevrimdışı | Ayarlar'daki adresi ve aynı ağda olduğunuzu doğrulayın. Panel HTTP ve WebSocket 9999 kullanır. |
| 3D model görünmüyor | Sayfayı HTTP üzerinden açın. Tarayıcıda WebGL desteğini ve Worker dosyasının yüklenmesini kontrol edin. |
| Kamera boş | Kamera adresini ve akışın tarayıcıda açıldığını doğrulayın. |
| Eski sürüm görünüyor | Ctrl+F5 veya macOS'ta Cmd+Shift+R ile yenileyin. |

## Baskı takibi

- **Hibrit 1+2 Gerçek Zamanlı Takip:** [deploy/nebula_live_pos.py](deploy/nebula_live_pos.py) ve [deploy/S99nebula_live_pos](deploy/S99nebula_live_pos) kurulduğunda Klipper `motion_report/dump_trapq` (`toolhead` + `extruder`) ve `virtual_sdcard.file_position` üzerinden `:9998` portundan salt-okunur hibrit akış sağlanır:
  - Masaüstü monitörlerde (60 / 144 / 240 Hz) ham `trapq` hareket denklemleri her ekran karesinde (`requestAnimationFrame`) değerlendirilir.
  - Tablet, telefon ve Performans Modunda aynı akış içindeki hafif `~15 ms` hazır koordinat paketleri kullanılır (tarayıcı kapalıyken %0 CPU; `:9998` kurulu değilse panel sessizce stok `:9999` akışına düşer).
- **Bayt Ofset Kilidi & Öz-Düzeltme:** G-code Worker her segmentin UTF-8 bayt konumunu (`segFilePos`) hesaplar. Klipper `file_position` üst sınırı ve gerçek `extruder` hareket kapısı sayesinde boşta (`G0`) geçişlerde erken katman boyanması önlenir; başka tarayıcı sekmesinden veya Windows programından geri dönüldüğünde aradaki katmanlar anında yakalanır.
- **Son 2 cm Mavi İz & Hayalet Gövde:** **Ayarlar → Son 2 cm Basılan İzi Mavi Vurgula** seçeneği açıldığında nozülün hemen arkasındaki gerçek `20.0 mm` taze ekstrüzyon mavi renkte vurgulanır. Sol 3D araç çubuğundaki **Hayalet** düğmesiyle basılmamış üst gövdeyi tek tıkla gizleyip aktif katmandaki iç dolguyu engelsiz izleyebilirsiniz.
- **Paket** ardışık konum mesajları arasındaki süreyi, **Çizim** ise mesajın işlenmesinden WebGL çizim çağrısının dönüşüne kadar geçen süreyi gösterir.
- G-code ayrıştırma bir Web Worker içinde yapılır. Büyük modellerde bellek bütçesini korumak için bazı çizgiler atlanabilir. Önizleme, basılan plastiğin tahmini bir gösterimidir.
- Sıcaklık grafikleri, tabla ölçümleri, dosya yönetimi ve isteğe bağlı kamera görünümü aynı paneldedir.

Referans cihaz Ender-3 V3 KE F005, firmware 1.1.0.17. Diğer model ve sürümlerin uyumluluğu doğrulanmadı. Bu proje Creality tarafından yayımlanmamıştır. Üretici firmware'i, gerçek baskı kayıtları ve cihaz yedekleri depoya dahil değildir.

## Testler

Node.js ile ek paket kurmadan çalıştırın.

```sh
node tests/run.cjs
```

Testler taklit bağlantı, grafik bileşenleri ve sentetik G-code verileri kullanır. Gerçek yazıcıya bağlanmaz. Donanım davranışını ve fiziksel senkronizasyonu ayrıca doğrulayın.

## Lisans

Bu projenin özgün kodu, belgeleri ve çizimi [PolyForm Noncommercial 1.0.0](LICENSE) kapsamındadır. Kişisel ve ticari olmayan kullanım, değişiklik ve paylaşım lisans koşullarına tabidir. Lisansın açıkça izin verdiği kullanımlar dışında ticari kullanım için hak sahibinden ayrı izin alınmalıdır. Lisans belirli eğitim, kamu, araştırma ve yardım kuruluşlarına özel izinler tanır. Dağıtımda lisans metnini veya bağlantısını ve gerekli bildirimleri koruyun.

Commercial use of the original project requires separate permission unless expressly permitted by the [license](LICENSE). For permission requests, contact [@kavakliyigitcan](https://github.com/kavakliyigitcan).

Three.js r147, kendi [MIT lisansı](THREE-LICENSE.txt) kapsamında dağıtılır. Projenin ticari kullanım kısıtlaması Three.js'in bağımsız kullanımını değiştirmez.

---

<a id="english"></a>

# Nebula Control · Ender-3 V3 KE

[Türkçe ↑](#turkce) · **English**

An independent local network dashboard for the Creality Ender-3 V3 KE (F005), with Turkish and English interfaces. Monitor prints in your browser, preview G-code files in 3D, and manage files on your printer.

[Manual setup](#en-manual) · [AI agent setup](#en-agent) · [Install on the printer](#en-device) · [Restore](#en-restore) · [License](LICENSE)

[![Live 3D Print Tracking Demo (30 FPS MP4) — Click to watch](docs/live-print-demo-poster.png)](https://github.com/kavakliyigitcan/ender-3-v3-ke-nebula-control/releases/download/v1.2.0/live-print-demo.mp4)

*30 FPS live 3D print tracking recording (`2 cm` blue fresh-extrusion trail, translucent ghost shell, and `~10–15 ms` Hybrid `1+2` sync). Click the image to play ([direct MP4](docs/live-print-demo.mp4)).*

![Nebula Control in English showing the build plate, temperatures, bed mesh and motion controls](docs/panel-en.png)

*The English interface on an idle Ender-3 V3 KE. The camera was disconnected. Device name, local IP and recent filenames are blurred.*

<details>
<summary>View the Turkish interface</summary>

![Nebula Control · Turkish](docs/panel-tr.png)

</details>

| How you want to use it | Requirements | Changes to the printer |
|---|---|---|
| Run on your computer | Python 3 and a modern browser | None |
| Set up with an AI agent | A coding agent with terminal access | None by default |
| Serve the panel from the printer’s IP address | Git, Bash, SSH and a compatible Nebula Pad | Replaces the web interface |

For your first trial, we recommend running the panel on your computer. **The panel can send real commands to your printer.** Use it only on a trusted local network. Keep the HTTP and WebSocket ports off the public internet.

<a id="en-manual"></a>
## 1. Manual setup

### Download the files

[Download the ZIP archive](https://github.com/kavakliyigitcan/ender-3-v3-ke-nebula-control/archive/refs/heads/main.zip), extract it, and open a terminal in the folder containing `index.html`. If you use Git, you can get the same files with these commands.

```sh
git clone https://github.com/kavakliyigitcan/ender-3-v3-ke-nebula-control.git
cd ender-3-v3-ke-nebula-control
```

### Start the local server

On Windows, run the following command in PowerShell. If `py` is unavailable, use `python` instead.

```powershell
py -3 -m http.server 8080 --bind 127.0.0.1
```

On macOS and Linux, use the following command.

```sh
python3 -m http.server 8080 --bind 127.0.0.1
```

### Connect to your printer

1. Connect your computer and printer to the same local network. Find the printer’s IP address in its network settings.
2. Leave the terminal open and visit [http://127.0.0.1:8080/](http://127.0.0.1:8080/). Opening `index.html` directly may prevent the browser from loading the G-code worker.
3. Enter just the device IP address under **Settings → Printer IP** and save it. On first launch, the panel stays disconnected until you enter an address.
4. Compare the connection indicator, temperatures and print status with the printer’s display. Open the **3D** preview of an existing model under Files. You can test the preview without starting a print.
5. Optionally, add the camera stream URL under Settings. The panel also works without a camera.

Press **Ctrl+C** in the terminal to stop the local server. To start it again, run the server command from the same folder. This method leaves the printer’s own web page unchanged.

<a id="en-agent"></a>
## 2. AI agent setup

Paste the text below into a coding agent with terminal and file access. If you do not know the printer’s IP address, leave that field blank. Keep SSH passwords, private keys and GitHub access tokens out of the conversation.

```text
Install https://github.com/kavakliyigitcan/ender-3-v3-ke-nebula-control on my computer.
Mode: Local computer
Printer IP: <enter the local printer IP here>

1. Check my operating system, existing project folder, Git and Python 3.
   If the repository is missing, clone it or extract the GitHub ZIP into a new
   folder. Do not delete, overwrite or upload my existing work.
2. Read README.md, LICENSE and NOTICE. Review any scripts before running them.
   If Node.js is available, run node tests/run.cjs and report failing tests.
3. Start a Python HTTP server in the folder containing index.html, bound only
   to 127.0.0.1. Use a free port if 8080 is busy. Do not stop existing processes.
4. Confirm HTTP 200 for the home page, js/app.js and workers/gcode-worker.js.
   If you have browser access, open the panel and enter the IP I supplied in
   Settings. If it is missing, do not guess it or scan the network.
5. Only check status, temperatures, file listing and 3D preview. Do not start
   a print, move or heat the printer, calibrate it, delete files or restart it.
   Do not connect via SSH or modify files on the device.
6. Report the panel URL, installation folder, test results, anything you could
   not verify, and how to stop and restart the server.
```

For **installation on the printer with an agent**, verify the local panel first. Then submit the following as a separate task.

```text
Now install Nebula Control as the web panel on my Ender-3 V3 KE.
Target: <printer IP or previously verified SSH connection alias>
Follow the device installation and restore sections in README.md.
First verify the device identity, firmware version, idle status, directory
layout, free space and SSH host key. Keep passwords and keys out of chat.
Make an independent backup of the current interface, validate the archive
and tell me where it is stored. Stop if a print is active or paused, the
device cannot be verified, the backup is incomplete or the layout differs.
Review the scripts, verify the staged package and confirm the device is
still idle immediately before switching.
Change only the web panel. Leave firmware, Klipper, the camera, telemetry
service and print files untouched. Do not reboot or start a print.
After installation, compare the served HTTP files with the package.
Test the WebSocket connection and 3D preview. Report results and how to restore.
```

<a id="en-device"></a>
## 3. Install on the printer

Use this section only if you want to open the panel directly from the printer’s IP address. The reference device is an **Ender-3 V3 KE F005 running firmware 1.1.0.17**. Other printers or customized installations may use different paths.

Run these commands from the root of your Git clone in the same **Git Bash**, Linux or macOS terminal session. Windows PowerShell 5.1 can alter binary archive data during redirection. Use Bash for the archive commands below. Stop if any step fails.

### Preflight checks and independent backup

Check the device display and confirm that the printer is **idle**. Do not install during an active or paused print. SSH access must already be configured. Verify the server’s host key against a trusted record.

```bash
read -r -p "SSH target (user@IP or configured alias): " TARGET
ssh "$TARGET" 'ls -la /usr/share/frontend && df -k /usr/share/frontend /usr/data /tmp'
git status --short
git rev-parse HEAD
```

The script expects an existing Creality backup or, on first installation, the original `index.html` and `static/` directory. The `git archive` command below excludes uncommitted local changes. Check the version you intend to install before continuing.

```bash
BACKUP="../nebula-frontend-$(date +%Y%m%d-%H%M%S).tar.gz"
ssh "$TARGET" 'cd /usr/share/frontend || exit 1
set -- index.html
for f in static favicon.ico mylogo.png assets css js vendor workers; do
  if [ -e "$f" ]; then set -- "$@" "$f"; fi
done
tar -czf - "$@"' > "$BACKUP" && tar -tzf "$BACKUP"
```

Confirm that the listing contains `index.html` and the current theme’s files. The archive stays on your computer. It excludes the `downloads/` directory containing print files.

### Transfer and check the package

```bash
STAGE="/tmp/nebula-stage-$(date +%s)"
set -o pipefail
git archive --format=tar HEAD index.html assets css js vendor workers deploy |
  ssh "$TARGET" "mkdir -m 700 '$STAGE' && cd '$STAGE' && tar -xf -"
ssh "$TARGET" "cd '$STAGE' && ls -l index.html assets css js vendor workers deploy"
```

Confirm once more that the printer is idle. The following command replaces the web interface.

```bash
ssh "$TARGET" "sh '$STAGE/deploy/backup_and_deploy.sh' '$STAGE'"
```

Check for the message `Frontend switch complete`. Open the printer’s HTTP address in your browser, refresh with **Ctrl+F5**, and test the connection and 3D preview again. The temporary directory may disappear after a restart. Keep your Git clone and independent backup for recovery.

<a id="en-restore"></a>
### Restore the original Creality panel

[rollback.sh](deploy/rollback.sh) verifies the device’s `/usr/data/nebula_stock_frontend_backup` directory and restores the factory web panel. It does not automatically restore the independent archive on your computer or a previous custom panel. Run it in the same Bash session while the printer is idle. In a new session, set `TARGET` again first.

```bash
ssh "$TARGET" 'sh -s' < deploy/rollback.sh
```

If backup verification fails or a `.nebula-switch` directory exists, do not bypass the check. Preserve the backups and the switch directory. Automatic recovery after power loss is not guaranteed.

## Troubleshooting

| Symptom | What to check |
|---|---|
| The local page does not open | Check that the server is running in the terminal. If 8080 is busy, change both the command and URL to use 8081. |
| The panel opens but the printer is offline | Check the address under Settings and confirm both devices are on the same network. The panel uses HTTP and WebSocket port 9999. |
| The 3D model is missing | Open the page over HTTP. Check browser WebGL support and whether the worker file loads. |
| The camera is blank | Check the camera URL and confirm that the stream opens in a browser. |
| An older version appears | Refresh with Ctrl+F5 or Cmd+Shift+R on macOS. |

## Print tracking

- **Hybrid 1+2 Real-Time Kinematic Sync:** Deploying [deploy/nebula_live_pos.py](deploy/nebula_live_pos.py) and [deploy/S99nebula_live_pos](deploy/S99nebula_live_pos) streams read-only Klipper `motion_report/dump_trapq` (`toolhead` + `extruder`) and `virtual_sdcard.file_position` data over port `:9998`:
  - On 60 / 144 / 240 Hz desktop displays, raw `trapq` kinematic polynomials are evaluated directly on every `requestAnimationFrame` tick.
  - On tablets, phones, and in Performance Mode, compact `~15 ms` pre-evaluated coordinates are used seamlessly (0% CPU when no browser is connected; silent fallback to stock `:9999` if `:9998` is absent).
- **Byte-Offset Ceiling & Background-Tab Self-Healing:** The G-code Worker indexes exact UTF-8 byte offsets (`segFilePos`) per segment. Bounding toolpath matching by Klipper's `file_position` and active `extruder` motion prevents premature painting during `G0` travel moves and instantly catches up across completed layers when returning from background tabs or unfocused windows (with TCP write-buffer backpressure protection).
- **Last 2 cm Blue Trail & Ghost Shell:** Enable **Settings → Highlight Last 2 cm Extruded Trail in Blue** to highlight the exact `20.0 mm` of freshly deposited plastic behind the nozzle in blue. Toggle **Ghost Shell** in the left 3D toolbar to hide unprinted upper walls and inspect active-layer infill unobstructed.
- **Packet** shows the interval between successive position messages. **Render** shows the time from processing a message to the return of the WebGL render call.
- A Web Worker parses G-code. The viewer may omit some lines in large models to stay within its memory budget. The preview estimates the deposited material.
- The same panel provides temperature graphs, bed measurements, file management and an optional camera view.

The reference device is an Ender-3 V3 KE F005 running firmware 1.1.0.17. Compatibility with other models and versions has not been verified. Creality did not publish this project. The repository excludes manufacturer firmware, real print logs and device backups.

## Tests

Run with Node.js without installing additional packages.

```sh
node tests/run.cjs
```

The tests use a simulated connection, chart components and synthetic G-code. They do not connect to a real printer. Verify hardware behavior and physical synchronization separately.

## License

The original code, documentation and illustration are licensed under [PolyForm Noncommercial 1.0.0](LICENSE). Personal and noncommercial use, modification and redistribution are subject to the license terms. Commercial use requires separate permission from the rights holder unless expressly permitted by the license. Certain educational, government, research and charitable organizations have specific permissions. When distributing the software, retain the license text or its URL and all required notices.

For permission requests, contact [@kavakliyigitcan](https://github.com/kavakliyigitcan).

Three.js r147 is distributed under its own [MIT license](THREE-LICENSE.txt). This project’s commercial restrictions do not change the terms for independent use of Three.js.
