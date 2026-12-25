(() => {
  'use strict';

  function escapeHTML(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* =========================================================
     1. PURE CALCULATION ENGINE (BigInt, Zero eval())
  ========================================================= */
  const BinaryEngine = {
    normalizeBinary(str) {
      return str.replace(/\s+/g, '').trim();
    },

    parseBase(str, base) {
      const clean = this.normalizeBinary(str);
      if (!clean) return null;
      const negative = clean.startsWith('-');
      const digits = negative ? clean.slice(1) : clean;
      if (!digits) return null;

      const patterns = {
        2: /^[01]+$/,
        8: /^[0-7]+$/,
        10: /^[0-9]+$/,
        16: /^[0-9a-fA-F]+$/
      };
      if (!patterns[base].test(digits)) return null;

      const prefix = base === 2 ? '0b' : base === 8 ? '0o' : base === 16 ? '0x' : '';
      const val = BigInt(prefix + digits);
      return negative ? -val : val;
    },

    formatBinary(val, group = false) {
      const neg = val < 0n;
      let s = (neg ? -val : val).toString(2);
      if (group) s = this.groupBits(s, 4);
      return neg ? `-${s}` : s;
    },

    groupBits(binStr, size = 4) {
      const clean = binStr.replace(/\s+/g, '');
      if (!clean) return '';
      const rem = clean.length % size;
      const padded = rem ? '0'.repeat(size - rem) + clean : clean;
      return padded.match(new RegExp(`.{1,${size}}`, 'g')).join(' ');
    },

    tokenize(expr) {
      const tokens = [];
      let i = 0;
      const s = expr.replace(/\s+/g, '');

      while (i < s.length) {
        const ch = s[i];
        if (ch === '0' || ch === '1') {
          let num = '';
          while (i < s.length && (s[i] === '0' || s[i] === '1')) {
            num += s[i++];
          }
          tokens.push({ type: 'NUM', value: num });
        } else if (ch === '(') {
          tokens.push({ type: 'PAREN', value: '(' });
          i++;
        } else if (ch === ')') {
          tokens.push({ type: 'PAREN', value: ')' });
          i++;
        } else if (['+', '-', '×', '÷', '*', '/'].includes(ch)) {
          const prev = tokens[tokens.length - 1];
          const isUnary = ch === '-' && (!prev || (prev.type === 'OP') || (prev.type === 'PAREN' && prev.value === '('));
          if (isUnary) {
            tokens.push({ type: 'UNARY', value: 'NEG' });
            i++;
          } else {
            const norm = ch === '*' ? '×' : ch === '/' ? '÷' : ch;
            tokens.push({ type: 'OP', value: norm });
            i++;
          }
        } else if (s.slice(i, i + 3).toLowerCase() === 'mod') {
          tokens.push({ type: 'OP', value: 'mod' });
          i += 3;
        } else if (ch === '%') {
          tokens.push({ type: 'OP', value: 'mod' });
          i++;
        } else {
          throw new Error(`Invalid character "${ch}" in expression.`);
        }
      }
      return tokens;
    },

    toRPN(tokens) {
      const prec = { '+': 1, '-': 1, '×': 2, '÷': 2, 'mod': 2, 'NEG': 3 };
      const output = [];
      const ops = [];

      for (const tok of tokens) {
        if (tok.type === 'NUM') {
          output.push(tok);
        } else if (tok.type === 'UNARY') {
          ops.push(tok);
        } else if (tok.type === 'OP') {
          while (
            ops.length &&
            ops[ops.length - 1].type !== 'PAREN' &&
            prec[ops[ops.length - 1].value] >= prec[tok.value]
          ) {
            output.push(ops.pop());
          }
          ops.push(tok);
        } else if (tok.value === '(') {
          ops.push(tok);
        } else if (tok.value === ')') {
          while (ops.length && ops[ops.length - 1].value !== '(') {
            output.push(ops.pop());
          }
          if (!ops.length) throw new Error('Mismatched parentheses.');
          ops.pop();
          if (ops.length && ops[ops.length - 1].type === 'UNARY') {
            output.push(ops.pop());
          }
        }
      }
      while (ops.length) {
        const top = ops.pop();
        if (top.value === '(') throw new Error('Mismatched parentheses.');
        output.push(top);
      }
      return output;
    },

    evaluate(expr) {
      if (!expr.trim()) return { value: 0n, steps: [] };
      const tokens = this.tokenize(expr);
      const rpn = this.toRPN(tokens);
      const stack = [];
      const steps = [];

      for (const tok of rpn) {
        if (tok.type === 'NUM') {
          stack.push(this.parseBase(tok.value, 2));
        } else if (tok.type === 'UNARY') {
          if (stack.length < 1) throw new Error('Invalid unary negation.');
          const negated = -stack.pop();
          steps.push(`Unary negation → <code>${this.formatBinary(negated)}₂</code> (${negated})`);
          stack.push(negated);
        } else {
          if (stack.length < 2) throw new Error('Incomplete expression.');
          const b = stack.pop();
          const a = stack.pop();
          let res;

          switch (tok.value) {
            case '+': res = a + b; break;
            case '-': res = a - b; break;
            case '×': res = a * b; break;
            case '÷':
              if (b === 0n) throw new Error('Division by zero is undefined.');
              res = a / b;
              break;
            case 'mod':
              if (b === 0n) throw new Error('Modulo by zero is undefined.');
              res = a % b;
              break;
            default:
              throw new Error(`Unknown operator: ${tok.value}`);
          }

          steps.push(
            `<code>${this.formatBinary(a)}₂</code> (${a}) <strong>${tok.value}</strong> <code>${this.formatBinary(b)}₂</code> (${b}) = <code>${this.formatBinary(res)}₂</code> (${res})`
          );
          stack.push(res);
        }
      }

      if (stack.length !== 1) throw new Error('Invalid expression syntax.');
      return { value: stack[0], steps };
    },

    bitwise(op, rawA, rawB, bits, signed) {
      const bitBig = BigInt(bits);
      const mask = (1n << bitBig) - 1n;
      const toUnsigned = (n) => n & mask;
      const toSigned = (n) => {
        const u = n & mask;
        const signBit = 1n << (bitBig - 1n);
        return (u & signBit) ? u - (1n << bitBig) : u;
      };

      const a = toUnsigned(rawA);
      const shiftAmt = (rawB < 0n ? 0n : rawB) % bitBig;
      let resU;

      switch (op) {
        case 'AND': resU = a & toUnsigned(rawB); break;
        case 'OR': resU = a | toUnsigned(rawB); break;
        case 'XOR': resU = a ^ toUnsigned(rawB); break;
        case 'NOT': resU = (~a) & mask; break;
        case 'SHL': resU = (a << shiftAmt) & mask; break;
        case 'SHR':
          resU = signed ? (toSigned(a) >> shiftAmt) & mask : (a >> shiftAmt) & mask;
          break;
        case 'USHR': resU = (a >> shiftAmt) & mask; break;
        default: throw new Error('Unknown bitwise operation.');
      }

      const displayVal = signed ? toSigned(resU) : resU;
      const paddedBin = resU.toString(2).padStart(bits, '0');
      return {
        rawUnsigned: resU,
        displayVal,
        paddedBin,
        hex: '0x' + resU.toString(16).toUpperCase(),
        oct: resU.toString(8)
      };
    }
  };

  /* =========================================================
     2. STATE & PERSISTENCE
  ========================================================= */
  const STORAGE_KEYS = {
    history: 'binCalcPro_history_v1',
    settings: 'binCalcPro_settings_v1'
  };

  const defaultSettings = { theme: 'dark', sound: false, group: true };
  let settings = loadJSON(STORAGE_KEYS.settings, { ...defaultSettings });
  let history = loadJSON(STORAGE_KEYS.history, []);

  let expr = '';
  let lastAns = '0';
  let undoStack = [];
  let redoStack = [];
  let learnBits = [0, 0, 0, 0, 1, 0, 1, 0];

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch { return fallback; }
  }
  function saveJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
  }

  let toastTimer;
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  let audioCtx = null;
  function playClick() {
    if (!settings.sound) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.frequency.value = 520;
      gain.gain.value = 0.04;
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.04);
    } catch {}
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      showToast('Copied to clipboard!');
    } catch {
      showToast('Copy failed — select and copy manually.');
    }
  }

  /* =========================================================
     3. THEME, SETTINGS & NAVIGATION
  ========================================================= */
  function applySettings() {
    document.documentElement.setAttribute('data-theme', settings.theme);
    document.getElementById('themeIcon').textContent = settings.theme === 'dark' ? '🌙' : '☀️';
    document.getElementById('settingsTheme').value = settings.theme;
    document.getElementById('settingsSound').checked = settings.sound;
    document.getElementById('settingsGroup').checked = settings.group;
    updateStdDisplay();
  }

  document.getElementById('btnThemeToggle').addEventListener('click', () => {
    settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
    saveJSON(STORAGE_KEYS.settings, settings);
    applySettings();
    playClick();
  });

  const settingsModal = document.getElementById('settingsModal');
  document.getElementById('btnSettingsOpen').addEventListener('click', () => { settingsModal.hidden = false; });
  document.getElementById('btnSettingsClose').addEventListener('click', () => { settingsModal.hidden = true; });
  settingsModal.addEventListener('click', (e) => { if (e.target === settingsModal) settingsModal.hidden = true; });

  document.getElementById('settingsTheme').addEventListener('change', (e) => {
    settings.theme = e.target.value;
    saveJSON(STORAGE_KEYS.settings, settings);
    applySettings();
  });
  document.getElementById('settingsSound').addEventListener('change', (e) => {
    settings.sound = e.target.checked;
    saveJSON(STORAGE_KEYS.settings, settings);
  });
  document.getElementById('settingsGroup').addEventListener('change', (e) => {
    settings.group = e.target.checked;
    saveJSON(STORAGE_KEYS.settings, settings);
    applySettings();
  });
  document.getElementById('btnResetSettings').addEventListener('click', () => {
    settings = { ...defaultSettings };
    saveJSON(STORAGE_KEYS.settings, settings);
    applySettings();
    showToast('Settings reset to defaults.');
  });

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
      document.querySelectorAll('.mode-section').forEach((sec) => sec.classList.remove('active'));
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      document.getElementById(`mode-${btn.dataset.mode}`).classList.add('active');
      playClick();
    });
  });

  const workspace = document.querySelector('.workspace');
  document.getElementById('btnHistoryToggle').addEventListener('click', () => {
    workspace.classList.toggle('history-hidden');
    playClick();
  });

  /* =========================================================
     4. STANDARD CALCULATOR
  ========================================================= */
  const stdExprEl = document.getElementById('stdExpr');
  const stdResultEl = document.getElementById('stdResult');
  const stdLivePreview = document.getElementById('stdLivePreview');
  const stdDecPreview = document.getElementById('stdDecPreview');
  const stdHexPreview = document.getElementById('stdHexPreview');
  const stdStepsContent = document.getElementById('stdStepsContent');

  function pushUndo() {
    undoStack.push(expr);
    if (undoStack.length > 50) undoStack.shift();
    redoStack = [];
  }

  function formatHexBigInt(val) {
    return (val < 0n ? '-0x' + (-val).toString(16) : '0x' + val.toString(16)).toUpperCase();
  }

  function updateStdDisplay(forceResult = null, animate = false) {
    stdExprEl.textContent = expr || '';
    if (forceResult !== null) {
      stdResultEl.textContent = forceResult;
      if (animate) {
        stdResultEl.classList.remove('pop');
        void stdResultEl.offsetWidth;
        stdResultEl.classList.add('pop');
      }
      return;
    }

    if (!expr) {
      stdResultEl.textContent = '0';
      stdLivePreview.textContent = '0';
      stdDecPreview.textContent = '0';
      stdHexPreview.textContent = '0x0';
      return;
    }

    stdResultEl.textContent = expr;
    try {
      const { value } = BinaryEngine.evaluate(expr);
      stdLivePreview.textContent = BinaryEngine.formatBinary(value, settings.group);
      stdDecPreview.textContent = value.toString(10);
      stdHexPreview.textContent = formatHexBigInt(value);
    } catch {
      stdLivePreview.textContent = '…';
      stdDecPreview.textContent = '…';
      stdHexPreview.textContent = '…';
    }
  }

  function handleStdAction(action, value) {
    playClick();
    if (action === 'digit') {
      pushUndo();
      expr += value;
      updateStdDisplay();
    } else if (action === 'op') {
      pushUndo();
      expr += value === 'mod' ? ' mod ' : ` ${value} `;
      updateStdDisplay();
    } else if (action === 'paren') {
      pushUndo();
      expr += value;
      updateStdDisplay();
    } else if (action === 'ans') {
      pushUndo();
      expr += lastAns;
      updateStdDisplay();
    } else if (action === 'negate') {
      pushUndo();
      const trimmed = expr.trimEnd();
      if (!trimmed || trimmed.endsWith('(') || /[+\-×÷]$/.test(trimmed) || trimmed.endsWith('mod')) {
        expr += '-';
      } else {
        expr = expr.startsWith('-') ? expr.slice(1) : `-(${expr})`;
      }
      updateStdDisplay();
    } else if (action === 'backspace') {
      pushUndo();
      expr = expr.endsWith(' ') ? expr.trimEnd().replace(/(?:mod|[+\-×÷])$/, '').trimEnd() : expr.slice(0, -1);
      updateStdDisplay();
    } else if (action === 'clear') {
      pushUndo();
      expr = '';
      stdStepsContent.innerHTML = 'Cleared. Enter a new binary expression.';
      updateStdDisplay();
    } else if (action === 'equals') {
      evaluateStd();
    }
  }

  function evaluateStd() {
    if (!expr.trim()) return;
    try {
      const { value, steps } = BinaryEngine.evaluate(expr);
      const rawBin = BinaryEngine.formatBinary(value, false);
      const formattedBin = BinaryEngine.formatBinary(value, settings.group);
      const exprSnapshot = expr;

      lastAns = rawBin;
      stdStepsContent.innerHTML = steps.length
        ? steps.map((s, idx) => `<div><strong>Step ${idx + 1}:</strong> ${s}</div>`).join('')
        : `<div>Value: <code>${escapeHTML(rawBin)}₂</code> (${value.toString(10)})</div>`;

      addHistory(exprSnapshot, formattedBin, value.toString(10));
      expr = rawBin;
      updateStdDisplay(formattedBin, true);
      stdLivePreview.textContent = formattedBin;
      stdDecPreview.textContent = value.toString(10);
      stdHexPreview.textContent = formatHexBigInt(value);
    } catch (err) {
      updateStdDisplay('Error');
      stdStepsContent.innerHTML = `<span style="color:var(--danger)">${escapeHTML(err.message)}</span>`;
    }
  }

  document.querySelectorAll('.std-keypad .key').forEach((btn) => {
    btn.addEventListener('click', () => handleStdAction(btn.dataset.action, btn.dataset.value));
  });

  document.getElementById('btnUndo').addEventListener('click', () => {
    if (!undoStack.length) return;
    redoStack.push(expr);
    expr = undoStack.pop();
    updateStdDisplay();
  });
  document.getElementById('btnRedo').addEventListener('click', () => {
    if (!redoStack.length) return;
    undoStack.push(expr);
    expr = redoStack.pop();
    updateStdDisplay();
  });
  document.getElementById('btnCopyStd').addEventListener('click', () => copyText(stdResultEl.textContent.replace(/\s+/g, '')));
  document.getElementById('btnPaste').addEventListener('click', async () => {
    try {
      const raw = (await navigator.clipboard.readText()).trim();
      const normalized = raw.replace(/\bmod\b/gi, ' mod ').replace(/\bans\b/gi, lastAns);
      if (/^[01\s+\-×÷*/%()mod]+$/i.test(raw)) {
        pushUndo();
        expr += normalized;
        updateStdDisplay();
        showToast('Pasted binary expression.');
      } else {
        showToast('Clipboard contains unsupported characters.');
      }
    } catch {
      showToast('Clipboard permission denied.');
    }
  });

  document.addEventListener('keydown', (e) => {
    const tag = document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (!document.getElementById('mode-standard').classList.contains('active')) return;

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      document.getElementById('btnUndo').click();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      document.getElementById('btnRedo').click();
      return;
    }

    if (e.key === '0' || e.key === '1') handleStdAction('digit', e.key);
    else if (e.key === '+' || e.key === '-') handleStdAction('op', e.key);
    else if (e.key === '*') handleStdAction('op', '×');
    else if (e.key === '/') { e.preventDefault(); handleStdAction('op', '÷'); }
    else if (e.key === '%') handleStdAction('op', 'mod');
    else if (e.key === '(' || e.key === ')') handleStdAction('paren', e.key);
    else if (e.key === 'Enter' || e.key === '=') { e.preventDefault(); handleStdAction('equals'); }
    else if (e.key === 'Backspace') handleStdAction('backspace');
    else if (e.key === 'Escape' || e.key.toLowerCase() === 'c') handleStdAction('clear');
  });

  /* =========================================================
     5. HISTORY MANAGEMENT
  ========================================================= */
  function addHistory(expression, resultBin, resultDec) {
    const entry = {
      expr: expression,
      result: resultBin,
      dec: resultDec,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    };
    history.unshift(entry);
    if (history.length > 40) history.pop();
    saveJSON(STORAGE_KEYS.history, history);
    renderHistory();
  }

  function renderHistory() {
    const list = document.getElementById('historyList');
    document.getElementById('historyCount').textContent = history.length;
    if (!history.length) {
      list.innerHTML = '<p class="empty-msg">No calculations yet.</p>';
      return;
    }
    list.innerHTML = '';
    history.forEach((item) => {
      const div = document.createElement('div');
      div.className = 'history-item';
      div.innerHTML = `
        <div class="h-expr">${escapeHTML(item.expr)} =</div>
        <div class="h-res">${escapeHTML(item.result)}₂</div>
        <div class="h-time">Dec: ${escapeHTML(item.dec)} · ${escapeHTML(item.time)}</div>
      `;
      div.addEventListener('click', () => {
        expr = item.result.replace(/\s+/g, '');
        updateStdDisplay();
        showToast('Loaded result into calculator.');
      });
      list.appendChild(div);
    });
  }

  document.getElementById('btnClearHistory').addEventListener('click', () => {
    history = [];
    saveJSON(STORAGE_KEYS.history, history);
    renderHistory();
    showToast('History cleared.');
  });

  document.getElementById('btnExportHistory').addEventListener('click', () => {
    if (!history.length) return showToast('No history to export.');
    const blob = new Blob([JSON.stringify(history, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `binary-calculator-history-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('History exported as JSON.');
  });

  /* =========================================================
     6. PROGRAMMER CALCULATOR
  ========================================================= */
  let lastBitOp = 'AND';
  function runBitwise(op = lastBitOp) {
    lastBitOp = op;
    const rawA = BinaryEngine.parseBase(document.getElementById('progInputA').value || '0', 2);
    const rawB = BinaryEngine.parseBase(document.getElementById('progInputB').value || '0', 2);
    const bits = Number(document.getElementById('bitWidthSelect').value);
    const signed = document.getElementById('signedModeSelect').value === 'signed';

    if (rawA === null || rawB === null) {
      document.getElementById('progOpLabel').textContent = 'INVALID BINARY INPUT';
      document.getElementById('progResultBin').textContent = 'Error';
      return;
    }

    const res = BinaryEngine.bitwise(op, rawA, rawB, bits, signed);
    document.getElementById('progOpLabel').textContent = `${op} · ${bits}-BIT ${signed.toUpperCase()}`;
    document.getElementById('progResultBin').textContent = BinaryEngine.groupBits(res.paddedBin, 4);
    document.getElementById('progDec').textContent = res.displayVal.toString(10);
    document.getElementById('progOct').textContent = res.oct;
    document.getElementById('progHex').textContent = res.hex;
    document.getElementById('progSteps').innerHTML =
      `Computed <strong>${op}</strong> across <strong>${bits}-bit ${signed}</strong> width. Padded binary: <code>${res.paddedBin}</code>.`;
  }

  document.querySelectorAll('.bit-op-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.bit-op-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      runBitwise(btn.dataset.bitop);
      playClick();
    });
  });
  ['bitWidthSelect', 'signedModeSelect', 'progInputA', 'progInputB'].forEach((id) => {
    document.getElementById(id).addEventListener('input', () => runBitwise());
  });
  document.getElementById('btnCopyProg').addEventListener('click', () =>
    copyText(document.getElementById('progResultBin').textContent.replace(/\s+/g, ''))
  );

  /* =========================================================
     7. SIMULTANEOUS NUMBER SYSTEM CONVERTER
  ========================================================= */
  const convFields = {
    2: document.getElementById('convBin'),
    10: document.getElementById('convDec'),
    8: document.getElementById('convOct'),
    16: document.getElementById('convHex')
  };
  const convError = document.getElementById('convError');

  Object.entries(convFields).forEach(([baseStr, input]) => {
    const base = Number(baseStr);
    input.addEventListener('input', () => {
      const val = input.value.trim();
      if (!val) {
        convError.hidden = true;
        Object.values(convFields).forEach((el) => (el.value = ''));
        return;
      }
      const parsed = BinaryEngine.parseBase(val, base);
      if (parsed === null) {
        convError.textContent = `Invalid Base-${base} digit entered.`;
        convError.hidden = false;
        return;
      }
      convError.hidden = true;
      Object.entries(convFields).forEach(([b, el]) => {
        if (Number(b) !== base) {
          el.value = parsed.toString(Number(b)).toUpperCase();
        }
      });
    });
  });

  document.querySelectorAll('[data-copy-target]').forEach((btn) => {
    btn.addEventListener('click', () => copyText(document.getElementById(btn.dataset.copyTarget).value));
  });
  document.getElementById('btnClearConv').addEventListener('click', () => {
    Object.values(convFields).forEach((el) => (el.value = ''));
    convError.hidden = true;
  });

  /* =========================================================
     8. ASCII / TEXT CONVERTER & BIT VISUALIZER
  ========================================================= */
  const toolError = document.getElementById('toolError');
  const binTextOutput = document.getElementById('binTextOutput');

  document.getElementById('btnTextToBin').addEventListener('click', () => {
    toolError.hidden = true;
    const text = document.getElementById('textToBinInput').value;
    if (!text) return (binTextOutput.value = '');
    binTextOutput.value = Array.from(text)
      .map((ch) => ch.charCodeAt(0).toString(2).padStart(8, '0'))
      .join(' ');
    playClick();
  });

  document.getElementById('btnBinToText').addEventListener('click', () => {
    toolError.hidden = true;
    const raw = document.getElementById('textToBinInput').value.trim();
    if (!raw) return (binTextOutput.value = '');
    if (!/^[01\s]+$/.test(raw)) {
      toolError.textContent = 'Invalid binary input. Enter space-separated 0/1 bytes (e.g. 01001000 01101001).';
      toolError.hidden = false;
      return;
    }
    const chunks = raw.split(/\s+/).filter(Boolean);
    if (chunks.some((c) => c.length > 16)) {
      toolError.textContent = 'One or more binary chunks exceed 16 bits for character decoding.';
      toolError.hidden = false;
      return;
    }
    binTextOutput.value = chunks.map((b) => String.fromCharCode(parseInt(b, 2))).join('');
    playClick();
  });

  document.getElementById('btnCopyTool').addEventListener('click', () => copyText(binTextOutput.value));

  function updateVisualizer() {
    const clean = document.getElementById('vizInput').value.replace(/[^01]/g, '');
    document.getElementById('vizLength').textContent = clean.length;
    document.getElementById('vizGroup4').textContent = clean ? BinaryEngine.groupBits(clean, 4) : '—';
    document.getElementById('vizGroup8').textContent = clean ? BinaryEngine.groupBits(clean, 8) : '—';

    const grid = document.getElementById('bitVisualizer');
    grid.innerHTML = '';
    const bits = clean.slice(-32);
    for (let i = 0; i < bits.length; i++) {
      const bit = bits[i];
      const pos = bits.length - 1 - i;
      const cell = document.createElement('div');
      cell.className = `bit-cell ${bit === '1' ? 'on' : ''}`;
      cell.innerHTML = `<span class="b-val">${bit}</span><span class="b-pos">2^${pos}</span>`;
      grid.appendChild(cell);
    }
  }
  document.getElementById('vizInput').addEventListener('input', updateVisualizer);

  /* =========================================================
     9. INTERACTIVE LEARN SECTION
  ========================================================= */
  function renderLearnBits() {
    const container = document.getElementById('learnBitToggles');
    container.innerHTML = '';
    let dec = 0;
    const parts = [];

    learnBits.forEach((bit, idx) => {
      const weight = 2 ** (7 - idx);
      if (bit) {
        dec += weight;
        parts.push(weight);
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `learn-bit-btn ${bit ? 'active' : ''}`;
      btn.innerHTML = `<span class="l-val">${bit}</span><span class="l-weight">${weight}</span>`;
      btn.addEventListener('click', () => {
        learnBits[idx] = learnBits[idx] ? 0 : 1;
        renderLearnBits();
        playClick();
      });
      container.appendChild(btn);
    });

    document.getElementById('learnBinVal').textContent = learnBits.join('');
    document.getElementById('learnDecVal').textContent = dec;
    document.getElementById('learnFormula').textContent = parts.length ? `${parts.join(' + ')} = ${dec}` : '0';
  }

  applySettings();
  renderHistory();
  updateVisualizer();
  renderLearnBits();
  runBitwise('AND');
})();
