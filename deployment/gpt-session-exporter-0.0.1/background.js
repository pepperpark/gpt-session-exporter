// src/background.ts
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) {
    return;
  }
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "EXPORT_CHAT_AS_MARKDOWN" });
  } catch (error) {
    console.error("Failed to send export message:", error);
  }
});
//# sourceMappingURL=background.js.map
