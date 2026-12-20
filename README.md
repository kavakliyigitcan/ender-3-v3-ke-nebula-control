# Nebula Control

Creality Ender-3 V3 KE (F005) için bağımsız, Türkçe ve İngilizce arayüzlü bir yerel ağ paneli. Baskıyı tarayıcıdan takip edebilir, G-code dosyalarını üç boyutlu inceleyebilir ve yazıcının dosyalarını yönetebilirsiniz.

**[Ticari olmayan kullanım lisansı](LICENSE)** · [Kurulum](#bilgisayarda-çalıştırma) · [Testler](#testler)

## Bilgisayarda çalıştırma

Python 3 kurulu bir bilgisayarda depo klasöründen çalıştırın.

```sh
git clone https://github.com/kavakliyigitcan/nebula-control.git
cd nebula-control
python -m http.server 8080 --bind 127.0.0.1
```

1. [Yerel paneli açın](http://127.0.0.1:8080/). Web Worker için dosyayı HTTP üzerinden açın.
2. Ayarlar bölümünde yazıcının yerel IP adresini girin ve kaydedin. Kamera isteğe bağlıdır.
3. Komut vermeden önce ekrandaki model, sıcaklık ve baskı durumunun doğru yazıcıyla eşleştiğini kontrol edin.

Arayüz WebSocket üzerinden 9999 portuna, dosyalar için yazıcının HTTP sunucusuna bağlanır. Yazıcıya kurulum gerekmez. Panel gerçek hareket, ısıtma ve dosya silme komutları gönderebilir. Güvendiğiniz yerel ağda kullanın. Yazıcının kontrol portlarını internete açmayın.

## Baskı takibi

- Nozzle simgesi son alınan XYZ konumunu gösterir. Katman, Z yüksekliği ve aktif nesne G-code üzerindeki yol eşleştirmesini sınırlar.
- **Paket** ardışık konum mesajları arasındaki süreyi, **Çizim** ise mesajın işlenmesinden WebGL çizim çağrısının dönüşüne kadar geçen süreyi gösterir. Fiziksel nozzle ile ekran arasındaki toplam gecikme ayrıca ölçülmelidir.
- G-code ayrıştırma bir Web Worker içinde yapılır. Büyük modellerde bellek bütçesini korumak için bazı çizgiler atlanabilir. Önizleme, basılan plastiğin tahmini bir gösterimidir.
- Sıcaklık grafikleri, tabla ölçümleri, dosya yönetimi ve isteğe bağlı kamera görünümü aynı paneldedir.

Referans cihaz Ender-3 V3 KE F005, firmware 1.1.0.17. Diğer model ve sürümlerin uyumluluğu doğrulanmadı. Bu proje Creality tarafından yayımlanmamıştır. Üretici firmware'i, gerçek baskı kayıtları ve cihaz yedekleri depoya dahil değildir.

## Testler

Node.js ile ek paket kurmadan çalıştırın.

```sh
node tests/run.cjs
```

Testler taklit bağlantı, grafik bileşenleri ve sentetik G-code verileri kullanır. Gerçek yazıcıya bağlanmaz. Donanım davranışını ve fiziksel senkronizasyonu ayrıca doğrulayın.

## Cihaz betikleri

`deploy/` dizinindeki isteğe bağlı betikler belirli bir Nebula Pad dosya düzenini varsayar. Web arayüzü kurulum ve geri yükleme betikleri cihazdaki dosyaları değiştirir. Kurulumdan önce etkin baskı olmadığını, cihaz sürümünü ve bağımsız yedeği kontrol edin. İndirme dizini kurulum kapsamı dışındadır. Güç kesintisi sırasında otomatik kurtarma garanti edilmez.

## Lisans

Bu projenin özgün kodu, belgeleri ve çizimi [PolyForm Noncommercial 1.0.0](LICENSE) kapsamındadır. Kişisel ve ticari olmayan kullanım, değişiklik ve paylaşım lisans koşullarına tabidir. Lisansın açıkça izin verdiği kullanımlar dışında ticari kullanım için hak sahibinden ayrı izin alınmalıdır. Lisans belirli eğitim, kamu, araştırma ve yardım kuruluşlarına özel izinler tanır. Dağıtımda lisans metnini veya bağlantısını ve gerekli bildirimleri koruyun.

Commercial use of the original project requires separate permission unless expressly permitted by the [license](LICENSE). For permission requests, contact [@kavakliyigitcan](https://github.com/kavakliyigitcan).

Three.js r147, kendi [MIT lisansı](THREE-LICENSE.txt) kapsamında dağıtılır. Projenin ticari kullanım kısıtlaması Three.js'in bağımsız kullanımını değiştirmez.
