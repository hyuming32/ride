# RideWell 汽機車維護紀錄

RideWell 是給台灣汽機車車主使用的本機優先 App。可管理多台汽車、機車與油車、純電車、插電油電車。只有一台車時，從首頁開啟會直接進入主選單。

## 快速開始

需要 Node.js 22 LTS 和 npm。在專案根目錄執行：

```sh
npm install
npm run build
npm test
npm run dev
```

開啟 Vite 顯示的本機網址，選「拍照新增車輛」，照片可留空。輸入車名與里程後儲存。從主選單開啟「加油」→「手動輸入」，填好時間、里程、金額、公升數，加滿時勾選「這次有加滿」。儲存後會進入紀錄與統計，主選單會顯示最新補給紀錄與里程。至少兩筆加滿紀錄才有加滿法油耗。用「設定」→「匯出車輛備份 ZIP」檢查資料。

## 功能與資料

- **能源補給**支援照片辨識、手動加油、充電、家用充電、換電月租。家用電價可在設定輸入。有額定電池容量時，可用充電前後電量估算 kWh。設定月租金額與入帳日後，當月到期時開啟該車會補記一筆，月底自動截斷至當月最後一天。當月已有月租紀錄或曾刪除該月紀錄時，略過自動入帳。
- **批次匯入**支援 Excel（.xlsx）和 CSV。下載範本、選車輛並上傳檔案後，可在預覽確認錯誤、警告及重複紀錄。表頭可調換順序，選填欄可省略。同車、同台北日期且同類型的能源紀錄會比對里程。兩筆皆缺里程時，改比對金額或補給量。重複紀錄可選擇覆蓋或跳過。覆蓋能源紀錄時，留空的選填欄保留原值。新紀錄未填備註時會填入「批次匯入」。
  - **日期與年度**。支援完整西元日期、民國日期及 Excel 日期序號，例如 `20240315`、`2024/3/15`、`113-3-15`。日期也可只填月日，例如 `0315`、`315`、`3/15`、`03-15`、`3.15`。此時優先採用該列年度（例如西元 `2024` 或民國 `113`），留空則採用畫面所選年度，預設今年。
  - **時間**。加油及充電可填 `0830`、`830`、`8:30`、`08:30`、`20:15` 或 Excel 時間小數，以台北時間儲存。新紀錄未填時間時，同日依里程從中午起每筆加一分鐘。
  - **加油**。從新增加油或「紀錄與統計」開啟。只有日期必填，另需至少一個補給欄位有資料。公升數、單價、金額填兩項即可推算第三項。選填年度、時間、油品（92、95、98 或柴油）、是否加滿、地點、中油牌價、加油機金額、車上顯示油耗及備註。新紀錄預設加滿，油品沿用最近油品或車輛預設值。
  - **充電**。純電與插電式油電車可從新增充電或「紀錄與統計」開啟。只有日期必填，另需至少一個補給欄位有資料。金額可由度數與每度單價推算。選填年度、時間、度數、每度單價、充電方式（快充、慢充、家用或換電）、充電前電量、充電後電量、地點、車上顯示電耗及備註。有前後電量與車輛電池容量時可估算度數。每度單價供匯入時推算，新紀錄的充電方式預設為慢充。
  - **保養**。從保養維修紀錄或進階模式的保養選單開啟。必填日期、里程及項目，選填年度、金額、店家、行前檢查（是或否）及備註。多個項目可用頓號、逗號、斜線或分號分隔。同車、同日、同里程且項目相同的保養紀錄可選擇覆蓋或跳過。
- **能耗統計**採加滿到加滿法，過程中的未加滿公升數會計入下次加滿區間。電耗使用相鄰有度數的充電紀錄並以後一筆度數估算。PHEV 以油費與電費合計除以區間里程，區間費用從第二筆起算。里程歸零後可在車輛規格設定新的儀表基準。
- **歷年比較**可切換今年與去年逐月比較或逐年總覽，查看里程、補給量、花費及年度平均能耗。
- **保養**包含簡易保養、車況主題及時間軸、行前檢查、動力分流提醒，以及可在設定開啟的進階項目與報告。報告支援這次、今年、單項歷史，並可下載 CSV 或透過列印介面儲存 PDF。
- **驗車、稅金、保險**依車種、動力、排氣量及出廠年月篩選。金額自行輸入。指定驗車日前後各一個月，畫面會依登錄的強制險效期提示續保。實際徵免、金額與期限以地方稅務機關、監理與環保通知為準。提醒在 App 內顯示。
- **養車成本**可看單年度、累計與歷年度。已繳／完成的稅費依完成日計入，停車、ETC、罰單和其他支出可分別計入。**月曆**預設顯示月曆，並可切換大事紀。
- **自訂重要提醒**由所有車輛共用：可填標題、日期、提前幾天提醒、備註，並可設定每年重複。首頁「重要提醒」可新增與查看，月曆以紅點標示提醒、綠點標示已完成，點進去可編輯、刪除或標記完成（每年重複的提醒完成後自動換到下一年）。開啟通知後，App 開啟時會在提前日與當天各跳一次通知；App 完全關閉時不會跳通知，iPhone 需先加入主畫面。提醒會隨每台車的備份一起匯出為 `reminders.csv`，車輛識別碼固定為 `shared`。
- **本機資料**使用 IndexedDB。相片經 Canvas 轉成長邊至多 1,280 px、品質 78% 的 JPEG，移除 EXIF，資料欄位只記相對路徑。原生拍照讀取暫存檔時可使用 Capacitor Filesystem。清除瀏覽器網站資料會清除本機紀錄，換裝置可用 ZIP 備份移轉。

