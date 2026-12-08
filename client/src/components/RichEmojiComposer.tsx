import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { CustomEmoji } from '../api';
import { getCachedCustomEmojis, subscribeCustomEmojis } from './EmojiPickerModal';

export interface RichEmojiComposerHandle {
  focus: () => void;
  insertToken: (token: string) => void;
  replaceRange: (start: number, end: number, replacement: string) => void;
}

interface RichEmojiComposerProps {
  id?: string;
  value: string;
  placeholder?: string;
  maxLength?: number;
  autoFocus?: boolean;
  singleLine?: boolean;
  className?: string;
  style?: React.CSSProperties;
  onChange: (nextValue: string, caretOffset: number) => void;
  onCaretChange?: (value: string, caretOffset: number) => void;
  onBlur?: () => void;
  onEscape?: () => void;
}

function serializeNodes(root: HTMLElement): string {
  let out = '';
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += node.textContent || '';
      return;
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      if (el.tagName === 'IMG') {
        const sc = el.getAttribute('data-shortcode');
        if (sc) out += sc;
        return;
      }
      if (el.tagName === 'BR') {
        out += '\n';
        return;
      }
      if ((el.tagName === 'DIV' || el.tagName === 'P') && out.length > 0 && !out.endsWith('\n')) {
        out += '\n';
      }
      el.childNodes.forEach(walk);
    }
  };
  root.childNodes.forEach(walk);
  return out.replace(/\u00a0/g, ' ');
}

function getCaretOffset(root: HTMLElement): number {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return serializeNodes(root).length;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.endContainer)) return serializeNodes(root).length;

  const pre = range.cloneRange();
  pre.selectNodeContents(root);
  pre.setEnd(range.endContainer, range.endOffset);
  const frag = pre.cloneContents();
  const temp = document.createElement('div');
  temp.appendChild(frag);
  return serializeNodes(temp).length;
}

function createEmojiImg(emoji: CustomEmoji): HTMLImageElement {
  const img = document.createElement('img');
  img.src = emoji.image_url;
  img.alt = '';
  img.setAttribute('data-shortcode', `:${emoji.shortcode}:`);
  img.draggable = false;
  img.style.width = '20px';
  img.style.height = '20px';
  img.style.objectFit = 'contain';
  img.style.verticalAlign = 'text-bottom';
  img.style.display = 'inline-block';
  img.style.margin = '0 2px';
  img.style.userSelect = 'none';
  img.style.webkitUserSelect = 'none';
  (img.style as unknown as Record<string, string>).webkitTouchCallout = 'none';
  return img;
}

function renderValueIntoElement(root: HTMLElement, value: string, emojiMap: Map<string, CustomEmoji>) {
  root.innerHTML = '';
  if (!value) return;
  const parts = value.split(/(:[a-zA-Z0-9_]{2,24}:)/g);
  for (const part of parts) {
    if (!part) continue;
    const match = part.match(/^:([a-zA-Z0-9_]{2,24}):$/);
    if (match) {
      const custom = emojiMap.get(match[1].toLowerCase());
      if (custom) {
        root.appendChild(createEmojiImg(custom));
        continue;
      }
    }
    const lines = part.split('\n');
    lines.forEach((line, idx) => {
      if (idx > 0) root.appendChild(document.createElement('br'));
      if (line) root.appendChild(document.createTextNode(line));
    });
  }
}

function setCaretAtOffset(root: HTMLElement, targetOffset: number) {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  let remaining = targetOffset;
  let placed = false;

  const walk = (node: Node) => {
    if (placed) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const len = (node.textContent || '').length;
      if (remaining <= len) {
        range.setStart(node, Math.max(0, remaining));
        range.collapse(true);
        placed = true;
        return;
      }
      remaining -= len;
      return;
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      if (el.tagName === 'IMG') {
        const len = (el.getAttribute('data-shortcode') || '').length;
        if (remaining <= len) {
          const parent = el.parentNode!;
          const idx = Array.prototype.indexOf.call(parent.childNodes, el) + (remaining > 0 ? 1 : 0);
          range.setStart(parent, idx);
          range.collapse(true);
          placed = true;
          return;
        }
        remaining -= len;
        return;
      }
      if (el.tagName === 'BR') {
        if (remaining <= 1) {
          const parent = el.parentNode!;
          const idx = Array.prototype.indexOf.call(parent.childNodes, el) + 1;
          range.setStart(parent, idx);
          range.collapse(true);
          placed = true;
          return;
        }
        remaining -= 1;
        return;
      }
      el.childNodes.forEach(walk);
    }
  };

  walk(root);
  if (!placed) {
    range.selectNodeContents(root);
    range.collapse(false);
  }
  sel.removeAllRanges();
  sel.addRange(range);
}

