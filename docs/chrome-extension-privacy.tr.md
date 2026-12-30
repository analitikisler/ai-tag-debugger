# ai tag debugger Chrome eklentisi: gizlilik politikası

[English](chrome-extension-privacy.md)

Son güncelleme: 29 Aralık 2026. Yayımlayan: [ai-tag-debugger](https://github.com/analitikisler/ai-tag-debugger) projesinin sahibi Analitik İşler.

ai tag debugger Chrome eklentisi, bir site gezilirken o sitenin analitik ve reklam izlemesini kaydeder ve kontrol eder. Aşağıda anlatıldığı gibi siz bir yere göndermedikçe kaydedilen her şey tarayıcıda kalır. Eklentinin hesabı, kendi analitiği ya da veri gönderdiği bir sunucusu yoktur.

## Neyi, ne zaman okur

Yalnızca kayıt sürerken ve yalnızca kaydedilen sekmede:

- Sayfanın analitik ve reklam platformlarına (GA4, Google Ads, Meta, TikTok ve diğerleri) gönderdiği **izleme istekleri**: adresleri, içerikleri, başarılı olup olmadıkları ve olmadıysa nedeni (bir reklam engelleyici ya da sitenin kendi güvenlik politikası).
- **Sayfanın dataLayer'ı** (sitenin etiketlerine ilettiği mesajlar) ve **Google etiketinin onay durumu**.
- **Sayfanın adresi ve başlığı**, üzerinde çalışan etiket container'ları.
- **Sitenin çerezlerinin adları.** Bir çerezin değeri saklanmaz; yalnızca değişip değişmediği anlaşılsın diye değerinin kısa, tek yönlü bir özeti (hash) tutulur. Tek istisna, `_ga` çerezindeki GA4 istemci kimliğidir: her GA4 isteğinde de bulunan bu kimlik, aynı kalıp kalmadığını kontrol etmek için saklanır.

Kaydedilen sekme dışında okunan tek şey: açık sekmelerin adresleri. Bunlara yalnızca bir Tag Manager önizleme sekmesini (`/gtm/debug?id=GTM-…` ile biten bir adres) fark edip panelde bağlanmayı önermek için bakılır. Yalnızca bu önizleme bağlantıları saklanır; diğer adresler saklanmaz.

Kaydedilmeyen sayfaların içeriği, formlara yazılanlar, parolalar ve tarama geçmişi okunmaz.

## Nerede saklanır

Tarayıcının kendi depolama alanında (IndexedDB ve `chrome.storage`), bilgisayarın üzerinde:

- Her sitenin son 20 kaydı.
- Ayarlar: dil, tema, her site için test edilen platformlar ve yüklenen ölçüm planı ile Tag Manager container'ı. Container her kayıtla birlikte de saklanır; dışa aktarılan `capture.json` içinde yer almaz, `report.html` ise bulgularda etiketlerinin adını yazar.
- Bağlanmayı seçtiğiniz sunucu container'ı (aşağıda): adresi ve yönetici anahtarı ya da önizleme bağlantısı.
- Bağlanmayı seçtiğiniz yapay zekâ hizmeti (aşağıda): adı, model ve API anahtarınız. Anahtar hiçbir kayda ya da dışa aktarıma girmez. **Anahtarı kaldır** onu siler. Hizmetin yazdığı açıklamalar kendi kaydıyla birlikte saklanır.

Bir HAR dosyası açılırsa eklenti onu tarayıcıda okur ve yalnızca sayfa adreslerini ve izleme isteklerini saklar; çerezleri, başlıkları ve yanıtları saklamaz.

Hiçbir şey Google hesabıyla eşitlenmez. Bir kaydı kaldırmak (Baştan başla ya da Geçmiş) veya eklentiyi kaldırmak onu siler.

## Tarayıcıdan ne çıkar

Bize ya da başka birine hiçbir şey gönderilmez. İstisnalar, her biri sizin başlattığınız şunlardır:

- **Bağladığınız bir sunucu container'ı.** Bir ai tagging server bağlanırsa eklenti, girilen yönetici anahtarıyla o sunucunun kayıt listesini okur ve yalnızca sekmenin gönderdiği isteklerin kayıtlarını saklar. Google'ın sunucu tarafı GTM'i bağlanırsa, girilen ya da Tag Manager'ın açtığı önizleme bağlantısıyla o container'ın önizlemesini açar; bu, o sunucunun alan adına kısa ömürlü üç önizleme çerezi (`gtm_auth`, `gtm_debug`, `gtm_preview`) yazar. Bu çerezler kayıt durunca silinir. Anahtar ve bağlantı yalnızca o sunucuya gönderilir.
- **Okunması istenen yayındaki container.** "GTM-… container'ını siteden oku" düğmesine basılırsa eklenti, sayfanın kendi yüklediği Tag Manager betiğini aynı adresten (Google'ın ya da sitenin kendi adresi) çerezsiz indirir ve o sitenin her kaydı başladığında yeniden indirir. Betik metin olarak okunur, asla çalıştırılmaz. Bunu durdurmak için container kurulumdan kaldırılabilir.
- **Bağladığınız bir yapay zekâ hizmeti.** Claude (Anthropic), OpenAI ya da Gemini (Google) için kendi API anahtarınızı girene kadar kapalıdır. **Yapay zekâ ile açıkla** düğmesine her basışta eklenti; o kaydın bulgularını, adım adlarını, sayfa adreslerini, parametreleriyle izleme isteklerini, betik hatalarını ve ölçüm planını bir özet, nedenler ve çözümler yazması için doğrudan tarayıcıdan o hizmete gönderir. Tag Manager container'ı yüklendiyse bulgular etiketlerinin adını içerir; container'ın kendisi gönderilmez. E-posta adresleri, telefon numaraları ve kullanıcı kimlikleri, dışa aktarımlarda olduğu gibi önce maskelenir. Platformların bir tarayıcıya, tıklamaya ya da siparişe verdiği kimlikler (GA4 istemci kimliği gibi) ve maskelemenin tanımadığı kişisel veriler (örneğin bir arama terimindeki ad) maskelenmez. Hizmet bu verileri kendi koşullarına ve sizinle olan sözleşmesine göre işler. Anahtar yalnızca o hizmete gönderilir. Yapay zekâ ayarları, kayıtlı bir anahtarla açıldığında ya da **Modelleri yükle** düğmesine basıldığında, hangi modellerin seçilebileceğini de bu anahtarla hizmete sorar; bu istekle kayda dair hiçbir şey gitmez.
- **Dışa aktarımlar.** "report.html", "capture.json", "timeline.csv" ve HAR dosyası, bilgisayara indirilen dosyalardır. İçlerindeki e-posta adresleri, telefon numaraları ve kullanıcı kimlikleri maskelenir.
- **Sitenin kendi izlemesi.** Site gezilirken sitenin gönderdiği izleme istekleri, her ziyarette olduğu gibi sitenin analitik ve reklam hesaplarına ulaşır. Aşağıdaki seçeneklerden biri işaretlenmedikçe eklenti bunları göndermez ya da değiştirmez. "Test isteklerini gerçek hesaplara gönderme" işaretlenirse kayıt durana kadar bunları tarayıcıda yanıtlar; istekler gönderilmez. "GA4 isteklerini DebugView'da göster" işaretlenirse sekmenin Google Analytics'e gönderdiği isteklere iki hata ayıklama işareti (`_dbg` ve `ep.debug_mode`) ekler. "Seçilmeyen platformları engelle" işaretlenirse o platformların isteklerini bu sekmede durdurur. "Global Privacy Control açık gez" işaretlenirse sekmenin isteklerine `Sec-GPC` başlığını ekler ve sitenin sayfalarında aynı anlamdaki özelliği ayarlar; böylece siteye ve sitenin istek gönderdiği herkese, ziyaretçinin verisinin satılmasını ve paylaşılmasını istemediği bildirilir.

## Bir sitenin verilerini temizlemek

Kayda başlarken "Önce bu sitenin çerezlerini temizle" işaretlenirse ya da baştan başlarken çerezleri temizlemek seçilirse, eklenti o sitenin tarayıcıdaki çerezlerini ve site depolamasını siler; böylece site ilk kez gelen bir ziyaretçi gibi test edilebilir. Bunu yalnızca istendiğinde yapar.

## İzinler ve nedenleri

| İzin | Neden |
| --- | --- |
| Site erişimi (`http://*/*`, `https://*/*`) | Kaydedilmek üzere seçilen sitenin, hangi site olursa olsun, izleme isteklerini ve dataLayer'ını görmek için. Ayrıca bağladığınız sunucu container'ına ya da yapay zekâ hizmetine ulaşmak için. |
| `webRequest` | Kaydedilen sekmenin gönderdiği her izleme isteğini ve yanıtını görmek için. |
| `webNavigation` | Kaydedilen sekme bir sayfa yüklediğinde ya da rota değiştirdiğinde yeni bir adım başlatmak için. |
| `scripting` | Kaydedilen sayfadaki dataLayer'ı, onay durumunu (IAB banner'ında izin verilen amaçlar ve reklam sağlayıcıları dahil, onay dizesi hariç) ve container'ları okumak, işaretlendiğinde Global Privacy Control özelliğini ayarlamak için. |
| `cookies` | Onayı kontrol etmek üzere kaydedilen sitenin çerezlerini adlarıyla listelemek; sunucu tarafı GTM önizleme çerezlerini yazıp silmek için. |
| `browsingData` | Bir sitenin çerezlerini ve depolamasını, yalnızca istendiğinde temizlemek için. |
| `declarativeNetRequestWithHostAccess` | Yalnızca kayıt durana kadar ve yalnızca ilgili seçenek işaretlendiğinde: kaydedilen sekmenin izleme isteklerini göndermek yerine tarayıcıda yanıtlamak, GA4 isteklerini DebugView için işaretlemek, seçilmeyen platformları engellemek ya da Global Privacy Control başlığını eklemek için. |
| `tabs` | Kaydedilen sekmeyi ve açılan bir Tag Manager önizleme sekmesini bulup panelde bağlanmayı önermek için. |
| `sidePanel` | Eklentiyi Chrome'un yan panelinde göstermek için. |
| `storage`, `unlimitedStorage` | Kayıtları ve girilen anahtarlar dahil ayarları tarayıcıda saklamak için. |
| `favicon` | Geçmiş listesinde sitenin simgesini göstermek için. |

## Sınırlı kullanım

Bu izinlerle elde edilen bilgilerin kullanımı, Sınırlı Kullanım (Limited Use) koşulları dahil [Chrome Web Mağazası Kullanıcı Verileri Politikası](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)'na uygundur. Veriler yalnızca kaydedilen sitenin izlemesini göstermek ve istendiğinde bağlanan yapay zekâ hizmetine açıklatmak için kullanılır; satılmaz, reklam için kullanılmaz, kredi değerlendirmesinde kullanılmaz ve insanlar tarafından okunmaz.

## Değişiklikler ve iletişim

Bu politikadaki değişiklikler bu dosyada yapılır ve geçmişi depoda herkese açıktır. Sorular için [github.com/analitikisler/ai-tag-debugger/issues](https://github.com/analitikisler/ai-tag-debugger/issues) adresinde bir konu (issue) açılabilir.