## 資料夾結構

| 路徑 | 用途 |
| --- | --- |
| `src/core/` | 里程、能源、保養、稅費、成本、日期、CSV 與合併純函式及測試 |
| `src/data/` | 資料型別、Repository、Dexie 分表、照片、ZIP 備份與測試 |
| `src/ocr/` | 辨識介面、原生與網頁引擎、資料解析與交叉驗算 |
| `src/sync/sheets.ts` | 試算表轉換、衝突偵測與同步介面 |
| `src/ui/` | 各頁面與共用元件 |
| `src/main.tsx`、`src/style.css` | HashRouter、畫面資料注入、手機版樣式 |
| `docs/ref/` | 原始畫面、保養規則與架構參考 |
| `public/`、`.github/workflows/` | 網頁圖示、manifest、自訂網域與 Pages 部署 |

## 備份格式

每台車一個 `ride-<車輛識別碼>/` 資料夾。CSV 使用 UTF-8 BOM、逗號分隔與雙引號轉義。可同時匯入含多個車輛資料夾的 ZIP。進階保養及車況主題的主檔會依明細攤平重複，匯入時依識別碼合併。照片位於 `photos/YYYY-MM/`，學習影像若有則位於 `learning/YYYY-MM/`，`photos.csv` 保留照片索引。

匯入依各表 `id` 比較 `updatedAt` 所表示的實際時刻，新版勝出；時間相同且有刪除標記時，刪除勝出。主檔和明細各自比對。金額、里程、容量存數字，開關存 `true` 或 `false`，物件／陣列以 JSON 表示。純日期為 `YYYY-MM-DD`，出廠年月為 `YYYY-MM`，時間戳為 ISO 8601，App 新建時間戳用 `+08:00`。空欄表示無值，文字欄位可為空字串。辨識樣本採 JSONL，每行一筆。

### 中文表頭與英文欄位

以下使用 **中文（英文）**。攤平明細欄會在中文表頭加上「明細－」，其共通欄位也有該前綴。

