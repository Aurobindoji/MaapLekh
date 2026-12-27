# MaapLekh — माप लेख

माप पुस्तिका (MB) में लिखी pipe laying और सड़क मरम्मत को water network की design drawing पर अपने-आप अंकित करने का
offline app — बिछी pipe एक रंग में, सड़क मरम्मत प्रकार के रंग / hatch में; साथ में line-wise प्रगति, RA Bill abstract
और अंकित drawing (DXF / PDF)। Hindi / English दोनों।

*An offline app that marks the pipe laying and road restoration written in a measurement book (MB) on the water network
design drawing, and makes line progress, RA bill abstracts and marked drawings (DXF / PDF). Hindi and English.*

## Download / install (Windows 10 / 11)
[Releases](../../releases) से:
- **MaapLekh_x.y.z_x64-setup.exe** — installer (सिर्फ़ आपके user के लिए install, admin नहीं चाहिए)।
- **MaapLekh-portable-x.y.z.exe** — बिना install, सीधे चलाएँ।

ये files signed नहीं हैं, इसलिए Windows **SmartScreen** "Windows protected your PC" दिखा सकता है: *More info → Run anyway*।
App को Microsoft Edge **WebView2** चाहिए (Windows 10 / 11 में पहले से होता है; न हो तो installer उसे ले आता है)।
Browser में भी चलता है: `index.html` को Chrome / Edge में खोलें।

App में बनी files **Downloads\MaapLekh** में सहेजी जाती हैं (पुरानी file कभी नहीं मिटती — नई "(1)" नाम से)।

## ⚠ ज़रूरी चेतावनियाँ / Important
- App अपने-आप नहीं सहेजता — "Project सहेजें"; बिना सहेजे बंद करने पर app पूछता है। / *The app does not save by itself.*
- MB entries डालने से पहले base lock करें; base बदलने पर MB की जगहें बदल सकती हैं। / *Lock the base before entering MB.*
- PDF drawing का scale जाँचें; अपने-आप जोड़ना हर line पर सही नहीं होता — चेतावनी वाली lines देखें। / *Check scale and warnings.*
- भुगतान से पहले मात्राएँ खुद जाँचें — यह app सहायक है; माप और भुगतान की ज़िम्मेदारी मापने / जाँचने वाले अधिकारी की है।
  / *Check quantities yourself before payment; responsibility stays with the measuring / checking officer.*
- PIN भूलने पर वापस नहीं मिलता; PIN गलती से बदलाव रोकता है, project file हाथ से बदलने वाले को नहीं। / *A forgotten PIN cannot be recovered.*
- सब कुछ इसी कंप्यूटर पर — कोई drawing / MB file internet पर नहीं जाती। (वैकल्पिक ESRI / OSM सैटेलाइट टाइल्स व जगह खोज केवल तभी अनुरोधित होती हैं जब आप Georeferencing स्टूडियो खोलते हैं।) / *No drawing or MB file ever leaves the computer; optional satellite tiles and place search load only when you open the Georeferencing Studio.*

App खुलते ही पूरी guide दिखती है ("मदद / Guide" से कभी भी), और "नमूने से आज़माएँ" एक बनाई हुई drawing (असली जगह नहीं) से
पूरा काम दिखाता है।

## Licence
GPL-3.0 (`LICENSE`)। DXF / PDF पढ़ने वाला हिस्सा WaterLite (MIT) से है — `vendor/waterlite/` (उसका `LICENSE` और `VENDORED.md`), और मूल PDF झलक के लिए pdf.js (Apache-2.0) — `vendor/pdfjs/`।

## Developers
Tests: `node tests/run.js`। Desktop build: Tauri 2 (`src-tauri/`), `npm run build` (Rust + Tauri CLI चाहिए)।

