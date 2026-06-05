// Background service worker for MV3
// Handles background operations and message relay

console.log('[Background] Service worker initialized');

// Listen for installation
chrome.runtime.onInstalled.addListener((details) => {
  console.log('[Background] Extension installed/updated:', details.reason);
  
  // Check for API key on first install
  chrome.storage.sync.get(['geminiApiKey'], (res) => {
    if (!res.geminiApiKey && details.reason === 'install') {
      console.log('[Background] No API key found, opening options page');
      chrome.runtime.openOptionsPage();
    }
  });
});

// Optional: Monitor tab changes
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url) {
    const invalidPatterns = ['chrome://', 'chrome-extension://', 'edge://', 'about:', 'data:', 'file://'];
    const isInvalid = invalidPatterns.some(pattern => tab.url.startsWith(pattern));
    
    if (!isInvalid) {
      console.log('[Background] Tab loaded, content script auto-injected:', tab.url);
    }
  }
});