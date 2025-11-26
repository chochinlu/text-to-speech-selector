// Background Service Worker - 負責建立右鍵選單

// 當擴充功能安裝或更新時執行
chrome.runtime.onInstalled.addListener(() => {
  console.log('Text-to-Speech Selector 已安裝');

  // 建立美式英語朗讀選單
  chrome.contextMenus.create({
    id: 'tts-us',
    title: '🔊 用美式英語朗讀 (US)',
    contexts: ['selection']  // 只在選取文字時顯示
  });

  // 建立英式英語朗讀選單
  chrome.contextMenus.create({
    id: 'tts-uk',
    title: '🔊 用英式英語朗讀 (UK)',
    contexts: ['selection']  // 只在選取文字時顯示
  });
});

// 監聽右鍵選單點擊事件
chrome.contextMenus.onClicked.addListener((info, tab) => {
  // 確認有選取文字
  if (!info.selectionText) {
    return;
  }

  // 決定使用哪種語言
  let voiceType = '';
  if (info.menuItemId === 'tts-us') {
    voiceType = 'en-US';
  } else if (info.menuItemId === 'tts-uk') {
    voiceType = 'en-GB';
  } else {
    return;
  }

  // 傳送訊息給 content script 開始朗讀
  // 不傳文字內容，讓 content script 自己從 DOM 中提取
  chrome.tabs.sendMessage(tab.id, {
    action: 'speak',
    voiceType: voiceType
  }).catch(error => {
    console.error('無法傳送訊息給 content script:', error);
  });
});