## 1 · Base
1. **Drawing**: DXF या vector PDF (WaterLite का parser, `vendor/waterlite`)। Pipe layers अपने-आप चुनी जाती हैं; scale बदला जा सकता है।
   - **समानांतर सड़क किनारी हटाएँ:** पाइप के दोनों तरफ चलती सड़क की लाइनें network में नहीं आतीं; `PIPE` नाम वाली layers कभी नहीं छेड़ी जातीं।
   - **सड़क से सेंटरलाइन बनाएं:** survey drawing (केवल सड़क किनारी) से बीच की लाइन, सड़क की चौड़ाई और प्रकार; drawing में लिखे GL junctions पर।
2. **Tables (वैकल्पिक)**: Excel (.xlsx), CSV, या Excel से paste। शीर्षक पहचान: Label / Start Node / Stop Node / Length /
   Diameter / Material; junction: Label / X / Y / Elevation (हिंदी शीर्षक भी: लाइन सं, से, तक, लंबाई, व्यास)।
3. **जोड़ना**, इस क्रम में:
   - drawing का pipe label + उसके सिरों के junction labels table के From / To से मिलें → "label";
   - From / To junctions drawing में मिलें (label से या table के X,Y से) → network पर रास्ता → "junctions";
   - केवल label → उसकी line, दिशा जो सिरा पता हो उससे;
   - बाकी → नक्शे पर click करके "हाथ से"।
   केवल drawing हो तो Line No drawing के labels से; बिना label वाली lines को अस्थायी X-नंबर।
4. **जाँच**: table बनाम drawing लंबाई (सहनशीलता %), न जुड़ी lines, दोहरे नंबर, दो lines एक ही हिस्से पर,
   table के X,Y और drawing के label में टकराव, drawing की बची lines। PDF के लिए: table की लंबाइयों से scale का सुझाव।
5. **सहेजें**: Base (.json, network सहित), जाँच रिपोर्ट (CSV), Base lock।

## 2 · माप पुस्तिका (MB)
- ऊपर "2 · माप पुस्तिका (MB)"। Excel template डाउनलोड करें, भरकर डालें, या "+ नई entry" form।
- हर entry: MB No / पृष्ठ / मद, दिनांक, प्रकार (PIPE / ROAD), Line No **या** From Jn + To Jn (कई lines पार),
  chainage से–तक या केवल लंबाई (तब उसी line पर पिछली entry के बाद से), Dia, सड़क का प्रकार + चौड़ाई, RA Bill।
  Line No के साथ From Jn में line का दूसरा सिरा लिखें तो chainage उसी सिरे से।
- जाँच: Line / Jn base में नहीं, रास्ता नहीं, अधिक माप (line लंबाई + सहनशीलता %), दोहरा माप (chainage overlap),
  pipe से पहले / बिना pipe सड़क मरम्मत, Dia अंतर, chainage और लंबाई का मेल, line से बाहर chainage, दोहरा MB संदर्भ।
- सार: Line प्रगति (design / बिछी / शेष / %, सड़क m और m²), RA Bill (Dia-वार m, सड़क प्रकार-वार m और m²), बिल lock।
- नक्शे पर झलक: बिछी pipe हरी, सड़क मरम्मत नारंगी (बगल में), चुनी entry गुलाबी।
- सहेजें: Project (.json: base + entries + बिल lock), Entries + प्रगति + RA Bill (Excel)।

## 3 · अंकित drawing
- "माप पुस्तिका" भाग में "अंकित drawing": किन बिलों की entries, MB संदर्भ / Line-Junction No लिखें या नहीं,
  हर बिल की अलग layer, अक्षर की ऊँचाई, सड़क मरम्मत की pipe से दूरी, PDF कागज़ (A3–A0)।
- **DXF** (R12): layers DESIGN, DESIGN_LABELS, MB_PIPE_LAID (हरा), MB_ROAD_REST (नारंगी, pipe के बगल में),
  MB_WARNING (गुलाबी: दोहरा माप, बिना pipe सड़क, अधिक माप वाली line), MB_LABELS, MB_LEGEND। Coordinates मूल
  drawing के — AutoCAD में designer की drawing पर 0,0 पर Insert / Xref करें।
