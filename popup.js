// Popup JS - 負責設定介面的互動與儲存

// DOM 元素
const rateSlider = document.getElementById('rate');
const pitchSlider = document.getElementById('pitch');
const volumeSlider = document.getElementById('volume');
const rateValue = document.getElementById('rate-value');
const pitchValue = document.getElementById('pitch-value');
const volumeValue = document.getElementById('volume-value');
const resetBtn = document.getElementById('reset-btn');
const floatingToolbarToggle = document.getElementById('floating-toolbar-toggle');

// 預設值
const DEFAULT_SETTINGS = {
  rate: 1.0,
  pitch: 1.0,
  volume: 1.0,
  enableFloatingToolbar: true
};

// 載入已儲存的設定
function loadSettings() {
  chrome.storage.sync.get(['rate', 'pitch', 'volume', 'enableFloatingToolbar'], (result) => {
    // 語速
    if (result.rate !== undefined) {
      rateSlider.value = result.rate;
      updateRateDisplay(result.rate);
    }

    // 音高
    if (result.pitch !== undefined) {
      pitchSlider.value = result.pitch;
      updatePitchDisplay(result.pitch);
    }

    // 音量
    if (result.volume !== undefined) {
      volumeSlider.value = result.volume;
      updateVolumeDisplay(result.volume);
    }

    // 浮動工具列
    if (result.enableFloatingToolbar !== undefined) {
      floatingToolbarToggle.checked = result.enableFloatingToolbar;
    } else {
      floatingToolbarToggle.checked = true; // 預設啟用
    }
  });
}

// 更新語速顯示
function updateRateDisplay(value) {
  rateValue.textContent = `${parseFloat(value).toFixed(1)}x`;
}

// 更新音高顯示
function updatePitchDisplay(value) {
  pitchValue.textContent = `${parseFloat(value).toFixed(1)}x`;
}

// 更新音量顯示
function updateVolumeDisplay(value) {
  const percentage = Math.round(parseFloat(value) * 100);
  volumeValue.textContent = `${percentage}%`;
}

// 儲存設定
function saveSetting(key, value) {
  // 根據值的類型決定如何處理
  let savedValue;

  if (typeof value === 'boolean') {
    // 布林值直接儲存
    savedValue = value;
  } else if (typeof value === 'number') {
    // 數值直接儲存
    savedValue = value;
  } else if (typeof value === 'string') {
    // 字串嘗試轉換為數值（用於滑桿的字串值）
    savedValue = parseFloat(value);
  } else {
    // 其他類型直接儲存
    savedValue = value;
  }

  chrome.storage.sync.set({ [key]: savedValue }, () => {
    console.log(`已儲存 ${key}:`, savedValue);
  });
}

// 監聽語速滑桿變化
rateSlider.addEventListener('input', (e) => {
  const value = e.target.value;
  updateRateDisplay(value);
  saveSetting('rate', value);
});

// 監聽音高滑桿變化
pitchSlider.addEventListener('input', (e) => {
  const value = e.target.value;
  updatePitchDisplay(value);
  saveSetting('pitch', value);
});

// 監聽音量滑桿變化
volumeSlider.addEventListener('input', (e) => {
  const value = e.target.value;
  updateVolumeDisplay(value);
  saveSetting('volume', value);
});

// 重設為預設值
resetBtn.addEventListener('click', () => {
  // 更新滑桿
  rateSlider.value = DEFAULT_SETTINGS.rate;
  pitchSlider.value = DEFAULT_SETTINGS.pitch;
  volumeSlider.value = DEFAULT_SETTINGS.volume;

  // 更新顯示
  updateRateDisplay(DEFAULT_SETTINGS.rate);
  updatePitchDisplay(DEFAULT_SETTINGS.pitch);
  updateVolumeDisplay(DEFAULT_SETTINGS.volume);

  // 儲存到 storage
  chrome.storage.sync.set(DEFAULT_SETTINGS, () => {
    console.log('已重設為預設值');

    // 視覺回饋
    resetBtn.textContent = '✓ 已重設';
    resetBtn.style.background = 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)';

    setTimeout(() => {
      resetBtn.textContent = '重設為預設值';
      resetBtn.style.background = '';
    }, 1500);
  });
});

// 監聽浮動工具列開關變化
floatingToolbarToggle.addEventListener('change', (e) => {
  const enabled = e.target.checked;
  saveSetting('enableFloatingToolbar', enabled);
  console.log(`浮動工具列已${enabled ? '啟用' : '停用'}`);
});

// 頁面載入時載入設定
document.addEventListener('DOMContentLoaded', loadSettings);