export const RichEmojiComposer = forwardRef<RichEmojiComposerHandle, RichEmojiComposerProps>(
  ({ id, value, placeholder = "What's happening?", maxLength = 500, autoFocus = false, singleLine = false, className, style, onChange, onCaretChange, onBlur, onEscape }, ref) => {
    const editorRef = useRef<HTMLDivElement | null>(null);
    const [customEmojis, setCustomEmojis] = useState<CustomEmoji[]>(() => getCachedCustomEmojis());
    const lastSerializedRef = useRef<string>(value);

    useEffect(() => subscribeCustomEmojis(setCustomEmojis), []);

    const emojiMap = new Map<string, CustomEmoji>();
    for (const em of customEmojis) {
      if (em && em.shortcode) emojiMap.set(em.shortcode.toLowerCase(), em);
    }

    useEffect(() => {
      const el = editorRef.current;
      if (!el) return;
      if (value !== lastSerializedRef.current || (value && el.childNodes.length === 0)) {
        renderValueIntoElement(el, value, emojiMap);
        lastSerializedRef.current = value;
      }
      if (!value && el.innerHTML !== '') {
        el.innerHTML = '';
        lastSerializedRef.current = '';
      }
    }, [value, customEmojis]);

    useEffect(() => {
      if (autoFocus) {
        window.requestAnimationFrame(() => {
          const el = editorRef.current;
          if (!el) return;
          el.focus();
          const len = serializeNodes(el).length;
          if (len > 0) setCaretAtOffset(el, len);
        });
      }
    }, [autoFocus]);

    const syncFromDom = (convertTypedShortcodes: boolean) => {
      const el = editorRef.current;
      if (!el) return;
      let serialized = serializeNodes(el);
      if (singleLine && /[\r\n]/.test(serialized)) {
        serialized = serialized.replace(/[\r\n]+/g, ' ');
        const caret = Math.min(getCaretOffset(el), serialized.length);
        renderValueIntoElement(el, serialized, emojiMap);
        setCaretAtOffset(el, caret);
      }
      if (serialized.length > maxLength) {
        serialized = serialized.slice(0, maxLength);
        const caret = Math.min(getCaretOffset(el), maxLength);
        renderValueIntoElement(el, serialized, emojiMap);
        setCaretAtOffset(el, caret);
      } else if (convertTypedShortcodes && /:([a-zA-Z0-9_]{2,24}):/.test(serialized)) {
        const caret = getCaretOffset(el);
        const hasMatch = Array.from(serialized.matchAll(/:([a-zA-Z0-9_]{2,24}):/g)).some((m) =>
          emojiMap.has(m[1].toLowerCase())
        );
        if (hasMatch && el.querySelectorAll('img').length < (serialized.match(/:([a-zA-Z0-9_]{2,24}):/g)?.length || 0)) {
          renderValueIntoElement(el, serialized, emojiMap);
          setCaretAtOffset(el, caret);
        }
      }
      lastSerializedRef.current = serialized;
      onChange(serialized, getCaretOffset(el));
    };

    useImperativeHandle(ref, () => ({
      focus: () => {
        const el = editorRef.current;
        if (!el) return;
        el.focus();
        const len = serializeNodes(el).length;
        if (len > 0) setCaretAtOffset(el, len);
      },
      insertToken: (token: string) => {
        const el = editorRef.current;
        if (!el) return;
        const current = serializeNodes(el);
        const prefix = current && !current.endsWith(' ') && !current.endsWith('\n') ? ' ' : '';
        const next = `${current}${prefix}${token} `.slice(0, maxLength);
        renderValueIntoElement(el, next, emojiMap);
        lastSerializedRef.current = next;
        onChange(next, next.length);
        window.requestAnimationFrame(() => {
          el.focus();
          setCaretAtOffset(el, next.length);
        });
      },
      replaceRange: (start: number, end: number, replacement: string) => {
        const el = editorRef.current;
        if (!el) return;
        const current = serializeNodes(el);
        const next = (current.slice(0, start) + replacement + current.slice(end)).slice(0, maxLength);
        const nextCaret = Math.min(start + replacement.length, next.length);
        renderValueIntoElement(el, next, emojiMap);
        lastSerializedRef.current = next;
        onChange(next, nextCaret);
        window.requestAnimationFrame(() => {
          el.focus();
          setCaretAtOffset(el, nextCaret);
        });
      },
    }));

    return (
      <div
        ref={editorRef}
        id={id}
        contentEditable
        role="textbox"
        aria-multiline={singleLine ? 'false' : 'true'}
        data-placeholder={placeholder}
        className={className || 'composer-textarea boo-rich-composer'}
        style={{
          fontSize: 17,
          lineHeight: 1.45,
          minHeight: singleLine ? 46 : 34,
          width: '100%',
          padding: 0,
          outline: 'none',
          whiteSpace: singleLine ? 'nowrap' : 'pre-wrap',
          overflowX: singleLine ? 'auto' : undefined,
          overflowY: singleLine ? 'hidden' : undefined,
          wordBreak: singleLine ? 'normal' : 'break-word',
          ...style,
        }}
        onInput={() => syncFromDom(true)}
        onKeyDown={(e) => {
          if (singleLine && e.key === 'Enter') {
            e.preventDefault();
          }
        }}
        onClick={() => {
          const el = editorRef.current;
          if (el) onCaretChange?.(serializeNodes(el), getCaretOffset(el));
        }}
        onKeyUp={(e) => {
          if (e.key === 'Escape') {
            onEscape?.();
            return;
          }
          const el = editorRef.current;
          if (el) onCaretChange?.(serializeNodes(el), getCaretOffset(el));
        }}
        onCopy={(e) => {
          const sel = window.getSelection();
          if (!sel || sel.rangeCount === 0) return;
          const frag = sel.getRangeAt(0).cloneContents();
          const temp = document.createElement('div');
          temp.appendChild(frag);
          if (temp.querySelector('img[data-shortcode]')) {
            temp.querySelectorAll('img[data-shortcode]').forEach((img) => img.remove());
            e.preventDefault();
            e.clipboardData.setData('text/plain', temp.textContent || '');
          }
        }}
        onPaste={(e) => {
          e.preventDefault();
          const raw = e.clipboardData.getData('text/plain');
          const text = singleLine ? raw.replace(/[\r\n]+/g, ' ') : raw;
          document.execCommand('insertText', false, text);
        }}
        onBlur={() => onBlur?.()}
      />
    );
  }
);
