// file: src/contentScript.ts
import TurndownService from 'turndown';
import * as turndownPluginGfm from 'turndown-plugin-gfm';

type ChatMessageRole = 'user' | 'assistant' | 'system' | 'other';

interface ChatMessage {
  role: ChatMessageRole;
  markdown: string;
}

// ---- Turndown setup ----
const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
});

if (turndownPluginGfm && (turndownPluginGfm as any).gfm) {
  turndown.use((turndownPluginGfm as any).gfm);
}

turndown.remove('style');
turndown.remove('script');

// ---- Main entry points ----
chrome.runtime.onMessage.addListener((message, _sender, _sendResponse) => {
  if (message?.type === 'EXPORT_CHAT_AS_MARKDOWN') {
    runExport();
  }
});

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    injectExportButton();
  });
} else {
  injectExportButton();
}

// ---- Export workflow ----
function runExport(): void {
  try {
    const chatMessages = extractChatMessages();
    const markdown = buildMarkdownDocument(chatMessages);
    triggerDownload(markdown);
  } catch (error) {
    console.error('[ChatExport] Failed to export chat:', error);
  }
}

// ---- UI injection ----
function injectExportButton(): void {
  if (!document.body) return;
  const existing = document.getElementById('chat-export-markdown-button');
  if (existing) return;

  const button = document.createElement('button');
  button.id = 'chat-export-markdown-button';
  button.textContent = 'Export chat as Markdown';

  Object.assign(button.style, {
    position: 'fixed',
    bottom: '16px',
    right: '16px',
    zIndex: '999999',
    padding: '8px 12px',
    borderRadius: '6px',
    border: 'none',
    fontSize: '13px',
    cursor: 'pointer',
    backgroundColor: '#10a37f',
    color: '#ffffff',
    boxShadow: '0 2px 6px rgba(0, 0, 0, 0.25)',
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  });

  button.addEventListener('mouseenter', () => (button.style.opacity = '0.9'));
  button.addEventListener('mouseleave', () => (button.style.opacity = '1'));
  button.addEventListener('click', () => runExport());

  document.body.appendChild(button);
}

// ---- DOM extraction ----
function extractChatMessages(): ChatMessage[] {
  const messages: ChatMessage[] = [];
  const allNodes = Array.from(document.querySelectorAll<HTMLElement>('[data-message-author-role]'));

  if (allNodes.length === 0) {
    console.warn('[ChatExport] No message nodes with data-message-author-role found');
    return [];
  }

  const topLevelNodes = allNodes.filter((node) => {
    const parentWithRole = node.parentElement?.closest('[data-message-author-role]');
    return !parentWithRole;
  });

  topLevelNodes.forEach((node) => {
    const roleAttr = node.getAttribute('data-message-author-role') || '';
    const role = mapRole(roleAttr);

    const html = getSanitizedHtmlForNode(node);
    let markdown = turndown.turndown(html);
    markdown = cleanMessageMarkdown(markdown);

    if (!markdown.trim()) return;

    messages.push({ role, markdown });
  });

  return deduplicateMessagesMarkdown(messages);
}

function getSanitizedHtmlForNode(node: HTMLElement): string {
  const clone = node.cloneNode(true) as HTMLElement;

  removeNonContentElements(clone);

  const nestedOrderedLists = clone.querySelectorAll('ol ol, ul ol');
  nestedOrderedLists.forEach((ol) => {
    const ul = document.createElement('ul');
    while (ol.firstChild) {
      ul.appendChild(ol.firstChild);
    }
    ol.parentNode?.replaceChild(ul, ol);
  });

  return clone.innerHTML;
}

function removeNonContentElements(root: HTMLElement): void {
  const nonContentSelectors = ['button', '[role="button"]', '[data-testid="prompt-stats"]'];
  root.querySelectorAll(nonContentSelectors.join(',')).forEach((element) => {
    const el = element as HTMLElement;
    if (!el.closest('.markdown')) {
      el.remove();
    }
  });

  root.querySelectorAll('[data-state]').forEach((element) => {
    const el = element as HTMLElement;
    if (!el.closest('.markdown') && !el.closest('pre, code')) {
      el.remove();
    }
  });
}

// ---- Helpers ----
function mapRole(roleAttr: string | null): ChatMessageRole {
  switch (roleAttr) {
    case 'user':
      return 'user';
    case 'assistant':
      return 'assistant';
    case 'system':
      return 'system';
    default:
      return 'other';
  }
}

