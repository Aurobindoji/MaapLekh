/**
 * MaapLekh — Hindi / English. The app is written in Hindi; in English mode every Hindi text is looked up here:
 * whole sentences first, then sentence templates with {1}, {2} … for the values, then parts split at separators,
 * then known phrases. ML.I18n.t(text) translates; ML.I18n.lang() is 'hi' or 'en'.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ML = root.ML || {};
  root.ML.I18n = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---- whole texts ----
  const EXACT = {
    'MaapLekh — माप लेख': 'MaapLekh — MB marking', 'माप लेख': 'MB marking',
    'MaapLekh — माप लेख: कैसे इस्तेमाल करें': 'MaapLekh — how to use',
    '2 · माप पुस्तिका (MB)': '2 · Measurement book (MB)', '● बिना सहेजे बदलाव': '● Unsaved changes', 'मदद / Guide': 'Help / Guide',
    'Base / Project खोलें': 'Open base / project', 'DXF / PDF चुनें': 'Choose DXF / PDF',
    'Designer की network drawing (DXF या vector PDF)।': "The designer's network drawing (DXF or vector PDF).",
    'PDF पन्ना': 'PDF page', '(अपने-आप चुनी गई; बदल सकते हैं)': '(chosen automatically; you can change)', 'Network बनाएं': 'Build network',
    '(वैकल्पिक)': '(optional)', 'Excel / CSV चुनें': 'Choose Excel / CSV', 'या Excel से copy करके यहाँ paste करें': 'or copy from Excel and paste here',
    'पढ़ें': 'Read', 'Table न दें तो Line No / Junction No drawing के texts से लिए जाएँगे।': 'Without tables, Line Nos / Junction Nos are taken from the drawing texts.',
    'जोड़ना (Linking)': 'Linking', 'सेटिंग': 'Settings', 'Label खोजने की दूरी (m)': 'Label search distance (m)',
    'Junction X,Y सहनशीलता (m)': 'Junction X,Y tolerance (m)', 'लंबाई अंतर चेतावनी (%)': 'Length difference warning (%)', 'जोड़ें': 'Link',
    'समस्याएँ': 'Problems', 'नहीं जुड़ी': 'Not linked', 'चेतावनी': 'Warning', 'ठीक': 'OK', 'सभी': 'All', 'गलत': 'Wrong',
    'Drawing पर हिस्से चुनें': 'Pick pieces on the drawing', 'यह जोड़ें': 'Link these', 'रद्द': 'Cancel', 'सहेजें': 'Save',
    'Base सहेजें (.json)': 'Save base (.json)', 'जाँच रिपोर्ट (CSV)': 'Check report (CSV)',
    'Base lock करें (इसके बाद जोड़ना बदला नहीं जा सकता; पड़ाव 2 की MB entries इसी पर)': 'Lock the base (linking cannot change after this; MB entries sit on it)',
    'MB Excel / CSV डालें': 'Load MB Excel / CSV', '+ नई entry': '+ New entry', 'अधिक माप की सहनशीलता (%)': 'Over-measure tolerance (%)',
    'नई entry': 'New entry', 'MB No': 'MB No', 'पृष्ठ': 'Page', 'मद सं': 'Item No', 'दिनांक': 'Date', 'प्रकार': 'Type', 'मद': 'Item',
    'PIPE — pipe बिछाना': 'PIPE — pipe laying', 'ROAD — सड़क मरम्मत': 'ROAD — road restoration', 'या From Jn': 'or From Jn',
    'Chainage से (m)': 'Chainage from (m)', 'Chainage तक (m)': 'Chainage to (m)', 'लंबाई (m)': 'Length (m)', 'सड़क का प्रकार': 'Road type',
    'चौड़ाई (m)': 'Width (m)', 'मापा': 'Measured by', 'जाँचा': 'Checked by', 'टिप्पणी': 'Remarks', 'हटाएँ': 'Delete',
    'Line No दें, या From Jn + To Jn (कई lines पार कर सकती है)। Chainage न दें तो उस line पर पिछली entry के बाद से।': 'Give a Line No, or From Jn + To Jn (may cross several lines). Without chainage it follows the previous entry on that line.',
    'अंकित drawing (DXF / PDF)': 'Marked drawing (DXF / PDF)', 'किन बिलों की entries': 'Entries of which bills', 'MB संदर्भ लिखें': 'Write MB references',
    'हर बिल की अलग layer (DXF)': 'One layer per bill (DXF)', 'Drawing की बाकी रेखाएँ (PDF)': 'Rest of the drawing (PDF)',
    'अक्षर की ऊँचाई (m, drawing पर)': 'Text height (m, on the drawing)', 'सड़क मरम्मत की दूरी pipe से (m)': 'Road restoration offset from pipe (m)',
    'सड़क पट्टी की कम से कम चौड़ाई (m)': 'Minimum road band width (m)',
    'सड़क के प्रकार-वार layer, रंग और hatch (CC, BT, Interlocking, WBM, खड़ंजा)': 'Layer, colour and hatch per road type (CC, BT, Interlocking, WBM, brick)',
    'PDF कागज़': 'PDF paper', 'DXF बनाएं': 'Make DXF', 'PDF बनाएं': 'Make PDF',
    'DXF में coordinates मूल drawing के हैं: AutoCAD में designer की drawing पर 0,0 पर Insert / Xref करें, अंकन उसी जगह बैठेगा।': "The DXF uses the original drawing's coordinates: insert / xref it at 0,0 on the designer's drawing in AutoCAD and the marking sits in place.",
    'Project सहेजें (.json)': 'Save project (.json)', 'Entries + प्रगति (Excel)': 'Entries + progress (Excel)',
    'Project file में base और सारी MB entries रहती हैं; "Base खोलें" से फिर खुलती है।': 'The project file holds the base and all MB entries; open it again with "Open base / project".',
    'नंबर': 'Numbers', 'जुड़ी, ठीक': 'Linked, OK', 'जुड़ी, चेतावनी': 'Linked, warning', 'किसी Line में नहीं': 'In no line', 'चुनी हुई': 'Selected',
    'चुनी entry': 'Selected entry', 'पढ़ रहा है…': 'Reading…', 'बदलाव अभी सहेजे नहीं गए': 'Changes not saved yet', 'अपने-आप': 'auto',
    'खोजें: P-23, J-14 …': 'Search: P-23, J-14 …', 'खोजें: P-23, MB 12, RA-3 …': 'Search: P-23, MB 12, RA-3 …', 'पूरा नक्शा': 'Whole map',
    'शुरू में यह guide फिर न दिखाएँ (ऊपर "मदद" से कभी भी खोलें)': 'Do not show this guide at start (open it any time from "Help")',
    'नमूने से आज़माएँ': 'Try with a sample', 'शुरू करें': 'Start',
    'गड़बड़ी:': 'Error:', 'सहेज नहीं सकी:': 'Could not save:', 'कम से कम एक pipe layer चुनें': 'Choose at least one pipe layer',
    'Network नहीं बन सका': 'Could not build the network', 'Base lock है — पहले lock हटाएँ': 'The base is locked — unlock it first',
    'अस्थायी': 'temporary', 'हाथ से': 'by hand', 'जुड़ाव': 'Linked by', 'कहाँ से': 'Source', 'पहली 3000 दिखाई गईं — खोज से छाँटें': 'First 3000 shown — narrow with search',
    'कोई समस्या नहीं': 'No problems', 'गलत जुड़ी हो तो drawing पर हाथ से चुनें।': 'If linked wrongly, pick it by hand on the drawing.',
    'drawing से नहीं जुड़ी — हाथ से चुनें।': 'not linked to the drawing — pick by hand.', 'यह हिस्सा किसी Line में नहीं': 'This piece is in no line',
    'ठीक 4 अंक लिखें': 'Type exactly 4 digits', 'नया PIN बनाएँ': 'Make a new PIN', 'PIN फिर से लिखें': 'Type the PIN again',
    'पक्का करने के लिए वही PIN दोबारा।': 'The same PIN again, to confirm.', 'दोनों PIN अलग थे — PIN नहीं बना': 'The two PINs differed — no PIN made',
    'PIN बनाया / बदला': 'PIN made / changed', 'PIN बन गया': 'PIN made', 'पहले PIN बनाना होगा।': 'A PIN has to be made first.',
    'Lock किए बिल की entries बदलने के लिए PIN।': 'PIN to change entries of a locked bill.', 'गलत PIN': 'Wrong PIN',
    'अभी कोई entry नहीं।': 'No entries yet.', 'MB/पृष्ठ/मद': 'MB/page/item', 'Ch से–तक': 'Ch from–to', 'लंबाई': 'Length', 'सड़क': 'Road',
    'बिल': 'Bill', 'जाँच': 'Checks', 'बिछी m': 'Laid m', 'शेष m': 'Balance m', 'मापी (भुगतान) m': 'Measured (paid) m', 'सड़क m': 'Road m',
    'सड़क m²': 'Road m²', 'सड़क (प्रकार: m, m²)': 'Road (type: m, m²)', 'Dia नहीं दिया': 'Dia not given', 'Line प्रगति': 'Line progress',
    'Lock किए बिल की entries बदलने, हटाने या उनमें जोड़ने और lock हटाने के लिए 4 अंकों का PIN लगता है।': 'Changing, deleting or adding entries of a locked bill, and unlocking it, needs the 4-digit PIN.',
    'PIN बदलें': 'Change PIN', 'PIN बनाएँ': 'Make PIN', 'पुराना PIN': 'Old PIN', 'lock हटाया': 'unlocked', 'पहले base चाहिए': 'A base is needed first',
    '🔓 PIN से': '🔓 with PIN', 'Line No, या From Jn और To Jn दोनों दें': 'Give a Line No, or both From Jn and To Jn',
    'लंबाई या chainage (से और तक) दें': 'Give a length or chainage (from and to)', 'entry बदली': 'entry changed', 'entry जोड़ी': 'entry added',
    'Entry सहेजी': 'Entry saved', 'यह entry हटाएँ?': 'Delete this entry?', 'entry हटाई': 'entry deleted',
    'MB की तालिका नहीं पहचानी — template के शीर्षक इस्तेमाल करें (Line No / From Jn, लंबाई / Chainage …)': 'MB table not recognised — use the template headings (Line No / From Jn, Length / Chainage …)',
    'उदाहरण — हटा दें': 'Example — delete', 'उदाहरण — From/To Jn से': 'Example — by From/To Jn', 'कैसे भरें': 'How to fill',
    'हर पंक्ति = MB की एक मद। प्रकार: PIPE (pipe बिछाना) या ROAD (सड़क मरम्मत)।': 'Each row = one MB item. Type: PIPE (pipe laying) or ROAD (road restoration).',
    'जगह: Line No, या From Jn + To Jn (कई lines पार कर सकती है)।': 'Place: Line No, or From Jn + To Jn (may cross several lines).',
    'Chainage (m) line के From junction से; न दें तो उसी line पर पिछली entry के बाद से रखी जाएगी।': "Chainage (m) from the line's From junction; without it the entry follows the previous one on that line.",
    'Line No के साथ From Jn में line का दूसरा सिरा लिखें तो chainage उसी सिरे से गिना जाएगा।': "With a Line No, writing the line's other end in From Jn counts chainage from that end.",
    'ROAD के लिए सड़क का प्रकार और चौड़ाई दें — क्षेत्रफल = लंबाई × चौड़ाई।': 'For ROAD give the road type and width — area = length × width.',
    'दिनांक: dd-mm-yyyy। RA Bill: जिस बिल में मद गई।': 'Date: dd-mm-yyyy. RA Bill: the bill the item went into.',
    'स्थिति': 'Status', 'Ch से': 'Ch from', 'Ch तक': 'Ch to', 'सड़क प्रकार': 'Road type', 'चौड़ाई': 'Width', 'क्षेत्रफल m²': 'Area m²',
    'Dia / सड़क': 'Dia / road', 'लंबाई m': 'Length m', 'समय': 'Time', 'काम': 'Action', 'पहले': 'Before', 'बाद में': 'After',
    'PIN-lock ब्योरा': 'PIN-lock log', 'माप पुस्तिका अंकन': 'Measurement book marking', 'संकेत': 'Legend', 'सारांश': 'Summary',
    'drawing पर कुछ नहीं': 'Nothing on the drawing', 'क्र': 'No', 'मद (Item)': 'Item', 'इकाई': 'Unit', 'Design मात्रा': 'Design qty',
    'पिछले बिल तक': 'Up to previous bill', 'इस बिल में': 'This bill', 'अब तक': 'Up to date', 'शेष': 'Balance',
    'सड़क लंबाई इस बिल (m)': 'Road length this bill (m)', 'ध्यान दें: कुछ सड़क entries में चौड़ाई नहीं — उनका क्षेत्रफल शून्य गिना गया।': 'Note: some road entries have no width — their area is taken as zero.',
    'क्षेत्रफल (m²)': 'Area (m²)', 'अब तक बिछी (m)': 'Laid to date (m)', 'शेष (m)': 'Balance (m)', 'माप विवरण': 'Measurements',
    '# मद — पिछला / इस बिल / अब तक': '# Item — previous / this bill / to date', 'यह बिल नहीं मिला': 'Bill not found',
    'अभी के बिना सहेजे बदलाव हट जाएँगे। नमूना खोलें?': 'Unsaved changes will be lost. Open the sample?',
    'नमूना खुला: बनाई हुई drawing, pipe table और 8 MB entries (असली जगह नहीं)। अब tabs, नक्शा, Abstract और Drawing आज़माएँ।': 'Sample opened: a made-up drawing, pipe table and 8 MB entries (no real place). Now try the tabs, map, Abstract and Drawing.',
    'BT (डामर)': 'BT (bitumen)', 'WBM (गिट्टी)': 'WBM', 'खड़ंजा (ईंट)': 'Brick (kharanja)', 'अन्य / प्रकार नहीं': 'Other / not given', 'अन्य': 'Other',
    'Drawing (पृष्ठभूमि)': 'Drawing (background)', 'बिछी pipe (MB)': 'Pipe laid (MB)', 'सड़क मरम्मत (MB)': 'Road restoration (MB)',
    'पिछले बिलों में बिछी pipe': 'Pipe laid, earlier bills', 'पिछले बिलों की सड़क मरम्मत': 'Road restoration, earlier bills',
    'जाँच: अधिक / दोहरा माप, बिना pipe सड़क': 'Check: over / double measure, road without pipe', 'MB संदर्भ': 'MB reference',
    '(बिल नहीं)': '(no bill)', 'Pipe बिछाना (Dia नहीं दिया)': 'Pipe laying (dia not given)', 'PIN 4 अंकों का होना चाहिए': 'The PIN must be 4 digits',
    'लंबाई शून्य या ऋणात्मक': 'Length zero or negative', 'Chainage का एक ही सिरा दिया — लंबाई से रखा': 'Only one chainage end given — placed by length',
    'न लंबाई दी, न chainage': 'Neither length nor chainage given', 'Line No या From Jn + To Jn नहीं दिया': 'No Line No or From Jn + To Jn',
    'सड़क की चौड़ाई नहीं — क्षेत्रफल नहीं बनेगा': 'No road width — no area', 'Line या drawing का हिस्सा नहीं चुना': 'No line or drawing piece chosen',
    'चुने हुए हिस्से एक सीधी लगातार line नहीं बनाते': 'The chosen pieces do not make one continuous line', 'दोनों junctions के बीच network में रास्ता नहीं': 'No path in the network between the two junctions',
    'label drawing में नहीं': 'label not in the drawing', 'एक सिरे पर junction का label नहीं': 'no junction label at one end',
    'drawing में Line No नहीं लिखा — अस्थायी नंबर': 'no Line No written in the drawing — temporary number',
    'drawing में label है पर उसके सिरे From/To से नहीं मिलते — junctions वाला रास्ता लिया': 'the drawing has the label but its ends do not match From/To — took the path between the junctions',
    'पृष्ठ (Page)': 'Page', 'मद सं (Item)': 'Item No', 'दिनांक (Date)': 'Date', 'प्रकार (Type: PIPE / ROAD)': 'Type (PIPE / ROAD)',
    'From Jn (से)': 'From Jn', 'To Jn (तक)': 'To Jn', 'लंबाई (Length, m)': 'Length (m)', 'सड़क का प्रकार (Road type)': 'Road type',
    'चौड़ाई (Width, m)': 'Width (m)', 'मापा (Measured by)': 'Measured by', 'जाँचा (Checked by)': 'Checked by', 'टिप्पणी (Remarks)': 'Remarks',
    'या': 'or', 'कोई नहीं': 'none', 'नहीं दिया': 'not given', 'Abstract': 'Abstract', 'नमूना-network.dxf': 'sample-network.dxf', 'नमूना-MB.tsv': 'sample-MB.tsv',
    'लाइन सं': 'Line No', 'Table': 'Table', 'Drawing में लिखी': 'Written in the drawing', 'उस दिन तक': 'by that date', 'हिन्दी / English': 'Hindi / English', 'से': 'From', 'तक': 'To', 'व्यास': 'Dia', 'सामग्री': 'Material'
  };

  // ---- templates: {n} = a value; the English side uses the same numbers ----
  const TEMPLATES = [
    ['सहेजी: {1}', 'Saved: {1}'],
    ['सहेज नहीं सकी: {1} — browser download से', 'Could not save: {1} — downloading in the browser instead'],
    ['कुछ बदलाव सहेजे नहीं गए हैं। बिना सहेजे बंद करें?\n(रद्द दबाकर "Project सहेजें" करें)', 'Some changes are not saved. Close without saving?\n(Press Cancel and "Save project")'],
    ['{1} junctions, {2} टुकड़े, कुल {3} km', '{1} junctions, {2} pieces, total {3} km'],
    ['{1}: pipe या junction table नहीं पहचानी (शीर्षक: Label / Start Node / Stop Node / Length … या X, Y)', '{1}: no pipe or junction table recognised (headings: Label / Start Node / Stop Node / Length … or X, Y)'],
    ['{1} पंक्तियाँ — {2}', '{1} rows — {2}'],
    ['{1} / {2} lines जुड़ीं', '{1} / {2} lines linked'],
    ['ठीक {1}', 'OK {1}'], ['चेतावनी {1}', 'Warning {1}'], ['नहीं जुड़ी {1}', 'Not linked {1}'], ['गलत {1}', 'Wrong {1}'],
    ['drawing के {1} टुकड़े बाहर', '{1} drawing pieces left out'],
    ['{1} · label खोज-दूरी {2} m', '{1} · label search distance {2} m'],
    ['Table के अनुसार', 'By the table'], ['केवल drawing', 'Drawing only'],
    ['{1} लंबाइयाँ drawing की रेखाओं से ×{2} हैं ({3}/{4} lines में यही अनुपात)। Drawing का scale गलत लगता है।', '{1} lengths are ×{2} the drawn lines ({3}/{4} lines have this ratio). The drawing scale looks wrong.'],
    ['Scale ×{1} लगाकर फिर जोड़ें', 'Apply scale ×{1} and link again'],
    ['नक्शे पर इस line के हिस्सों पर click करें ({1} चुने), फिर "यह जोड़ें"।', 'Click the pieces of this line on the map ({1} chosen), then "Link these".'],
    ['{1} हाथ से जोड़ी गई', '{1} linked by hand'],
    ['{1} lines अभी नहीं जुड़ीं। फिर भी lock करें?', '{1} lines are not linked yet. Lock anyway?'],
    ['यह MaapLekh की base / project file नहीं', 'Not a MaapLekh base / project file'],
    ['बाईं ओर से drawing खोलें, या पहले सहेजी Base', 'Open a drawing on the left, or a saved base'],
    ['{1} Lock किए बिलों को बदलने के लिए यह 4 अंकों का PIN लगेगा। इसे याद रखें — भूलने पर वापस नहीं मिलता।', '{1} Changing locked bills will need this 4-digit PIN. Remember it — a forgotten PIN cannot be recovered.'],
    ['Lock किए बिलों को बदलने के लिए यह 4 अंकों का PIN लगेगा। इसे याद रखें — भूलने पर वापस नहीं मिलता।', 'Changing locked bills will need this 4-digit PIN. Remember it — a forgotten PIN cannot be recovered.'],
    ['बहुत बार गलत PIN — {1} सेकंड बाद फिर कोशिश करें', 'Too many wrong PINs — try again in {1} s'],
    ['गलत PIN — {1} सेकंड तक रुकें', 'Wrong PIN — wait {1} s'],
    ['पहले "1 · Base" में drawing जोड़ें, या "Base खोलें" से सहेजी base / project खोलें।', 'First link a drawing in "1 · Base", or open a saved base / project.'],
    ['(base बदलने पर MB की जगहें बदल सकती हैं — पहले lock करें)', '(changing the base can move MB places — lock it first)'],
    ['lock नहीं', 'not locked'],
    ['बिछी {1} / {2} km ({3} %)', 'Laid {1} / {2} km ({3} %)'],
    ['सड़क {1} m · {2} m²', 'Road {1} m · {2} m²'],
    ['({1} से)', '(from {1})'],
    ['{1} ({2} से)', '{1} (from {2})'],
    ['PIN / lock का ब्योरा ({1})', 'PIN / lock log ({1})'],
    ['{1} lock करने से पहले PIN बनाएँ।', 'Make a PIN before locking {1}.'],
    ['{1} lock हुआ', '{1} locked'],
    ['{1} का lock हटाने के लिए PIN', 'PIN to unlock {1}'],
    ['{1} का lock हटाया', '{1} unlocked'],
    ['{1} lock है — बदलने के लिए PIN', '{1} is locked — PIN to change'],
    ['{1} lock है — इसमें entry के लिए PIN', '{1} is locked — PIN for an entry in it'],
    ['{1} lock है — हटाने के लिए PIN', '{1} is locked — PIN to delete'],
    ['Entry बदलें ({1})', 'Change entry ({1})'],
    ['पंक्ति {1}', 'row {1}'],
    ['Entry सहेजी — {1}', 'Entry saved — {1}'],
    ['{1} entries मिलीं। OK = पहले की {2} entries के बाद जोड़ें, Cancel = पुरानी (बिना lock वाली) हटाकर नई रखें', '{1} entries found. OK = add after the {2} existing entries, Cancel = replace the old (unlocked) ones'],
    ['{1} entries ली गईं{2}', '{1} entries taken{2}'],
    ['; {1} lock वाले बिल की थीं — छोड़ीं', '; {1} belonged to locked bills — skipped'],
    ['बिल: {1} · entries: {2}', 'Bills: {1} · entries: {2}'],
    ['Design लंबाई: {1} km', 'Design length: {1} km'],
    ['बिछी pipe (drawing पर): {1} km ({2} %)', 'Pipe laid (on drawing): {1} km ({2} %)'],
    ['मापी pipe (भुगतान): {1} m', 'Pipe measured (paid): {1} m'],
    ['सड़क मरम्मत: {1} m, {2} m²', 'Road restoration: {1} m, {2} m²'],
    ['  Dia {1}: {2} m', '  Dia {1}: {2} m'],
    ['  सड़क {1}: {2} m, {3} m²', '  Road {1}: {2} m, {3} m²'],
    ['जाँच: दोहरा माप {1} m, बिना pipe सड़क {2} m, अधिक माप वाली lines {3}', 'Check: double measure {1} m, road without pipe {2} m, over-measured lines {3}'],
    ['DXF बनी: {1} pipe हिस्से, {2} सड़क हिस्से', 'DXF made: {1} pipe pieces, {2} road pieces'],
    ['बना: {1} · MaapLekh', 'Made: {1} · MaapLekh'], ['बना: {1}', 'Made: {1}'],
    ['PDF बनी ({1}, {2} MB)', 'PDF made ({1}, {2} MB)'],
    ['पिछले बिल: {1}', 'Earlier bills: {1}'], ['# पिछले बिल: {1}', '# Earlier bills: {1}'],
    ['इस बिल की entries: {1} (चेतावनी {2})', 'Entries in this bill: {1} (warnings {2})'], ['इस बिल की entries: {1}', 'Entries in this bill: {1}'],
    ['Line {1}: अभी कोई MB entry नहीं', 'Line {1}: no MB entry yet'],
    ['Junction {1} drawing में दो जगह लिखा है — पास वाला लिया', 'Junction {1} is written twice in the drawing — took the nearer'],
    ['Junction table में {1} दो बार है', '{1} appears twice in the junction table'],
    ['Junction {1}: table के X,Y पर drawing में कोई junction नहीं (सबसे पास {2} m)', 'Junction {1}: no junction in the drawing at the table X,Y (nearest {2} m)'],
    ['Junction {1}: drawing का label और table के X,Y अलग जगह ({2} m) — X,Y वाला लिया', 'Junction {1}: drawing label and table X,Y differ ({2} m) — took X,Y'],
    ['Junction {1} के X,Y पर drawing में {2} लिखा है — table वाला लिया', 'Junction {1}: the drawing says {2} at its X,Y — took the table'],
    ['Line {1} drawing में दो अलग जगह लिखा है', 'Line {1} is written in two places in the drawing'],
    ['Pipe layers: वे layers जिनके पास pipe labels हैं ({1} labels में से {2})', 'Pipe layers: the layers the pipe labels sit next to ({2} of {1} labels)'],
    ['{1} lines को उनकी लिखी लंबाई पर काटा गया (बीच के junction का label दूसरी जगह था)', '{1} lines cut at their written length (the label of a junction inside was placed elsewhere)'],
    ['{1} junction labels pipe के बीच के बिंदु से असली सिरे पर लगाए गए (लिखी लंबाई के अनुसार): {2}', '{1} junction labels moved from a mid-pipe point to the true end (by the written length): {2}'],
    ['{1} pipe labels को अपनी line नहीं मिली (जैसे {2}) — शायद उस line के बीच का junction label drawing में नहीं', '{1} pipe labels found no line (e.g. {2}) — perhaps a junction label inside that line is missing'],
    ['drawing का हिस्सा Line {1} के साथ साझा', 'drawing piece shared with line {1}'],
    ['Line {1} और Line {2} drawing की एक ही line पर पड़ रही हैं (हाथ से जोड़ा)', 'Lines {1} and {2} fall on the same drawing line (linked by hand)'],
    ['Line {1} और Line {2} drawing की एक ही line पर पड़ रही हैं', 'Lines {1} and {2} fall on the same drawing line'],
    ['Pipe table में Line {1} दो बार है', 'Line {1} appears twice in the pipe table'],
    ['रास्ता दूसरी line(s) के label से होकर: {1}', 'path runs over the label of other line(s): {1}'],
    ['सिरे From/To से पक्के नहीं (drawing में: {1} – {2})', 'ends not confirmed by From/To (drawing: {1} – {2})'],
    ['{1} drawing में नहीं मिला', '{1} not found in the drawing'],
    ['Line {1} ({2} → {3}) drawing से नहीं जुड़ी: {4}', 'Line {1} ({2} → {3}) not linked to the drawing: {4}'],
    ['Drawing की एक line पर Line No नहीं ({1} – {2}, {3} m) — अस्थायी {4}', 'A drawing line has no Line No ({1} – {2}, {3} m) — temporary {4}'],
    ['Drawing की {1} lines ({2} m) किसी table Line में नहीं गईं', '{1} drawing lines ({2} m) went into no table line'],
    ['लंबाई: table {1} m, drawing {2} m ({3} %)', 'length: table {1} m, drawing {2} m ({3} %)'],
    ['Line {1}: table {2} m बनाम drawing {3} m ({4} %)', 'Line {1}: table {2} m vs drawing {3} m ({4} %)'],
    ['Junction {1} (table) drawing में नहीं मिला', 'Junction {1} (table) not found in the drawing'],
    ['सड़क मरम्मत: {1}', 'Road restoration: {1}'],
    ['यही MB संदर्भ ({1}) पंक्ति {2} में भी है', 'The same MB reference ({1}) is also in row {2}'],
    ['प्रकार समझ नहीं आया ("{1}") — PIPE या ROAD लिखें', 'Type not understood ("{1}") — write PIPE or ROAD'],
    ['Line {1} base में नहीं (या drawing से नहीं जुड़ी)', 'Line {1} not in the base (or not linked to the drawing)'],
    ['{1} Line {2} का सिरा नहीं ({3} – {4})', '{1} is not an end of line {2} ({3} – {4})'],
    ['{1} से {2} तक base की lines में रास्ता नहीं', 'No path along the base lines from {1} to {2}'],
    ['{1} – {2} की लंबाई {3} m, MB में {4} m — बाहर का हिस्सा अंकित नहीं', '{1} – {2} is {3} m, MB says {4} m — the excess is not marked'],
    ['Chainage से {1} m बनता है, लंबाई {2} m लिखी', 'Chainage gives {1} m, length written {2} m'],
    ['Line {1} ({2} m) से बाहर का chainage — line की लंबाई तक काटा', 'Chainage beyond line {1} ({2} m) — cut at the line length'],
    ['Dia {1} — design में Line {2} का {3}', 'Dia {1} — design dia of line {2} is {3}'],
    ['Line {1} का {2} m पहले भी मापा जा चुका ({3}) — दोहरा माप', '{2} m of line {1} already measured ({3}) — double measure'],
    ['Line {1}: {2} m सड़क मरम्मत वहाँ जहाँ pipe उस दिन तक मापी नहीं गई', 'Line {1}: {2} m road restoration where no pipe was measured by that date'],
    ['Line {1}: {2} m सड़क मरम्मत वहाँ जहाँ pipe मापी नहीं गई', 'Line {1}: {2} m road restoration where no pipe was measured'],
    ['Line {1}: {2} m सड़क मरम्मत वहाँ जहाँ pipe {3}मापी नहीं गई', 'Line {1}: {2} m road restoration where no pipe was measured {3}'],
    ['Line {1}: कुल मापी pipe {2} m, line {3} m (+{4} % से अधिक) — अधिक माप', 'Line {1}: pipe measured {2} m, line {3} m (more than +{4} %) — over-measure'],
    ['Pipe बिछाना, Dia {1} mm', 'Pipe laying, {1} mm dia'],
    ['{1}: {2} / {3} / {4} {5}', null] // item rows of the bill panel: translate the item part only (handled below)
  ].filter((x) => x[1] !== null);

  // ---- phrases for what is left (joined parts, labels inside other texts) ----
  const PHRASES = [
    ['label से', 'by label'], ['junctions से', 'by junctions'], ['drawing से', 'from drawing'], ['नहीं', 'none'],
    ['पिछले बिल', 'Earlier bills'], ['Dia नहीं दिया', 'Dia not given'], ['सड़क मरम्मत', 'Road restoration'], ['खड़ंजा', 'brick'], ['डामर', 'bitumen'],
    ['गिट्टी', 'WBM'], ['ईंट', 'brick'], ['बिछाना', 'laying'], ['सड़क', 'Road'], ['pipe हिस्से', 'pipe pieces'], ['कोई नहीं', 'none'], ['जाँच', 'Check'],
    ['उदाहरण', 'Example'], ['नमूना', 'sample'], ['यहाँ pipe मापी नहीं गई', 'no pipe measured here'], ['असली जगह नहीं', 'no real place']
  ];

  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // whitespace in a template matches any whitespace; the longest fixed text is tried first ("गलत PIN — {1}" before "गलत {1}")
  const COMPILED = TEMPLATES.map(([hi, en]) => {
    const parts = hi.split(/\{(\d+)\}/);
    let re = '^', order = [], fixed = 0;
    parts.forEach((p, i) => { if (i % 2) { re += '([\\s\\S]*?)'; order.push(Number(p)); } else { re += esc(p).replace(/\s+/g, '\\s+'); fixed += p.length; } });
    return { re: new RegExp(re + '$'), order, en, fixed };
  }).sort((a, b) => b.fixed - a.fixed);
  const DEV = /[ऀ-ॿ]/;
  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  const EXACT_N = new Map(Object.entries(EXACT).map(([k, v]) => [norm(k), v]));
  PHRASES.sort((a, b) => b[0].length - a[0].length);

  let current = 'hi';
  try { if (typeof window !== 'undefined' && window.localStorage) current = localStorage.getItem('maaplekh.lang') === 'en' ? 'en' : 'hi'; } catch (_) { /* no storage */ }
  const lang = () => current;
  function setLang(l) { current = l === 'en' ? 'en' : 'hi'; try { localStorage.setItem('maaplekh.lang', current); } catch (_) { /* no storage */ } }

  function tr(text) {
    if (!DEV.test(text)) return text;
    const lead = text.match(/^\s*/)[0], tail = text.match(/\s*$/)[0];
    const core = text.slice(lead.length, text.length - tail.length);
    const n = norm(core);
    if (EXACT_N.has(n)) return lead + EXACT_N.get(n) + tail;
    for (const c of COMPILED) {
      const m = c.re.exec(core);
      if (m) {
        const vals = c.order.reduce((o, k, i) => { o[k] = m[i + 1]; return o; }, {});
        return lead + c.en.replace(/\{(\d+)\}/g, (_, k) => tr(vals[k] ?? '')) + tail;
      }
    }
    for (const sep of [' | ', '; ', ' · ', ' / ', ': ']) {
      if (core.includes(sep)) { const ps = core.split(sep); if (ps.length > 1) return lead + ps.map((p) => tr(p)).join(sep) + tail; }
    }
    let out = core;
    for (const [hi, en] of PHRASES) out = out.split(hi).join(en);
    return lead + out + tail;
  }
  const t = (text) => (current === 'en' && typeof text === 'string' ? tr(text) : text);

  return { t, tr, lang, setLang, EXACT, TEMPLATES };
});
