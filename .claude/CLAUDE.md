# Text-to-Speech Selector - 專案說明

Chrome 擴充功能，提供快速便捷的英語文字朗讀功能。

## 專案架構

### 核心檔案職責

```
text-to-speech-selector/
├── manifest.json          # 擴充功能配置
├── background.js          # 背景服務：建立右鍵選單
├── content_script.js      # 內容腳本：語音朗讀、浮動工具列、高亮
├── content_script.css     # 內容腳本樣式：高亮、控制條、浮動工具列
├── popup.html            # 設定介面 UI
├── popup.js              # 設定介面邏輯
└── popup.css             # 設定介面樣式
```

### 資料流程

**方式一：浮動工具列**
```
選取文字 → mouseup 事件（延遲 300ms）
         → extractTextFromSelection() 提取並儲存文字
         → showFloatingToolbar() 顯示 US/UK 按鈕
         → 點擊按鈕
         → handleSpeakWithSegments(voiceType, savedTextSegments)
         → 朗讀
```

**方式二：右鍵選單**
```
選取文字 → 右鍵選單
         → background.js 傳送訊息
         → content_script.js 收到訊息
         → handleSpeak(voiceType)
         → extractTextFromSelection() 即時提取文字
         → 朗讀
```

## 關鍵設計決策

### 1. 浮動工具列必須預先提取文字

**問題：** 點擊浮動工具列按鈕時，選取範圍可能已被清除

**解決方案：**
- 在 `showFloatingToolbar()` 時就呼叫 `extractTextFromSelection()` 並儲存到 `savedTextSegments`
- 按鈕點擊時使用 `handleSpeakWithSegments()` 直接使用儲存的文字片段
- 避免在點擊時才提取，那時選取已經不存在

### 2. DOM 結構智慧分段

**問題：** 使用 `info.selectionText` 會丟失 HTML 結構（條列、段落等）

**解決方案：**
- 使用 `extractTextFromSelection()` 從 DOM 遍歷提取文字
- 在 `<li>`, `<p>`, `<br>` 等元素處強制分段
- 每個條列項目獨立朗讀，一行一行有停頓

### 3. 高亮避免破壞 DOM 結構

**問題：** `extractContents()` 會移除原始內容，破壞 HTML 結構

**解決方案：**
- 先嘗試 `surroundContents()`（簡單情況）
- 失敗時使用 `addHighlightByTextNodes()` 遍歷文字節點
- 逐一包裹而不是一次性提取，保持元素結構完整

### 4. 浮動工具列定位策略

**優先上方顯示：** 與控制條（優先下方）相反，避免兩者重疊
- z-index: 2147483646（比控制條低一層）
- 智慧降級：上方空間不足時才顯示在下方

### 5. 設定即時同步

**問題：** popup.js 修改設定後，content_script.js 不會立即知道

**解決方案：**
- 使用 `chrome.storage.onChanged` 監聽器
- 設定變更時即時更新全域變數
- 關閉浮動工具列時立即隱藏已顯示的工具列

## 重要陷阱與解決方案

### ⚠️ saveSetting() 函數類型處理

**陷阱：** 原本的 `saveSetting()` 對所有值使用 `parseFloat()`
```javascript
// ❌ 錯誤：parseFloat(true) = NaN
chrome.storage.sync.set({ [key]: parseFloat(value) }, ...)
```

**正確做法：**
```javascript
// ✅ 根據類型處理
if (typeof value === 'boolean') savedValue = value;
else if (typeof value === 'number') savedValue = value;
else if (typeof value === 'string') savedValue = parseFloat(value);
```

### ⚠️ 選取範圍的生命週期

**陷阱：** 選取範圍在用戶點擊其他地方後會消失

**解決方案：**
- 浮動工具列：顯示時就提取並儲存文字
- 右鍵選單：收到訊息後立即提取（選取還在）
- 高亮：在清除選取前先儲存位置（`saveSelectionPosition()`）

### ⚠️ 事件觸發順序

**mouseup → selectionchange → click**

- `mouseup` 延遲 300ms 顯示工具列（避免誤觸）
- `selectionchange` 取消延遲計時器（選取變更時）
- 點擊工具列按鈕前選取可能已被清除

## 開發注意事項

### 編碼風格
- 函數使用駝峰命名法（camelCase）
- 全域變數在檔案開頭集中宣告
- 重要邏輯加上清楚的中文註解
- 使用 `// ===` 分隔不同功能區塊

### 設計原則
- **共存模式：** 浮動工具列與右鍵選單完全獨立，互不影響
- **函數重用：** 盡可能重用現有函數（如 `addHighlight()`, `showControlBar()`）
- **防止衝突：** 正在朗讀時不顯示新的浮動工具列
- **即時回饋：** 設定變更立即生效，無需重新載入

### 測試檢查清單
- [ ] 選取文字 300ms 後顯示浮動工具列
- [ ] 點擊 US/UK 按鈕正確朗讀
- [ ] 條列項目一行一行朗讀（有停頓）
- [ ] 高亮不會破壞網頁排版
- [ ] 設定頁面開關即時生效
- [ ] 與右鍵選單功能不衝突
- [ ] 正在朗讀時不顯示新工具列

## 常見任務

### 新增語音選項
1. 在 `background.js` 新增右鍵選單項目
2. 在 `showFloatingToolbar()` 新增按鈕 HTML
3. 綁定事件呼叫 `handleSpeakWithSegments(voiceType, savedTextSegments)`
4. 在 `selectVoice()` 新增語音匹配邏輯

### 修改浮動工具列樣式
編輯 `content_script.css` 的 `.tts-floating-toolbar` 區塊
- 顏色：使用紫色漸層主題 `#667eea` → `#764ba2`
- 動畫：使用 `cubic-bezier(0.34, 1.56, 0.64, 1)` 創造彈跳效果

### 新增設定選項
1. `popup.html` - 新增 UI 元素
2. `popup.css` - 新增樣式
3. `popup.js` - 新增 DOM 引用、載入邏輯、事件監聽器
4. `DEFAULT_SETTINGS` - 新增預設值
5. `content_script.js` - 在 `loadSettings()` 和 `chrome.storage.onChanged` 中處理

## 技術細節

### Chrome API 使用
- `chrome.storage.sync` - 設定儲存與同步
- `chrome.contextMenus` - 右鍵選單
- `chrome.runtime.onMessage` - 訊息傳遞
- `window.speechSynthesis` - Web Speech API

### 關鍵全域變數
```javascript
// content_script.js
let floatingToolbar = null;           // 浮動工具列元素
let savedTextSegments = [];           // 預先提取的文字片段
let enableFloatingToolbar = true;     // 是否啟用浮動工具列
let highlightedRange = null;          // 高亮的範圍
let savedSelectionRect = null;        // 選取位置（用於控制條定位）
```

## 版本歷史

- **v1.0.0** - 初始版本（右鍵選單朗讀）
- **v1.1.0** - 新增淡紫色高亮與智慧定位控制條
- **v1.2.0** - 修復條列項目朗讀與排版問題
- **v1.3.0** - 新增浮動工具列功能

## 授權

個人專案