function deduplicateMessagesMarkdown(messages: ChatMessage[]): ChatMessage[] {
  const result: ChatMessage[] = [];
  let last = '';
  for (const msg of messages) {
    if (msg.markdown === last) continue;
    last = msg.markdown;
    result.push(msg);
  }
  return result;
}

function cleanMessageMarkdown(md: string): string {
  if (!md) return '';
  let cleaned = md;

  const metadataPatterns: RegExp[] = [
    /Nachgedacht\s+für\s+\d+\s*(Sekunden|s|seconds)?/gi,
    /Thinking\s+for\s+\d+\s*seconds?/gi,
    /^ChatGPT\s*\d*\s*Thinking.*$/gim,
    /^Gemeinsam nutzen.*$/gim,
    /^Share with others.*$/gim,
  ];

  metadataPatterns.forEach((pattern) => {
    cleaned = cleaned.replace(pattern, '');
  });

  cleaned = cleaned.replace(/\r\n/g, '\n').trim();

  return cleaned;
}

// ---- Markdown builder ----
function buildMarkdownDocument(messages: ChatMessage[]): string {
  const lines: string[] = [];
  const title = document.title || 'Chat Export';
  const url = window.location.href;
  const timestamp = new Date().toISOString();

  lines.push(`# ${escapeMarkdownInline(title)}`);
  // lines.push(`- URL: ${url}`);
  // lines.push(`- Exported at: ${timestamp}`);
  // lines.push('');
  // lines.push('---');
  lines.push('');

  let first = true;
  for (const msg of messages) {
    if (!msg.markdown.trim()) continue;

    if (!first) {
      lines.push('');
      lines.push('');
    }
    first = false;

    if (msg.role === 'user') {
      lines.push('You:');
      lines.push('');
      lines.push(applyBlockquote(msg.markdown));
    } else if (msg.role === 'assistant') {
      lines.push('ChatGPT:');
      lines.push('');
      lines.push(msg.markdown.trim());
    } else {
      lines.push(`${roleToLabel(msg.role)}:`);
      lines.push('');
      lines.push(msg.markdown.trim());
    }
  }

  lines.push('');

  const rawDoc = lines.join('\n');
  return postProcessDocument(rawDoc);
}

/**
 * Turns each line of the user message into a blockquote.
 */
function applyBlockquote(text: string): string {
  return text
    .split('\n')
    .map((line) => (line.trim() ? `> ${line}` : '>'))
    .join('\n');
}

function roleToLabel(role: ChatMessageRole): string {
  switch (role) {
    case 'user':
      return 'User';
    case 'assistant':
      return 'ChatGPT';
    case 'system':
      return 'System';
    default:
      return 'Message';
  }
}

function escapeMarkdownInline(text: string): string {
  return text.replace(/([*_`[\]])/g, '\\$1');
}

/**
 * Final clean-up over the document:
 * - collapse consecutive blank lines
 * - avoid blank lines right after role labels or list items
 */
function postProcessDocument(markdown: string): string {
  const lines = markdown.split('\n');
  const result: string[] = [];

  let lastWasBlank = false;

  const isBlank = (line: string) => line.trim() === '';
  const isRoleLabel = (line: string) => line.startsWith('You:') || line.startsWith('ChatGPT:');
  const isListItem = (line: string) => /^\s*[-*+]\s+/.test(line) || /^\s*\d+\.\s+/.test(line);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const blank = isBlank(line);

    if (blank) {
      const prev = result.length > 0 ? result[result.length - 1] : '';

      if (result.length === 0) continue;
      if (isRoleLabel(prev) || isListItem(prev)) continue;
      if (lastWasBlank) continue;

      lastWasBlank = true;
      result.push('');
    } else {
      lastWasBlank = false;
      result.push(line);
    }
  }

  while (result.length > 0 && isBlank(result[result.length - 1])) {
    result.pop();
  }

  return result.join('\n');
}

// ---- Download ----
function triggerDownload(markdown: string): void {
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const fileName = buildFileName();

  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  URL.revokeObjectURL(url);
}

function buildFileName(): string {
  const title = document.title || 'Chat Export';
  // const currentUrl = new URL(window.location.href);
  // const hostPart = currentUrl.hostname.replace(/\./g, '-');
  // const now = new Date();
  // const iso = now.toISOString().replace(/[:]/g, '-').split('.')[0];
  //return `${hostPart}-chat-${iso}.md`;
  return `${escapeMarkdownInline(title)}.md`;
}
