# RideWell 2.0

RideWell 是汽機車養護紀錄 PWA，支援能源補給、保養、驗車稅金保險、養車成本、月曆與提醒。資料預設儲存在瀏覽器，可匯入舊版 ZIP 備份。

## 2.0 功能

- 彩色插畫、極簡線條、純文字經典色塊三種介面
- 養車成本總表，支援年度、自訂日期與全部累計
- 繁中、英文、日文介面，可匯入 JSON 語言包
- 地區與單位可獨立設定，非台幣幣別依手動輸入的匯率換算
- Google Drive 登入、手動備份與還原

## 開發與預覽

```sh
npm ci
npm test
npm run dev
```

使用 Vite 顯示的根網址開啟 App。舊的 `/app/` 連結會自動轉到根網址。

## 建置 Cloudflare 測試版

```sh
npm run build
python3 pack.py
```

`pack.py` 產生 `worker.mjs`。Google OAuth 網頁用戶端 ID 由 `VITE_GOOGLE_CLIENT_ID` 設定。測試網址須列入該用戶端的已授權 JavaScript 來源。

[RideWell 2.0 測試站](https://square-hall-182a.hyuming.workers.dev/)
