(function (global) {
  'use strict';

  const LATEX_ENVS = [
    'equation', 'equation*',
    'align', 'align*', 'aligned',
    'gather', 'gather*', 'gathered',
    'multline', 'multline*',
    'eqnarray', 'eqnarray*',
    'alignat', 'alignat*',
    'flalign', 'flalign*',
    'split', 'cases', 'dcases', 'rcases',
    'matrix', 'pmatrix', 'bmatrix', 'Bmatrix', 'vmatrix', 'Vmatrix',
    'smallmatrix', 'array', 'subarray', 'CD'
  ];

  const ENV_SET = new Set(LATEX_ENVS);

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // --- YAML Frontmatter extraction ---
  function extractFrontmatter(markdown) {
    const normalized = markdown.replace(/^\uFEFF/, '');
    const match = normalized.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
    if (!match) {
      return { frontmatter: null, body: normalized };
    }

    const raw = match[1];
    const body = normalized.slice(match[0].length);
    const meta = {};
    const lines = raw.split(/\r?\n/);
    let currentKey = null;

    for (const line of lines) {
      const listItem = line.match(/^\s*-\s+(.*)$/);
      if (listItem && currentKey) {
        if (!Array.isArray(meta[currentKey])) meta[currentKey] = [];
        meta[currentKey].push(listItem[1].trim().replace(/^["']|["']$/g, ''));
        continue;
      }
      const kv = line.match(/^([A-Za-z0-9_\-\u4e00-\u9fa5]+)\s*:\s*(.*)$/);
      if (kv) {
        const key = kv[1].trim();
        let val = kv[2].trim();
        currentKey = key;
        if (!val) {
          meta[key] = [];
        } else if (val.startsWith('[') && val.endsWith(']')) {
          meta[key] = val
            .slice(1, -1)
            .split(',')
            .map((s) => s.trim().replace(/^["']|["']$/g, ''))
            .filter(Boolean);
        } else {
          meta[key] = val.replace(/^["']|["']$/g, '');
        }
      }
    }

    return {
      frontmatter: Object.keys(meta).length ? meta : null,
      body
    };
  }

  // --- Footnote extraction ---
  function extractFootnotes(text) {
    const defs = new Map();
    const lines = text.split(/\r?\n/);
    const keptLines = [];
    let inFence = false;
    let fenceChar = '';
    let fenceLen = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const fenceMatch = line.match(/^[ ]{0,3}(`{3,}|~{3,})/);
      if (fenceMatch) {
        const marker = fenceMatch[1];
        if (!inFence) {
          inFence = true;
          fenceChar = marker[0];
          fenceLen = marker.length;
        } else if (marker[0] === fenceChar && marker.length >= fenceLen && /^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/.test(line)) {
          inFence = false;
        }
        keptLines.push(line);
        continue;
      }

      if (!inFence) {
        const defMatch = line.match(/^\[\^([^\s\]]+)\]:[ \t]*(.*)$/);
        if (defMatch) {
          const id = defMatch[1];
          const parts = [defMatch[2]];
          while (i + 1 < lines.length && (/^(?:[ ]{2,}|\t)/.test(lines[i + 1]) || lines[i + 1].trim() === '')) {
            if (lines[i + 1].trim() === '') {
              // only consume blank line if next line is indented continuation
              if (i + 2 < lines.length && /^(?:[ ]{2,}|\t)/.test(lines[i + 2])) {
                parts.push('');
                i++;
              } else {
                break;
              }
            } else {
              parts.push(lines[i + 1].replace(/^(?:[ ]{2,4}|\t)/, ''));
              i++;
            }
          }
          defs.set(id, parts.join('\n').trim());
          continue;
        }
      }

      keptLines.push(line);
    }

    return { text: keptLines.join('\n'), footnotes: defs };
  }

  // --- Math Protection Scanner (respects fenced code & inline code spans) ---
  function protectMathAndCode(source) {
    const mathItems = [];
    let out = '';
    const len = source.length;
    let i = 0;

    function addMath(tex, display) {
      const idx = mathItems.length;
      mathItems.push({ tex: tex.trim(), display });
      return `<!--LUMINA_MATH_${idx}-->`;
    }

    function isLineStart(pos) {
      return pos === 0 || source[pos - 1] === '\n';
    }

    function isEscaped(pos) {
      let backslashes = 0;
      let k = pos - 1;
      while (k >= 0 && source[k] === '\\') {
        backslashes++;
        k--;
      }
      return backslashes % 2 === 1;
    }

    while (i < len) {
      // 1. Fenced code block at start of line (optionally inside blockquote > )
      if (isLineStart(i)) {
        const lineEnd = source.indexOf('\n', i);
        const rawLine = lineEnd === -1 ? source.slice(i) : source.slice(i, lineEnd);
        const fenceOpen = rawLine.match(/^([ \t>]*)([`~]{3,})([^\n]*)$/);
        if (fenceOpen) {
          const prefix = fenceOpen[1];
          const fence = fenceOpen[2];
          const info = fenceOpen[3].trim();
          const lang = info.split(/\s+/)[0].toLowerCase();
          const fenceChar = fence[0];
          const fenceLen = fence.length;

          // Scan to closing fence
          let cursor = lineEnd === -1 ? len : lineEnd + 1;
          let blockLines = [];
          let closed = false;
          while (cursor < len) {
            const nextNl = source.indexOf('\n', cursor);
            const curLine = nextNl === -1 ? source.slice(cursor) : source.slice(cursor, nextNl);
            const closeRe = new RegExp(`^[ \\t>]*${fenceChar}{${fenceLen},}[ \\t]*\\r?$`);
            if (closeRe.test(curLine)) {
              cursor = nextNl === -1 ? len : nextNl + 1;
              closed = true;
              break;
            }
            blockLines.push(curLine);
            cursor = nextNl === -1 ? len : nextNl + 1;
          }

          if (closed && (lang === 'math' || lang === 'katex')) {
            const cleanedTex = blockLines
              .map((l) => (prefix.includes('>') ? l.replace(/^[ \t]*>[ \t]?/, '') : l))
              .join('\n');
            out += prefix + addMath(cleanedTex, true) + '\n';
            i = cursor;
            continue;
          } else {
            // Preserve code block verbatim so math scanner doesn't touch it
            out += source.slice(i, cursor);
            i = cursor;
            continue;
          }
        }
      }

      // 2. Inline code span (`...`)
      if (source[i] === '`' && !isEscaped(i)) {
        let ticks = 0;
        while (i + ticks < len && source[i + ticks] === '`') ticks++;
        const closer = '`'.repeat(ticks);
        let search = i + ticks;
        let found = -1;
        while (search < len) {
          const pos = source.indexOf(closer, search);
          if (pos === -1) break;
          // Ensure exact tick count
          if (source[pos - 1] !== '`' && source[pos + ticks] !== '`') {
            found = pos;
            break;
          }
          search = pos + 1;
        }
      if (found !== -1) {
        out += source.slice(i, found + ticks);
        i = found + ticks;
        continue;
      } else {
          out += source.slice(i, i + ticks);
          i += ticks;
          continue;
        }
      }

      // 3. Display math: $$ ... $$
      if (source[i] === '$' && source[i + 1] === '$' && !isEscaped(i)) {
        let end = i + 2;
        let found = -1;
        while (end < len - 1) {
          if (source[end] === '$' && source[end + 1] === '$' && !isEscaped(end)) {
            found = end;
            break;
          }
          end++;
        }
        if (found !== -1) {
          let rawTex = source.slice(i + 2, found);
          // Handle blockquoted multiline math: > $$ \n > x = 1 \n > $$
          if (/\n[ \t]*>/.test(rawTex)) {
            rawTex = rawTex.replace(/\n[ \t]*>[ \t]?/g, '\n');
          }
          out += addMath(rawTex, true);
          i = found + 2;
          continue;
        }
      }

      // 4. Display math: \[ ... \]
      if (source[i] === '\\' && source[i + 1] === '[' && !isEscaped(i)) {
        let end = i + 2;
        let found = -1;
        while (end < len - 1) {
          if (source[end] === '\\' && source[end + 1] === ']' && !isEscaped(end)) {
            found = end;
            break;
          }
          end++;
        }
        if (found !== -1) {
          let rawTex = source.slice(i + 2, found);
          if (/\n[ \t]*>/.test(rawTex)) {
            rawTex = rawTex.replace(/\n[ \t]*>[ \t]?/g, '\n');
          }
          out += addMath(rawTex, true);
          i = found + 2;
          continue;
        }
      }

      // 5. Inline math: \( ... \)
      if (source[i] === '\\' && source[i + 1] === '(' && !isEscaped(i)) {
        let end = i + 2;
        let found = -1;
        while (end < len - 1) {
          if (source[end] === '\\' && source[end + 1] === ')' && !isEscaped(end)) {
            found = end;
            break;
          }
          end++;
        }
        if (found !== -1) {
          const rawTex = source.slice(i + 2, found);
          out += addMath(rawTex, false);
          i = found + 2;
          continue;
        }
      }

      // 6. Bare LaTeX environment: \begin{env} ... \end{env}
      if (source[i] === '\\' && source.startsWith('\\begin{', i) && !isEscaped(i)) {
        const envMatch = source.slice(i).match(/^\\begin\{([A-Za-z*]+)\}/);
        if (envMatch && ENV_SET.has(envMatch[1])) {
          const envName = envMatch[1];
          const beginToken = `\\begin{${envName}}`;
          const endToken = `\\end{${envName}}`;
          let depth = 1;
          let scan = i + beginToken.length;
          let endPos = -1;

          while (scan < len) {
            const nextBegin = source.indexOf(beginToken, scan);
            const nextEnd = source.indexOf(endToken, scan);
            if (nextEnd === -1) break;
            if (nextBegin !== -1 && nextBegin < nextEnd) {
              depth++;
              scan = nextBegin + beginToken.length;
            } else {
              depth--;
              if (depth === 0) {
                endPos = nextEnd + endToken.length;
                break;
              }
              scan = nextEnd + endToken.length;
            }
          }

          if (endPos !== -1) {
            let rawTex = source.slice(i, endPos);
            if (/\n[ \t]*>/.test(rawTex)) {
              rawTex = rawTex.replace(/\n[ \t]*>[ \t]?/g, '\n');
            }
            out += addMath(rawTex, true);
            i = endPos;
            continue;
          }
        }
      }

      // 7. Inline math: $ ... $ (Pandoc/Obsidian safe rules)
      if (source[i] === '$' && source[i + 1] !== '$' && !isEscaped(i)) {
        const nextChar = source[i + 1];
        // Opening $ cannot be followed by whitespace or newline
        if (nextChar && !/[\s]/.test(nextChar)) {
          let end = i + 1;
          let found = -1;
          while (end < len) {
            // Stop at blank line (two consecutive newlines)
            if (source[end] === '\n' && (source[end + 1] === '\n' || (source[end + 1] === '\r' && source[end + 2] === '\n'))) {
              break;
            }
            if (source[end] === '$' && !isEscaped(end)) {
              const prevChar = source[end - 1];
              const afterChar = source[end + 1];
              // Closing $ cannot be preceded by whitespace, cannot be followed by digit (e.g. $50-$120), and cannot be $$
              if (!/[\s]/.test(prevChar) && !(afterChar && /[0-9]/.test(afterChar)) && afterChar !== '$') {
                found = end;
                break;
              }
            }
            end++;
          }
          if (found !== -1) {
            const rawTex = source.slice(i + 1, found);
            // Extra safety: skip pure empty
            if (rawTex.trim().length > 0) {
              out += addMath(rawTex, false);
              i = found + 1;
              continue;
            }
          }
        }
      }

      out += source[i];
      i++;
    }

    return { text: out, mathItems };
  }

  // --- Slug helper supporting Chinese + English ---
  function createSlugger() {
    const counts = new Map();
    return function slugify(text) {
      const base = text
        .toLowerCase()
        .replace(/<[^>]+>/g, '')
        .replace(/[^\w\u4e00-\u9fa5\s-]/g, '')
        .trim()
        .replace(/\s+/g, '-') || 'section';
      const n = counts.get(base) || 0;
      counts.set(base, n + 1);
      return n === 0 ? base : `${base}-${n}`;
    };
  }

  // --- Render Frontmatter Card ---
  function renderFrontmatterHtml(meta) {
    if (!meta) return '';
    const title = meta.title || '';
    const author = meta.author || meta.authors || '';
    const date = meta.date || meta.updated || '';
    const tags = Array.isArray(meta.tags)
      ? meta.tags
      : (typeof meta.tags === 'string' && meta.tags ? [meta.tags] : []);

    const otherEntries = Object.entries(meta).filter(
      ([k]) => !['title', 'author', 'authors', 'date', 'updated', 'tags'].includes(k)
    );

    if (!title && !author && !date && tags.length === 0 && otherEntries.length === 0) {
      return '';
    }

    let html = '<header class="doc-frontmatter">';
    if (title) {
      html += `<div class="fm-title">${escapeHtml(title)}</div>`;
    }
    const metaBits = [];
    if (author) metaBits.push(`<span class="fm-item"><span class="fm-label">作者</span>${escapeHtml(Array.isArray(author) ? author.join(', ') : author)}</span>`);
    if (date) metaBits.push(`<span class="fm-item"><span class="fm-label">日期</span>${escapeHtml(date)}</span>`);
    for (const [k, v] of otherEntries.slice(0, 4)) {
      const displayVal = Array.isArray(v) ? v.join(', ') : String(v);
      if (displayVal) {
        metaBits.push(`<span class="fm-item"><span class="fm-label">${escapeHtml(k)}</span>${escapeHtml(displayVal)}</span>`);
      }
    }
    if (metaBits.length) {
      html += `<div class="fm-meta">${metaBits.join('<span class="fm-sep">·</span>')}</div>`;
    }
    if (tags.length) {
      html += `<div class="fm-tags">${tags.map((t) => `<span class="fm-tag"># ${escapeHtml(t)}</span>`).join('')}</div>`;
    }
    html += '</header>';
    return html;
  }

  // --- Callout icons ---
  const CALLOUT_MAP = {
    NOTE: {
      label: '说明',
      cls: 'callout-note',
      icon: '<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor"><path d="M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/></svg>'
    },
    TIP: {
      label: '提示',
      cls: 'callout-tip',
      icon: '<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor"><path d="M8 1.5c-2.363 0-4 1.69-4 3.75 0 .984.424 1.625.984 2.304l.214.253c.223.264.47.556.673.848.284.411.537.896.621 1.49a.75.75 0 0 1-1.484.211c-.04-.282-.163-.547-.37-.847a8.456 8.456 0 0 0-.542-.68c-.084-.1-.173-.205-.268-.32C3.201 7.75 2.5 6.766 2.5 5.25 2.5 2.31 4.863 0 8 0s5.5 2.31 5.5 5.25c0 1.516-.701 2.5-1.328 3.259-.095.115-.184.22-.268.319-.207.245-.383.453-.541.681-.208.3-.33.565-.37.847a.751.751 0 0 1-1.485-.212c.084-.593.337-1.078.621-1.489.203-.292.45-.584.673-.848.075-.088.147-.173.213-.253.561-.679.985-1.32.985-2.304 0-2.06-1.637-3.75-4-3.75ZM5.75 12h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1 0-1.5ZM6 15.25a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-2.5a.75.75 0 0 1-.75-.75Z"/></svg>'
    },
    IMPORTANT: {
      label: '重要',
      cls: 'callout-important',
      icon: '<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor"><path d="M0 1.75C0 .784.784 0 1.75 0h12.5C15.216 0 16 .784 16 1.75v9.5A1.75 1.75 0 0 1 14.25 13H8.06l-2.573 2.573A1.458 1.458 0 0 1 3 14.543V13H1.75A1.75 1.75 0 0 1 0 11.25Zm1.75-.25a.25.25 0 0 0-.25.25v9.5c0 .138.112.25.25.25h2a.75.75 0 0 1 .75.75v2.19l2.72-2.72a.749.749 0 0 1 .53-.22h6.5a.25.25 0 0 0 .25-.25v-9.5a.25.25 0 0 0-.25-.25Zm7 2.25v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 9a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z"/></svg>'
    },
    WARNING: {
      label: '注意',
      cls: 'callout-warning',
      icon: '<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor"><path d="M6.457 1.047c.659-1.234 2.427-1.234 3.086 0l6.082 11.378A1.75 1.75 0 0 1 14.082 15H1.918a1.75 1.75 0 0 1-1.543-2.575Zm1.763.707a.25.25 0 0 0-.44 0L1.698 13.132a.25.25 0 0 0 .22.368h12.164a.25.25 0 0 0 .22-.368Zm.53 3.996v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z"/></svg>'
    },
    CAUTION: {
      label: '警告',
      cls: 'callout-caution',
      icon: '<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor"><path d="M4.47.22A.749.749 0 0 1 5 0h6c.199 0 .389.079.53.22l4.25 4.25c.141.14.22.331.22.53v6a.749.749 0 0 1-.22.53l-4.25 4.25A.749.749 0 0 1 11 16H5a.749.749 0 0 1-.53-.22L.22 11.53A.749.749 0 0 1 0 11V5c0-.199.079-.389.22-.53Zm.84 1.28L1.5 5.31v5.38l3.81 3.81h5.38l3.81-3.81V5.31L10.69 1.5ZM8 4a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 4Zm0 8a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/></svg>'
    }
  };

  function createMarkdownEngine() {
    const md = global.markdownit({
      html: true,
      linkify: true,
      typographer: true,
      breaks: false,
      highlight: function (code, lang) {
        const cleanLang = (lang || '').trim().toLowerCase();
        if (cleanLang === 'mermaid') {
          return `<div class="mermaid-block" data-mermaid="${escapeHtml(code)}"><pre class="mermaid-source">${escapeHtml(code)}</pre></div>`;
        }

        let highlighted = '';
        let displayLang = cleanLang || 'text';
        if (global.hljs) {
          try {
            if (cleanLang && global.hljs.getLanguage(cleanLang)) {
              highlighted = global.hljs.highlight(code, { language: cleanLang, ignoreIllegals: true }).value;
            } else {
              const auto = global.hljs.highlightAuto(code);
              highlighted = auto.value;
              if (!cleanLang && auto.language) displayLang = auto.language;
            }
          } catch {
            highlighted = escapeHtml(code);
          }
        } else {
          highlighted = escapeHtml(code);
        }

        return `<div class="code-block-wrap">
          <div class="code-block-header">
            <span class="code-lang">${escapeHtml(displayLang)}</span>
            <button class="code-copy-btn" type="button" title="复制代码">
              <svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M0 6.75C0 5.784.784 5 1.75 5h1.5a.75.75 0 0 1 0 1.5h-1.5a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-1.5a.75.75 0 0 1 1.5 0v1.5A1.75 1.75 0 0 1 9.25 16h-7.5A1.75 1.75 0 0 1 0 14.25Z"/><path d="M5 1.75C5 .784 5.784 0 6.75 0h7.5C15.216 0 16 .784 16 1.75v7.5A1.75 1.75 0 0 1 14.25 11h-7.5A1.75 1.75 0 0 1 5 9.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z"/></svg>
              <span>复制</span>
            </button>
          </div>
          <pre class="hljs"><code>${highlighted}</code></pre>
        </div>`;
      }
    });

    // Prevent markdown-it from double-wrapping our custom highlighted HTML
    md.renderer.rules.fence = function (tokens, idx, options) {
      const token = tokens[idx];
      const info = token.info ? md.utils.unescapeAll(token.info).trim() : '';
      const langName = info ? info.split(/\s+/g)[0] : '';
      return options.highlight(token.content, langName) + '\n';
    };

    // Wrap tables in responsive container
    const defaultTableOpen = md.renderer.rules.table_open || function (tokens, idx, options, env, self) {
      return self.renderToken(tokens, idx, options);
    };
    const defaultTableClose = md.renderer.rules.table_close || function (tokens, idx, options, env, self) {
      return self.renderToken(tokens, idx, options);
    };
    md.renderer.rules.table_open = function (tokens, idx, options, env, self) {
      return '<div class="table-scroll">' + defaultTableOpen(tokens, idx, options, env, self);
    };
    md.renderer.rules.table_close = function (tokens, idx, options, env, self) {
      return defaultTableClose(tokens, idx, options, env, self) + '</div>';
    };

    // External links open in new tab cleanly; local .md links carry data-md-link
    const defaultLinkOpen = md.renderer.rules.link_open || function (tokens, idx, options, env, self) {
      return self.renderToken(tokens, idx, options);
    };
    md.renderer.rules.link_open = function (tokens, idx, options, env, self) {
      const href = tokens[idx].attrGet('href') || '';
      if (/^https?:\/\//i.test(href)) {
        tokens[idx].attrSet('target', '_blank');
        tokens[idx].attrSet('rel', 'noopener noreferrer');
      } else if (/\.(md|markdown|mdown|mkd)(#.*)?$/i.test(href)) {
        tokens[idx].attrSet('data-md-link', href);
      }
      return defaultLinkOpen(tokens, idx, options, env, self);
    };

    function renderKaTeX(tex, display, macros) {
      if (!global.katex) {
        return `<code class="math-fallback">${escapeHtml(tex)}</code>`;
      }
      try {
        const rendered = global.katex.renderToString(tex, {
          displayMode: display,
          throwOnError: false,
          strict: false,
          trust: true,
          macros,
          errorColor: '#cc3333'
        });
        const tag = display ? 'div' : 'span';
        const cls = display ? 'math-display' : 'math-inline';
        return `<${tag} class="${cls}" data-latex="${escapeHtml(tex)}" title="双击复制 LaTeX 源码">${rendered}</${tag}>`;
      } catch (err) {
        const tag = display ? 'div' : 'span';
        return `<${tag} class="math-error" title="${escapeHtml(err.message)}">${escapeHtml(tex)}</${tag}>`;
      }
    }

    function render(markdown, options = {}) {
      const baseDir = options.baseDir || '';
      const { frontmatter, body } = extractFrontmatter(markdown || '');
      const { text: withoutFootnotes, footnotes } = extractFootnotes(body);
      const { text: protectedText, mathItems } = protectMathAndCode(withoutFootnotes);

      // Fix CommonMark CJK punctuation flanking bug for **bold** (outside code/math)
      let html = md.render(protectedText);
      html = html.replace(/(<(?:code|pre)\b[\s\S]*?<\/(?:code|pre)>)|\*\*([^*\n<>]+?)\*\*/g, (full, codeBlock, boldInner) => {
        if (codeBlock) return codeBlock;
        if (/^[^\s].*[^\s]$|^[^\s]$/.test(boldInner) && /[（）【】《》「」『』“”‘’、。，！？：；]/.test(boldInner)) {
          return `<strong>${boldInner}</strong>`;
        }
        return full;
      });

      // Hydrate math slots with shared macros dict per document
      const macros = {};
      html = html.replace(/<!--LUMINA_MATH_(\d+)-->/g, (_m, idxStr) => {
        const item = mathItems[Number(idxStr)];
        if (!item) return '';
        return renderKaTeX(item.tex, item.display, macros);
      });

      // Replace footnote references [^id]
      const usedFootnotes = [];
      if (footnotes.size > 0) {
        const refIndexMap = new Map();
        html = html.replace(/\[\^([^\s\]]+)\]/g, (full, id) => {
          if (!footnotes.has(id)) return full;
          let num = refIndexMap.get(id);
          if (!num) {
            num = usedFootnotes.length + 1;
            refIndexMap.set(id, num);
            usedFootnotes.push({ id, num, raw: footnotes.get(id) });
          }
          return `<sup class="fn-ref" id="fnref-${escapeHtml(id)}"><a href="#fn-${escapeHtml(id)}">[${num}]</a></sup>`;
        });
      }

      // Build DOM fragment to cleanly process headings/TOC, callouts, task lists, images, footnotes
      const container = document.createElement('div');
      container.innerHTML = renderFrontmatterHtml(frontmatter) + html;

      // 1. Headings & TOC
      const slugify = createSlugger();
      const toc = [];
      container.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((el) => {
        const level = Number(el.tagName[1]);
        const plainText = (el.textContent || '').trim();
        const id = slugify(plainText);
        el.id = id;
        toc.push({ id, level, text: plainText });
      });

      // 2. GitHub Alerts / Callouts
      container.querySelectorAll('blockquote').forEach((bq) => {
        const firstP = bq.querySelector(':scope > p:first-child');
        if (!firstP) return;
        const match = firstP.innerHTML.match(/^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:<br\s*\/?>|\r?\n|\s)*/i);
        if (!match) return;
        const kind = match[1].toUpperCase();
        const cfg = CALLOUT_MAP[kind];
        if (!cfg) return;

        bq.classList.add('callout', cfg.cls);
        firstP.innerHTML = firstP.innerHTML.slice(match[0].length).trim();
        if (!firstP.innerHTML) {
          firstP.remove();
        }
        const titleDiv = document.createElement('div');
        titleDiv.className = 'callout-title';
        titleDiv.innerHTML = `${cfg.icon}<span>${cfg.label}</span>`;
        bq.prepend(titleDiv);
      });

      // 3. Task Lists
      container.querySelectorAll('li').forEach((li) => {
        const target = li.firstElementChild && li.firstElementChild.tagName === 'P' ? li.firstElementChild : li;
        const firstNode = target.firstChild;
        if (firstNode && firstNode.nodeType === Node.TEXT_NODE) {
          const m = firstNode.nodeValue.match(/^\[([ xX])\]\s+/);
          if (m) {
            const checked = m[1].toLowerCase() === 'x';
            firstNode.nodeValue = firstNode.nodeValue.slice(m[0].length);
            const box = document.createElement('input');
            box.type = 'checkbox';
            box.setAttribute('type', 'checkbox');
            box.setAttribute('disabled', '');
            if (checked) {
              box.checked = true;
              box.setAttribute('checked', '');
            }
            box.className = 'task-checkbox';
            target.prepend(box);
            li.classList.add('task-list-item');
            if (li.parentElement) li.parentElement.classList.add('task-list');
          }
        }
      });

      // 4. Local Images resolution & figure captions
      container.querySelectorAll('img').forEach((img) => {
        const rawSrc = img.getAttribute('src') || '';
        if (rawSrc && baseDir && !/^(https?:|data:|blob:|\/api\/)/i.test(rawSrc)) {
          img.setAttribute('src', `/api/asset?base=${encodeURIComponent(baseDir)}&src=${encodeURIComponent(rawSrc)}`);
        }
        img.loading = 'lazy';
        img.classList.add('zoomable-img');

        // Convert standalone image inside <p> into <figure> with caption if alt is provided
        const parent = img.parentElement;
        const alt = (img.getAttribute('alt') || '').trim();
        if (parent && parent.tagName === 'P' && parent.childNodes.length === 1 && alt) {
          const figure = document.createElement('figure');
          figure.className = 'md-figure';
          parent.replaceWith(figure);
          figure.appendChild(img);
          const cap = document.createElement('figcaption');
          cap.textContent = alt;
          figure.appendChild(cap);
        }
      });

      // 5. Append Footnotes section
      if (usedFootnotes.length > 0) {
        const section = document.createElement('section');
        section.className = 'footnotes-section';
        section.innerHTML = '<hr class="footnotes-sep"><ol class="footnotes-list"></ol>';
        const ol = section.querySelector('ol');
        for (const fn of usedFootnotes) {
          const { text: fnProtected, mathItems: fnMath } = protectMathAndCode(fn.raw);
          let fnHtml = md.renderInline(fnProtected);
          fnHtml = fnHtml.replace(/<!--LUMINA_MATH_(\d+)-->/g, (_m, idxStr) => {
            const item = fnMath[Number(idxStr)];
            return item ? renderKaTeX(item.tex, item.display, macros) : '';
          });
          const li = document.createElement('li');
          li.id = `fn-${fn.id}`;
          li.innerHTML = `${fnHtml} <a class="fn-backref" href="#fnref-${escapeHtml(fn.id)}" title="返回正文">↩</a>`;
          ol.appendChild(li);
        }
        container.appendChild(section);
      }

      // Compute reading stats
      const plain = (container.textContent || '').trim();
      const cjkCount = (plain.match(/[\u4e00-\u9fa5]/g) || []).length;
      const wordCount = (plain.replace(/[\u4e00-\u9fa5]/g, ' ').match(/[A-Za-z0-9_]+/g) || []).length;
      const totalWords = cjkCount + wordCount;
      const readMinutes = Math.max(1, Math.round(totalWords / 320));

      return {
        html: container.innerHTML,
        toc,
        stats: { totalWords, readMinutes, mathCount: mathItems.length }
      };
    }

    return { render };
  }

  global.LuminaMathEngine = { createMarkdownEngine };
})(window);