| 檔案／資料表 | 欄位（共通欄位之外） |
| --- | --- |
| 共通欄位 | 識別碼（`id`）、車輛識別碼（`vehicleId`）、建立時間（`createdAt`）、更新時間（`updatedAt`）、刪除時間（`deletedAt`）、紀錄人（`recordedBy`）、裝置識別碼（`deviceId`）、同步狀態（`syncState`）、上次同步時間（`lastSyncedAt`） |
| vehicle.csv / vehicles | 名稱（`name`）、車牌（`plate`）、車種（`type`）、動力（`powertrain`）、建檔里程（`odometer`）、排氣量（`displacementCc`）、出廠年月（`manufactureMonth`）、初領牌日（`firstRegisteredOn`）、購車日（`purchasedOn`）、預設油品（`defaultFuel`）、照片路徑（`photoPath`）、自訂規格（`specs`）、油箱容量（`tankLiters`）、電池容量（`batteryKwh`）、最大馬力（`horsepower`）、車重（`weightKg`）、整車保固到期日（`warrantyEndsOn`）、整車保固到期里程（`warrantyEndsKm`）、電池保固到期日（`batteryWarrantyEndsOn`）、電池保固到期里程（`batteryWarrantyEndsKm`）、召回備註（`recallNote`）、儀表基準時間（`meterResetAt`）、儀表基準里程（`meterResetKm`） |
| energy.csv / energy_logs | 補給時間（`at`）、總里程（`odometer`）、總金額（`amount`，實付金額）、地點（`place`）、舊版定位資料（`gps`）、備註（`note`）、補給類型（`kind`）、主照片（`photoPath`）、照片清單（`photoPaths`）、油品（`fuel`）、公升（`liters`）、單價（`unitPrice`）、加滿（`full`）、充電方式（`chargeMode`）、度數（`kwh`）、充電前百分比（`socBefore`）、充電後百分比（`socAfter`）、加油機金額（`pumpAmount`）、車上顯示油耗／電耗（`dashEfficiency`） |
| services.csv / services / adv_checks.csv / adv_checks 主檔 | 保養日期（`at`）、里程（`odometer`）、項目（`title`）、金額（`amount`）、店家（`shop`）、備註（`note`）、單據照片（`photoPath`）、行前檢查（`preTrip`） |
| adv_checks.csv / adv_items 明細 | 保養主檔識別碼（`checkId`）、規則識別碼（`ruleId`）、系統（`system`）、項目（`item`）、動作（`action`）、備註（`note`）、量測值（`metrics`） |
| notes.csv / notes 主檔 | 主題（`title`）、發生時間（`at`）、里程（`odometer`）、已解決（`resolved`） |
| notes.csv / note_entries 明細 | 主題識別碼（`noteId`）、筆記類型（`kind`）、內容（`content`）、時間（`at`）、照片路徑（`photoPath`）、保養紀錄識別碼（`serviceId`） |
| dues.csv / dues | 類型（`kind`）、金額（`amount`）、到期日（`dueOn`）、完成日（`paidOn`） |
| expenses.csv / expenses | 類型（`kind`）、金額（`amount`）、支出日期（`at`）、備註（`note`） |
| reminders.csv / reminders | 標題（`title`）、日期（`on`）、提前天數（`leadDays`）、備註（`note`）、每年重複（`yearly`）、完成至（`doneThrough`） |
| settings.csv / settings | 進階保養（`advanced`）、方塊顏色（`colors`）、色票（`palette`）、成本選項（`include`）、辨識學習（`learning`）、提醒開關（`reminders`）、提前天數（`reminderDays`）、機油提醒里程（`oilKm`）、家用電價（`homeRate`）、換電月租金額（`monthlySwapAmount`）、換電入帳日（`monthlySwapDay`）、自訂保養項目（`customChecks`） |
| photos.csv / photos | 相對路徑（`path`） |
| ocr_samples.jsonl / ocr_samples | 照片路徑（`photoPath`）、來源（`source`）、辨識引擎（`engine`）、圖片寬度（`width`）、圖片高度（`height`）、OCR 文字框（`blocks`）、解析結果（`parsed`）、修正值（`corrected`） |

`photos` 另有 IndexedDB Blob；ZIP 中透過相對路徑對應 JPEG。`blocks` 每個區塊包括 `text`、可用時包括像素座標 `box`（`x/y/width/height`）及 `confidence`。`metrics` 與 `specs` 為 `{key,value}` 陣列。`gps` 為舊紀錄相容欄位，格式是 `{lat,lng}`。新版加油和充電紀錄的地點由使用者輸入，或在加油表單從最近使用的地點選取。

## OCR 與學習資料

原生透過動態 import 載入 Capacitor 6 相容的 Pantrist ML Kit 6.2.1，使用該外掛的 `detectText` API。原生失敗或回傳空文字時改用網頁引擎。網頁用 Tesseract.js 辨識繁中與英文。網頁引擎首次載入 worker、WASM 或語言模型時可能需要網路。辨識失敗、逾時或欄位缺少時，仍可手動填寫。加油紀錄以單據為實付金額，並以牌價乘以公升數後四捨五入到元，存入 `pumpAmount` 供折扣統計使用。

學習樣本須在設定主動勾選同意後才會保存，現有樣本可在該頁一鍵清除。每台車保留至多 300 筆，超額時清理最舊的學習文字與圖檔。JSONL 可單獨匯出，ZIP 可同時帶出照片。照片畫面中的文字及車牌仍可能出現在備份中。

## Capacitor 原生打包

在有 Xcode 與 CocoaPods 的 macOS 上建置 iOS，在有 Android Studio、SDK 與 JDK 17 的環境建置 Android。依需要加入平台：

```sh
npm install @capacitor/ios@^6 @capacitor/android@^6
npm run build
npx cap add ios
npx cap add android
npx cap sync
npx cap open ios
npx cap open android
```

iOS 在 `ios/App/App/Info.plist` 提供 `NSCameraUsageDescription`、`NSPhotoLibraryUsageDescription`、`NSPhotoLibraryAddUsageDescription` 與 `NSLocationWhenInUseUsageDescription`。使用 Xcode 的簽署與封存流程產出 iOS 安裝包。Android 確認 Manifest 已宣告 `ACCESS_COARSE_LOCATION` 及 `ACCESS_FINE_LOCATION`，在 Android Studio 建置簽署版 APK 或 AAB。每次修改網頁資產後重跑 `npm run build && npx cap sync`。

