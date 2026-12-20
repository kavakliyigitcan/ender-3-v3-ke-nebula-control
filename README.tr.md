# Nebula Control · Ender-3 V3 KE

**Türkçe** · [English](README.md#english)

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
