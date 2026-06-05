// Content script - runs in the context of web pages
// This script extracts text from the webpage and responds to messages from popup.js

console.log('[Content Script] Loaded and ready to receive messages');

/**
 * Extracts meaningful text content from the webpage
 * Handles various article formats and layouts
 */
function extractPageText() {
  // List of selectors that usually contain main content
  const contentSelectors = [
    'article',
    '[role="main"]',
    '.post-content',
    '.entry-content',
    '.article-content',
    '.article-body',
    '.post-body',
    '.content-main',
    '.blog-post',
    '.blog-content',
    '.story-body',
    '.story-content',
    '.GhostPost',
    '[data-testid="content"]',
    '.main',
    'main',
  ];

  // Try to find main content using selectors
  let contentElement = null;
  for (const selector of contentSelectors) {
    contentElement = document.querySelector(selector);
    if (contentElement && contentElement.innerText && contentElement.innerText.length > 200) {
      console.log('[Content Script] Found content using selector:', selector);
      break;
    }
  }

  // Fallback to body if nothing found
  if (!contentElement || (contentElement.innerText && contentElement.innerText.length < 200)) {
    contentElement = document.body;
  }

  // Extract text and clean it up
  let text = contentElement.innerText || contentElement.textContent || '';
  
  // Remove extra whitespace and normalize
  text = text
    .replace(/\s+/g, ' ')
    .replace(/\n\s*\n/g, '\n')
    .trim();

  return text;
}

// Listen for messages from popup.js
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log('[Content Script] Received message:', request);

  if (request.type === 'GET_ARTICLE_TEXT') {
    try {
      const text = extractPageText();

      if (!text || text.trim().length === 0) {
        console.warn('[Content Script] No text extracted from page');
        sendResponse({ text: '' });
        return;
      }

      console.log('[Content Script] Extracted text length:', text.length);
      sendResponse({ text: text });
    } catch (error) {
      console.error('[Content Script] Error extracting text:', error);
      sendResponse({ text: '', error: error.message });
    }
  } else {
    console.warn('[Content Script] Unknown message type:', request.type);
    sendResponse({ error: 'Unknown message type' });
  }

  return true;
});

console.log('[Content Script] Ready to extract article text');
