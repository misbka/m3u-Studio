'use strict';

/**
 * M3U / M3U8 parser and serializer.
 * Preserves unknown attributes (#EXTINF key="value") and extra lines
 * (#EXTVLCOPT, #KODIPROP, ...) between the #EXTINF and the URL.
 */
(function (global) {
  const fallbackName = () => (global.I18N ? global.I18N.t('noName') : 'Sem nome');

  function parseAttributes(input) {
    const attrs = [];
    const s = String(input || '');
    let i = 0;
    while (i < s.length) {
      while (i < s.length && /\s/.test(s[i])) i++;
      if (i >= s.length) break;
      const keyStart = i;
      while (i < s.length && s[i] !== '=' && !/\s/.test(s[i])) i++;
      const key = s.slice(keyStart, i);
      if (!key) {
        i++;
        continue;
      }
      if (s[i] !== '=') {
        attrs.push({ key, value: '' });
        continue;
      }
      i++;
      let value = '';
      if (s[i] === '"' || s[i] === "'") {
        const quote = s[i++];
        const vStart = i;
        while (i < s.length && s[i] !== quote) i++;
        value = s.slice(vStart, i);
        if (i < s.length) i++;
      } else {
        const vStart = i;
        while (i < s.length && !/\s/.test(s[i])) i++;
        value = s.slice(vStart, i);
      }
      attrs.push({ key, value });
    }
    return attrs;
  }

  function parseExtinf(line) {
    const body = line.slice(8); // after "#EXTINF:"
    let quote = null;
    let comma = -1;
    for (let i = 0; i < body.length; i++) {
      const ch = body[i];
      if (quote) {
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        continue;
      }
      if (ch === ',') {
        comma = i;
        break;
      }
    }
    const left = (comma === -1 ? body : body.slice(0, comma)).trim();
    const name = comma === -1 ? '' : body.slice(comma + 1).trim();

    let duration = -1;
    let attrsStr = '';
    const sp = left.search(/\s/);
    if (sp === -1) {
      if (/^-?\d+(\.\d+)?$/.test(left)) duration = Number(left);
      else attrsStr = left;
    } else {
      const first = left.slice(0, sp);
      if (/^-?\d+(\.\d+)?$/.test(first)) {
        duration = Number(first);
        attrsStr = left.slice(sp + 1);
      } else {
        attrsStr = left;
      }
    }
    return { duration, attrs: parseAttributes(attrsStr), name };
  }

  function attrValue(attrs, key) {
    for (const a of attrs) {
      if (a.key.toLowerCase() === key) return a.value;
    }
    return '';
  }

  function finalizeChannel(pending, url) {
    const attrs = pending.attrs || [];
    const known = {
      'tvg-id': attrValue(attrs, 'tvg-id'),
      'tvg-name': attrValue(attrs, 'tvg-name'),
      'tvg-logo': attrValue(attrs, 'tvg-logo'),
      'group-title': attrValue(attrs, 'group-title')
    };
    const rest = attrs.filter((a) => !(a.key.toLowerCase() in known));
    const group = known['group-title'] || pending.dirGroup || '';
    const name = pending.name || known['tvg-name'] || url || fallbackName();
    return {
      name,
      url: url || '',
      duration: Number.isFinite(pending.duration) ? pending.duration : -1,
      tvgId: known['tvg-id'] || '',
      tvgName: known['tvg-name'] || '',
      tvgLogo: known['tvg-logo'] || '',
      group,
      attrs: rest,
      extras: pending.extras || []
    };
  }

  function parse(text) {
    const source = String(text || '').replace(/^\uFEFF/, '');
    const lines = source.split(/\r\n|\n|\r/);
    const header = [];
    const groups = [];
    const channels = [];
    let pending = null;

    const addGroup = (g) => {
      if (!groups.includes(g)) groups.push(g);
    };

    const finish = (pendingItem, url) => {
      const ch = finalizeChannel(pendingItem, url);
      addGroup(ch.group);
      channels.push(ch);
    };

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;

      if (/^#EXTINF:/i.test(line)) {
        if (pending) finish(pending, '');
        const info = parseExtinf(line);
        pending = {
          duration: info.duration,
          attrs: info.attrs,
          name: info.name,
          extras: [],
          dirGroup: ''
        };
        continue;
      }

      if (line.startsWith('#')) {
        if (pending) {
          if (/^#EXTGRP:/i.test(line)) pending.dirGroup = line.slice(8).trim();
          else pending.extras.push(line);
        } else if (channels.length === 0) {
          header.push(line);
        }
        // Stray comments between channels are ignored.
        continue;
      }

      // Non-comment line: a stream URL.
      if (pending) {
        finish(pending, line);
        pending = null;
      } else if (channels.length > 0 || header.length > 0) {
        // Bare URL without #EXTINF
        finish({ duration: -1, attrs: [], name: line, extras: [], dirGroup: '' }, line);
      } else {
        finish({ duration: -1, attrs: [], name: line, extras: [], dirGroup: '' }, line);
      }
    }
    if (pending) finish(pending, '');

    return { header, groups, channels };
  }

  function escapeAttr(value) {
    return String(value == null ? '' : value)
      .replace(/"/g, "'")
      .replace(/[\r\n]+/g, ' ');
  }

  function serializeChannel(ch) {
    const out = [];
    const attrs = [];
    if (ch.tvgId) attrs.push(`tvg-id="${escapeAttr(ch.tvgId)}"`);
    if (ch.tvgName) attrs.push(`tvg-name="${escapeAttr(ch.tvgName)}"`);
    if (ch.tvgLogo) attrs.push(`tvg-logo="${escapeAttr(ch.tvgLogo)}"`);
    if (ch.group) attrs.push(`group-title="${escapeAttr(ch.group)}"`);
    for (const a of ch.attrs || []) {
      const key = String(a.key || '').trim();
      if (!key) continue;
      attrs.push(`${key}="${escapeAttr(a.value)}"`);
    }
    const duration = Number.isFinite(ch.duration) ? ch.duration : -1;
    const name = String(ch.name || '').replace(/[\r\n]+/g, ' ').trim() || fallbackName();
    out.push(`#EXTINF:${duration}${attrs.length ? ' ' + attrs.join(' ') : ''},${name}`);
    for (const extra of ch.extras || []) {
      const line = String(extra || '').trim();
      if (line) out.push(line);
    }
    if (ch.url) out.push(String(ch.url).trim());
    return out.join('\n');
  }

  function serialize(project) {
    const lines = [];
    const header = (project.headerLines && project.headerLines.length ? project.headerLines : ['#EXTM3U'])
      .map((l) => String(l).trim())
      .filter(Boolean);
    lines.push(...(header.length ? header : ['#EXTM3U']));
    for (const ch of project.channels || []) {
      lines.push(serializeChannel(ch));
    }
    return lines.join('\n') + '\n';
  }

  global.M3UParser = { parse, serialize, parseExtinf, parseAttributes };
})(window);