- **PDF**: एक पन्ना, बाईं ओर नक्शा (drawing की बाकी रेखाएँ हल्की), दाईं ओर शीर्षक, संकेत और सारांश (हिंदी में)।
  यह image वाली PDF है (छपाई के लिए); नापने / बदलने के लिए DXF लें।

## 4 · सड़क मरम्मत, प्रकार-वार
- सड़क मरम्मत pipe के दाईं ओर एक पट्टी (band): चौड़ाई = MB की चौड़ाई, पर कम से कम "पट्टी की कम से कम चौड़ाई"।
- प्रकार अपने-आप पहचाने जाते हैं ("C.C.", "cc road", "सीसी" → CC; "bitumen", "डामर" → BT; "gitti" → WBM;
  "kharanja", "ईंट" → खड़ंजा; interlocking / paver) और RA Bill सार में एक साथ गिने जाते हैं।
- हर प्रकार की अपनी DXF layer (MB_ROAD_CC, _BT, _IL, _WBM, _BRICK, _OTHER), रंग और hatch:
  CC आड़ी रेखाएँ, BT तिरछी, Interlocking जाली, WBM छोटे निशान, खड़ंजा ईंट जैसा। PDF में हल्का भराव + वही hatch,
  संकेत में हर प्रकार का नमूना। "प्रकार-वार" बंद करें तो एक ही MB_ROAD_REST layer (सिर्फ़ पट्टी)।

## 5 · RA Bill पैकेज
- "RA Bill" तालिका में हर बिल के आगे **Abstract** और **Drawing**। बिल क्रम अपने-आप: RA-1, RA-2 … RA-10।
- **Abstract (Excel)**, तीन sheets:
  - Abstract: हर मद (Pipe Dia-वार m, सड़क प्रकार-वार m²) — Design मात्रा, पिछले बिल तक, इस बिल में, अब तक
    (formula), शेष (formula), सड़क की लंबाई;
  - माप विवरण: इस बिल की हर MB entry (MB / पृष्ठ / मद, दिनांक, Line / Jn, chainage, लंबाई, Dia, सड़क, चौड़ाई,
    क्षेत्रफल, जाँच);
  - Lines: इस बिल में छुई lines की अब तक की प्रगति।
- **Drawing (PDF)**: इस बिल का काम चमकीले रंग और MB labels के साथ, पिछले बिलों का काम हल्के रंग में (अलग layers
  MB_PIPE_PREV / MB_ROAD_PREV), दाईं ओर उस बिल का abstract। कागज़ और विकल्प "अंकित drawing" वाले ही।
- गलत (error) entries किसी बिल में नहीं गिनी जातीं।

## बिल lock और 4 अंकों का PIN
- पहली बार कोई बिल lock करने पर 4 अंकों का PIN बनता है (दो बार लिखकर)। Lock किए बिल की entry बदलने, हटाने,
  उसमें नई entry जोड़ने और बिल का lock हटाने के लिए यही PIN लगता है। "PIN बदलें" पुराना PIN माँगता है।
- लगातार 3 गलत PIN के बाद 30 सेकंड रुकना पड़ता है, हर अगली गलती पर दोगुना (अधिकतम 15 मिनट)।
- Project file में PIN नहीं, उसका salt वाला hash (SHA-256) रहता है। PIN भूलने पर वापस नहीं मिलता।
- हर lock, lock हटाना, PIN से बदली / जोड़ी / हटाई entry ("पहले → बाद में") और गलत PIN "PIN / lock का ब्योरा" में
  दर्ज होते हैं, project में सहेजे जाते हैं और Excel export की "PIN-lock ब्योरा" sheet में आते हैं।
- यह गलती से या यूँ ही बदलाव रोकने के लिए है; project की JSON file हाथ से बदलने वाला इसे हटा सकता है।