## Google 試算表

複製 `.env.example` 為 `.env.local`。將 Google Cloud OAuth 的 Web 應用程式用戶端 ID 放到 `VITE_GOOGLE_CLIENT_ID`，在 Google Cloud 將部署來源加入授權 JavaScript 來源。這是前端可見的公開用戶端 ID，請勿填 OAuth Client Secret。未設定時設定頁顯示「尚未設定」。

本版提供 `toSheets`、`fromSheets`、`sheetConflicts` 和 `SheetsSync`。每台車對應一份試算表，各資料表各一頁。`protectedColumns` 指出後續應隱藏或設定保護警示的欄位，寫入 Sheets 時應使用 RAW 值。一致性以資料列 ID 和時間戳為準，雙端修改可由 `sheetConflicts` 取得兩個版本供後續介面選擇。OAuth 授權流程、API 讀寫和多人共編留待接上同步介面。試算表只傳照片路徑。

## GitHub Pages

在 GitHub 儲存庫的 **Settings → Pages** 將部署來源選為 GitHub Actions，自訂網域填 `ride.fun2young.com`，DNS 將該子網域的 CNAME 指向擁有者的 `<owner>.github.io`，驗證通過後可啟用 HTTPS。Vite 使用 `base: '/'`，發佈時會帶入 `public/CNAME`。如需設定公開 OAuth ID，可建立同名的 Actions repository variable。

推送 `main` 或手動執行工作流程會跑 `npm ci`、`npm test`、`npm run build`，再上傳與部署 Pages artifact。這份交付依簡報省略 `package-lock.json`。如果儲存庫還沒有 lockfile，工作流程會先在執行環境產生一份再執行 `npm ci`；日後可把正式環境產生的 lockfile 納入版本控制以固定完整相依樹。

政策與外掛參考 [公路局定期檢驗](https://www.thb.gov.tw/cp.aspx?n=117)、[高雄市稅捐處 115 年使用牌照稅問答](https://web2.kctax.gov.tw/VABArea/assets/files/115QA.pdf)、[交通部公路養管費徵收辦法](https://gazette.nat.gov.tw/EG_FileManager/eguploadpub/eg032091/ch06/type1/gov50/num11/Eg.pdf)、[Pantrist ML Kit 6.2.1](https://github.com/Pantrist-dev/capacitor-plugin-ml-kit-text-recognition/tree/v6.2.1)。

## App 圖示

原始向量檔在 `public/icon.svg`（來源 `RideWell-01-1024.svg`）。網頁用 PNG 在 `public/icons/`（32、180、192、512、可裁切 512、1024）。原生打包時用 `resources/icon.png`（1024×1024）搭配 `npx @capacitor/assets generate` 產生 iOS／Android 所有尺寸。

## 隱私權政策

公開網址：https://ride.fun2young.com/privacy.html （原始檔 `public/privacy.html`），Google OAuth 同意畫面請填這個網址。

## Google 雲端硬碟備份

設定頁的「Google 雲端硬碟」可以把一台車備份到使用者自己的雲端硬碟：`RideWell/<車名 車牌 · 識別碼末六碼>/` 資料夾裡會有 `ridewell-backup.zip`（還原用）和每類紀錄一份 Google 試算表（閱讀用）。「從雲端硬碟還原」會讀取每台車的 ZIP，並依 `updatedAt` 合併。

- 權限只用 `drive.file`，只能存取 App 自己建立的檔案。
- 網頁版用 Google Identity Services 的 token client，Client ID 放在 `.env.production` 的 `VITE_GOOGLE_CLIENT_ID`。這是公開值，不是密鑰。
- 在 Google Cloud Console 的 OAuth 用戶端中，「已授權的 JavaScript 來源」要包含 `https://ride.fun2young.com`；本機測試時另外加上 `http://localhost:5173`。
- iOS/Android 原生版需要另外建立平台用戶端，並改用原生登入外掛（尚未實作）。

## 網站結構

- `/`（`index.html`）：RideWell 介紹首頁，純靜態 HTML，含 App 名稱、功能說明與隱私權政策連結，供使用者與 Google OAuth 驗證閱讀。包成原生 App 時會自動轉到 `/app/`。
- `/app/`（`app/index.html`）：App 本體（React）。PWA 的 `start_url` 也是 `/app/`。
- `/privacy.html`：隱私權政策。