## 6 · ड्रॉइंग Georeferencing, Google Earth KML और Offline Mobile Field PWA
- **Georeferencing स्टूडियो (सैटेलाइट + ऑफलाइन)**: दो-पैनल विंडो — बाईं ओर CAD ड्रॉइंग और दाईं ओर सैटेलाइट / सड़क नक्शा (ESRI World Imagery, सैटेलाइट + सड़कें, OSM)। 2–3+ जंक्शन क्लिक करके मिलाएँ, पिन खींचकर सुधारें, और लाइव पाइप ओवरले देखें। ऑफलाइन उपयोग के लिए **UTM सीधे**, **Google Maps लिंक / DMS पेस्ट**, **Google Earth KML पिन import** (जंक्शन नंबर से अपने-आप मिलान), और गुणवत्ता चेतावनियाँ (स्केल अंतर / त्रुटि) शामिल हैं।
- **Google Earth KML एक्सपोर्ट**: कैलिब्रेशन के बाद **🌍 Google Earth KML** से `Design Pipe Lines`, `Pipe Laid (MB)`, `Road Restoration (MB)` (पाइप से दाईं ओर offset), `House Connections (HSC)`, `Valves & Site Notes`, `Junctions` और `GCP` पिन एक स्टाइल की गई `.kml` फ़ाइल में बनते हैं।
- **Offline Mobile Field PWA (`mobile/`)**: डेस्कटॉप से `.maaplekh-mobile.json` पैक बनाकर फ़ोन के ब्राउज़र में बिना इंटरनेट चलाएँ ("Add to Home Screen") — लाइव GPS लोकेशन, सबसे पास की पाइप की पहचान, 1-टैप में `PIPE` / `ROAD` / `HSC` / `VALVE` / `NOTE` मार्किंग, कैमरे से कंप्रेस्ड फ़ोटो, ऑफलाइन IndexedDB स्टोरेज, और डेस्कटॉप में वापस सिंक (डुप्लीकेट व लॉक-बिल सुरक्षा के साथ)। `mobile/platform.js` और `mobile/ANDROID.md` के ज़रिए यही कोड सीधे Android APK (Capacitor / Tauri 2 Mobile) में पैक करने के लिए तैयार है।

## Files
- `src/geom.js` — polyline लंबाई, दूरी, chainage, substring (पड़ाव 3 का अंकन इसी पर)
- `src/tables.js` — CSV / TSV / xlsx पढ़ना, शीर्षक पहचान, Label को एक रूप में लाना (P 023 → P-23)
- `src/linker.js` — Base बनाना, हाथ से जोड़ना
- `src/mb.js` — MB entries: पढ़ना, chainage पर रखना, जाँच, प्रगति, RA Bill
- `src/ui_mb.js` — MB और अंकित drawing वाला page भाग
- `src/marks.js` — अंकन: layers, labels, चेतावनी वाले हिस्से, सारांश
- `src/pin.js` — PIN: SHA-256 (salt), जाँच, गलत PIN पर रुकावट
- `src/dxf_out.js`, `src/pdf_out.js`, `src/kml_out.js` — DXF (R12), एक पन्ने की PDF, और Google Earth KML
- `src/geo.js`, `src/field.js`, `src/ui_geo_map.js`, `src/ui_field.js` — GPS कैलिब्रेशन (Helmert / UTM / KML / DMS / Maps लिंक), सैटेलाइट स्टूडियो, Mobile पैक व फ़ील्ड सिंक
- `src/ui.js`, `index.html`, `styles/app.css` — page
- `mobile/`, `scripts/prepare-mobile.js` — Offline Mobile Field PWA (GPS, टच नक्शा, फ़ोटो, IndexedDB, Android-ready ब्रिज)
- `src/i18n.js`, `src/ui_lang.js` — Hindi / English (अनुवाद-कोश; page पर हर text अपने-आप)
- `src/sample.js` — "नमूने से आज़माएँ" की बनाई हुई drawing और entries
- `src-tauri/`, `scripts/prepare-web.js` — Windows desktop app (Tauri 2): Downloads\MaapLekh में सहेजना, बंद करते समय पूछना
- `vendor/waterlite/` — WaterLite (MIT) के DXF / PDF parser, एक fix के साथ (VENDORED.md)
- `samples/` — छोटी नमूना drawing (DXF, PDF) और tables (xlsx)
