(function () {
  'use strict';
  var byId = function (id) { return document.getElementById(id); };
  var project = QCA.newProject();
  var state = { tab: 'sources', unit: null, code: null, source: '', filterCode: '', speaker: '', filterCoder: '', coder: 'A' };
  var editingSource = null, editingCode = null, pending = null, sourceRead = 0, projectRead = 0;
  var drafts = Object.create(null);
  var storageKey = 'qca.project.v1';
  var tabs = ['sources', 'code', 'codesheet', 'analysis', 'export'];

  function el(tag, text, attrs) {
    var node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = text;
    Object.keys(attrs || {}).forEach(function (key) { node.setAttribute(key, attrs[key]); });
    return node;
  }
  function button(text, fn, attrs) {
    var node = el('button', text, Object.assign({ type: 'button' }, attrs || {}));
    node.addEventListener('click', fn); return node;
  }
  function empty(node) { node.textContent = ''; }
  function option(select, value, text) { select.appendChild(el('option', text, { value: value })); }
  function fillSelect(id, items, selected, first) {
    var select = byId(id); empty(select);
    if (first) option(select, '', first);
    items.forEach(function (item) { option(select, item.id, item.name); });
    select.value = selected;
  }
  function showError(error) { byId('error').textContent = error.message || String(error); byId('error').hidden = false; }
  function clearError() { byId('error').hidden = true; byId('error').textContent = ''; }
  function autosave() {
    try {
      localStorage.setItem(storageKey, QCA.serializeProject(project));
      byId('autosave-status').textContent = 'Autosaved locally · Save a .json file for a portable copy.';
    } catch (error) {
      byId('autosave-status').textContent = 'Local autosave unavailable. Save a project .json file to keep your work.';
    }
  }
  function mutate(fn, message) {
    clearError();
    try { fn(); reconcile(); autosave(); render(); if (message) byId('status').textContent = message; }
    catch (error) { showError(error); }
  }
  function confirmAction(text, fn) {
    pending = fn; byId('confirmation-text').textContent = text;
    byId('confirmation').hidden = false; byId('confirm-action').focus();
    byId('confirmation').scrollIntoView({ block: 'nearest' });
  }
  function cancelConfirmation() { pending = null; byId('confirmation').hidden = true; }
  byId('cancel-action').addEventListener('click', cancelConfirmation);
  byId('confirm-action').addEventListener('click', function () {
    var fn = pending; cancelConfirmation(); if (fn) fn();
  });
  function visibleUnits() {
    var filters = { source_id: state.source, code_id: state.filterCode, coder: state.filterCoder };
    if (state.speaker) filters.speaker = state.speaker === '__none__' ? null : state.speaker.slice(2);
    return QCA.filterUnits(project, filters);
  }
  function reconcile() {
    if (state.source && !project.sources.some(function (s) { return s.id === state.source; })) state.source = '';
    if (state.filterCode && !project.codes.some(function (c) { return c.id === state.filterCode; })) state.filterCode = '';
    if (state.code && !project.codes.some(function (c) { return c.id === state.code; })) state.code = null;
    var choices = speakerChoices();
    if (state.speaker && !choices.some(function (s) { return s.id === state.speaker; })) state.speaker = '';
    var units = visibleUnits();
    if (!units.some(function (u) { return u.id === state.unit; })) state.unit = units.length ? units[0].id : null;
  }
  function speakerChoices() {
    var set = new Set(project.units.filter(function (u) { return !state.source || u.source_id === state.source; }).map(function (u) { return u.speaker; }));
    return Array.from(set).map(function (speaker) { return { id: speaker === null ? '__none__' : 's:' + speaker, name: speaker === null ? 'No speaker' : speaker }; });
  }
  function switchTab(name) {
    state.tab = name;
    tabs.forEach(function (tab) {
      byId('tab-' + tab).setAttribute('aria-selected', String(tab === name));
      byId('tab-' + tab).tabIndex = tab === name ? 0 : -1;
      byId('panel-' + tab).hidden = tab !== name;
    });
    renderReports();
  }
  tabs.forEach(function (tab, index) {
    byId('tab-' + tab).addEventListener('click', function () { switchTab(tab); });
    byId('tab-' + tab).addEventListener('keydown', function (event) {
      var next = event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length :
        event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : null;
      if (next !== null) { event.preventDefault(); switchTab(tabs[next]); byId('tab-' + tabs[next]).focus(); }
    });
  });
  byId('theme').addEventListener('change', function () {
    document.documentElement.dataset.theme = this.value;
    try { localStorage.setItem('qca.theme', this.value); } catch (error) { /* Theme works without storage. */ }
  });

  function renderSources() {
    var list = byId('source-list'); empty(list);
    if (!project.sources.length) list.appendChild(el('p', 'No sources yet. Import text or load the invented demo.', { class: 'empty' }));
    project.sources.forEach(function (source) {
      var row = el('article', null, { class: 'source-row' });
      row.appendChild(el('h3', source.name));
      var units = project.units.filter(function (u) { return u.source_id === source.id; });
      row.appendChild(el('p', source.type + ' · ' + units.length + ' units · ' + units.reduce(function (n, u) { return n + u.word_count; }, 0) + ' words', { class: 'muted small' }));
      Object.keys(source.attrs).forEach(function (key) { row.appendChild(el('p', key + ': ' + source.attrs[key], { class: 'small' })); });
      var actions = el('div', null, { class: 'actions' });
      actions.appendChild(button('Code source', function () { state.source = source.id; state.speaker = ''; state.filterCode = ''; reconcile(); renderCoding(); switchTab('code'); }));
      actions.appendChild(button('Edit', function () {
        editingSource = source.id; byId('source-editor').hidden = false;
        byId('edit-source-name').value = source.name; byId('edit-source-type').value = source.type;
        byId('edit-source-attrs').value = Object.keys(source.attrs).map(function (key) { return key + '=' + source.attrs[key]; }).join('\n');
        byId('edit-source-name').focus();
      }));
      actions.appendChild(button('Delete', function () {
        confirmAction('Delete source “' + source.name + '”, its units, codings, and unit memos? This is recorded in history.', function () {
          mutate(function () { QCA.deleteSource(project, source.id); if (editingSource === source.id) byId('source-editor').hidden = true; }, 'Source deleted.');
        });
      }));
      row.appendChild(actions); list.appendChild(row);
    });
  }
  byId('source-editor').addEventListener('submit', function (event) {
    event.preventDefault();
    mutate(function () {
      var attrs = Object.create(null);
      byId('edit-source-attrs').value.split('\n').filter(function (line) { return line.trim(); }).forEach(function (line) {
        var separator = line.indexOf('=');
        if (separator < 1 || !line.slice(0, separator).trim()) throw new Error('Use one key=value attribute per line');
        var key = line.slice(0, separator).trim();
        if (Object.prototype.hasOwnProperty.call(attrs, key)) throw new Error('Duplicate attribute: ' + key);
        attrs[key] = line.slice(separator + 1).trim();
      });
      QCA.updateSource(project, editingSource, { name: byId('edit-source-name').value, type: byId('edit-source-type').value, attrs: attrs });
      byId('source-editor').hidden = true;
    }, 'Source saved.');
  });
  byId('cancel-source-edit').addEventListener('click', function () { byId('source-editor').hidden = true; });
  function readText(file, onload, onerror) {
    var reader = new FileReader();
    reader.onload = function () { onload(String(reader.result)); };
    reader.onerror = function () { onerror(new Error('Could not read this file. Choose it again.')); };
    reader.readAsText(file);
  }
  byId('file').addEventListener('change', function () {
    var file = this.files[0], token = ++sourceRead;
    if (!file) return;
    if (!/\.(txt|md|vtt)$/i.test(file.name)) { showError(new Error('Choose a .txt, .md, or .vtt source')); return; }
    readText(file, function (text) {
      if (token !== sourceRead) return;
      byId('source-text').value = text; byId('source-name').value = file.name;
      byId('mode').value = /\.vtt$/i.test(file.name) ? 'vtt' : 'paragraphs';
      byId('source-type').value = /\.vtt$/i.test(file.name) ? 'focus_group' : /\.md$/i.test(file.name) ? 'writeup' : 'fieldnote';
      byId('status').textContent = 'File read. Choose the unitizing mode, then import source.';
    }, function (error) { if (token === sourceRead) showError(error); });
  });
  byId('import-form').addEventListener('submit', function (event) {
    event.preventDefault();
    mutate(function () {
      var text = byId('source-text').value;
      var mode = byId('mode').value;
      var parser = { paragraphs: QCA.unitizeParagraphs, speakers: QCA.unitizeSpeakers, vtt: QCA.unitizeVtt }[mode];
      if (!parser(text).length) throw new Error('No units found. Check the text and unitizing mode.');
      var source = QCA.addSource(project, { name: byId('source-name').value.trim() || 'Untitled source', type: byId('source-type').value, mode: mode, text: text });
      state.source = source.id; state.speaker = ''; state.filterCode = '';
    }, 'Source imported. Open Code to begin coding.');
  });
  byId('load-demo').addEventListener('click', function () {
    mutate(function () { window.QCA_DEMO.forEach(function (sample) { QCA.addSource(project, sample); }); }, 'Added three invented demo sources.');
  });

  function openCodeEditor(id) {
    editingCode = id || null;
    var code = project.codes.find(function (c) { return c.id === id; }) || { name: '', parent_id: null, kind: 'nominal', scale_max: 5, origin: 'emergent', definition: '', include: '', exclude: '', example: '' };
    byId('code-editor-heading').textContent = id ? 'Edit code' : 'New code';
    ['name', 'kind', 'origin', 'definition', 'include', 'exclude', 'example'].forEach(function (key) { byId('code-' + key).value = code[key]; });
    byId('code-scale').value = code.scale_max;
    fillSelect('code-parent', project.codes.filter(function (c) { return c.parent_id === null && c.id !== id; }), code.parent_id || '', 'Top level');
    ['name', 'parent', 'kind'].forEach(function (key) { byId('code-' + key).disabled = !!code.builtin; });
    byId('code-editor').hidden = false; byId('code-name').focus();
  }
  byId('new-code').addEventListener('click', function () { openCodeEditor(null); });
  byId('cancel-code-edit').addEventListener('click', function () { byId('code-editor').hidden = true; });
  byId('code-editor').addEventListener('submit', function (event) {
    event.preventDefault();
    mutate(function () {
      var changes = { parent_id: byId('code-parent').value || null, scale_max: Number(byId('code-scale').value) };
      ['name', 'kind', 'origin', 'definition', 'include', 'exclude', 'example'].forEach(function (key) { changes[key] = byId('code-' + key).value; });
      state.code = QCA.saveCode(project, changes, editingCode).id; byId('code-editor').hidden = true;
    }, 'Code saved.');
  });
  function renderCodeDetail() {
    var panel = byId('code-detail'); empty(panel);
    var code = project.codes.find(function (c) { return c.id === state.code; });
    if (!code) { panel.appendChild(el('p', 'Select a code name to view its definition or edit it.', { class: 'muted small' })); return; }
    panel.appendChild(el('h3', code.name));
    panel.appendChild(el('p', code.kind + (code.kind === 'rating' ? ' 1–' + code.scale_max : '') + ' · ' + code.origin + (code.builtin ? ' · built-in' : ''), { class: 'muted small' }));
    ['definition', 'include', 'exclude', 'example'].forEach(function (key) {
      if (code[key]) { panel.appendChild(el('h4', key.charAt(0).toUpperCase() + key.slice(1))); panel.appendChild(el('p', code[key], { class: 'preserve' })); }
    });
    panel.appendChild(button('Edit code', function () { openCodeEditor(code.id); }));
    if (code.builtin) return;
    panel.appendChild(button('Delete code', function () {
      confirmAction('Delete “' + code.name + '”, its codings and code memos? Child codes move to the top level.', function () {
        mutate(function () { QCA.deleteCode(project, code.id); byId('code-editor').hidden = true; }, 'Code deleted.');
      });
    }));
    var label = el('label', 'Merge this code into');
    var select = el('select', null, { 'aria-label': 'Merge target' }); option(select, '', 'Choose target');
    project.codes.filter(function (c) { return c.id !== code.id && c.kind === code.kind && (c.kind !== 'rating' || c.scale_max === code.scale_max); }).forEach(function (c) { option(select, c.id, c.name); });
    label.appendChild(select); panel.appendChild(label);
    panel.appendChild(el('p', 'Matching kind and scale only. Existing target codings win duplicates within each coder layer. Memos are retained.', { class: 'muted small' }));
    panel.appendChild(button('Merge code', function () {
      if (!select.value) { showError(new Error('Choose a merge target')); return; }
      var target = project.codes.find(function (c) { return c.id === select.value; });
      confirmAction('Merge “' + code.name + '” into “' + target.name + '”? The source code is removed; codings remain in their original coder layers.', function () {
        mutate(function () { QCA.mergeCodes(project, code.id, target.id); state.code = target.id; byId('code-editor').hidden = true; }, 'Codes merged.');
      });
    }));
  }
  function renderTree() {
    var tree = byId('code-tree'); empty(tree);
    function row(code, child) {
      var node = el('div', null, { class: 'code-row' + (child ? ' child' : '') });
      var name = button(code.name + (code.builtin ? ' · built-in' : ''), function () { state.code = code.id; renderTree(); renderCodeDetail(); renderMemos(); }, { class: 'code-name', 'aria-pressed': String(state.code === code.id) });
      node.appendChild(name);
      var existing = project.codings.find(function (c) { return c.unit_id === state.unit && c.code_id === code.id && c.coder === 'A'; });
      var controls = el('div', null, { class: 'code-controls' });
      var rating;
      if (code.kind === 'rating') {
        rating = el('input', null, { type: 'number', min: '1', max: code.scale_max, step: '1', 'aria-label': code.name + ' rating (1 to ' + code.scale_max + ')' });
        rating.value = existing ? existing.value : 1; rating.disabled = state.coder !== 'A' || !state.unit;
        controls.appendChild(rating);
      }
      var apply = button(existing ? (rating ? 'Set rating' : 'Remove') : 'Apply', function () {
        mutate(function () {
          if (state.coder !== 'A' || !state.unit) throw new Error('Select a unit in coder A to apply codes');
          if (existing && !rating) QCA.deleteCoding(project, state.unit, code.id, 'A');
          else QCA.setCoding(project, state.unit, code.id, rating ? Number(rating.value) : null);
        }, 'Coding saved.');
      }, { 'aria-label': (existing ? 'Update ' : 'Apply ') + code.name });
      apply.disabled = state.coder !== 'A' || !state.unit; controls.appendChild(apply);
      if (rating && existing) {
        var remove = button('Remove', function () { mutate(function () { QCA.deleteCoding(project, state.unit, code.id, 'A'); }, 'Coding removed.'); });
        remove.disabled = state.coder !== 'A' || !state.unit; controls.appendChild(remove);
      }
      node.appendChild(controls); tree.appendChild(node);
    }
    project.codes.filter(function (c) { return c.parent_id === null; }).forEach(function (code) {
      row(code, false); project.codes.filter(function (c) { return c.parent_id === code.id; }).forEach(function (child) { row(child, true); });
    });
  }
  function renderUnits() {
    var list = byId('units'), units = visibleUnits(); empty(list);
    byId('unit-count').textContent = units.length + ' / ' + project.units.length + ' visible';
    var position = units.findIndex(function (u) { return u.id === state.unit; });
    byId('previous-unit').disabled = position <= 0; byId('next-unit').disabled = position < 0 || position >= units.length - 1;
    if (!units.length) list.appendChild(el('li', 'No matching units. Import a source or adjust the filters.', { class: 'empty' }));
    units.forEach(function (unit) {
      var item = el('li', null, { id: 'unit-' + unit.id, class: 'unit' + (unit.id === state.unit ? ' selected' : '') });
      var source = project.sources.find(function (s) { return s.id === unit.source_id; });
      item.appendChild(button(unit.id + ' · ' + source.name + ' · ' + (unit.speaker || 'No speaker') + ' · ' + unit.word_count + ' words', function () { selectUnit(unit.id, false); }, { class: 'unit-select', 'aria-pressed': String(unit.id === state.unit) }));
      var text = el('p', unit.text, { class: 'unit-text' });
      text.addEventListener('click', function () { selectUnit(unit.id, false); }); item.appendChild(text);
      var chips = el('div', null, { class: 'chips', 'aria-label': 'Codings' });
      project.codings.filter(function (c) { return c.unit_id === unit.id; }).forEach(function (coding) {
        var code = project.codes.find(function (c) { return c.id === coding.code_id; });
        var chip = el('div', null, { class: 'chip' + (coding.coder === 'llm' ? ' machine' : ' human') });
        chip.appendChild(el('span', (code ? code.name : 'Reviewed, no codes') + (code && code.kind === 'rating' ? ': ' + coding.value : '') + ' · ' + (coding.coder === 'llm' ? 'machine' : 'A') + (coding.meta.accepted_from_llm ? ' · accepted from machine' : '')));
        if (coding.coder === 'llm' && coding.evidence) chip.appendChild(el('span', 'Evidence: ' + coding.evidence, { class: 'evidence' }));
        if (coding.coder === 'llm' && state.coder === 'llm') {
          if (code) {
            var already = project.codings.some(function (c) { return c.unit_id === unit.id && c.code_id === code.id && c.coder === 'A'; });
            var accept = button(already ? 'A already coded' : 'Accept into A', function () { mutate(function () { QCA.acceptLLMCoding(project, unit.id, code.id); }, 'Machine coding copied into A; machine record retained.'); });
            accept.disabled = already; chip.appendChild(accept);
          }
          chip.appendChild(button('Delete machine coding', function () { mutate(function () { QCA.deleteCoding(project, unit.id, coding.code_id, 'llm'); }, 'Machine coding deleted.'); }));
        }
        if (coding.coder === 'A' && state.coder === 'A') chip.appendChild(button('Remove', function () { mutate(function () { QCA.deleteCoding(project, unit.id, coding.code_id, 'A'); }, 'Human coding removed.'); }));
        chips.appendChild(chip);
      });
      item.appendChild(chips); list.appendChild(item);
    });
  }
  function selectUnit(id, scroll) {
    state.unit = id; renderTree(); renderUnits(); renderMemos();
    var node = byId('unit-' + id);
    if (node && scroll) { node.scrollIntoView({ block: 'nearest' }); node.querySelector('button').focus({ preventScroll: true }); }
  }
  function moveUnit(delta) {
    var units = visibleUnits(), index = units.findIndex(function (u) { return u.id === state.unit; });
    var next = units[index + delta]; if (next) selectUnit(next.id, true);
  }
  byId('previous-unit').addEventListener('click', function () { moveUnit(-1); });
  byId('next-unit').addEventListener('click', function () { moveUnit(1); });
  document.addEventListener('keydown', function (event) {
    if (event.defaultPrevented || state.tab !== 'code' || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || !byId('confirmation').hidden) return;
    var target = event.target;
    if (target && (target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]'))) return;
    if (event.key === 'j' || event.key === 'ArrowDown') { event.preventDefault(); moveUnit(1); }
    else if (event.key === 'k' || event.key === 'ArrowUp') { event.preventDefault(); moveUnit(-1); }
  });
  function memoTarget() {
    var type = byId('memo-target').value;
    return { type: type, id: type === 'project' ? null : type === 'unit' ? state.unit : state.code };
  }
  function draftKey(target) { return 'new:' + target.type + ':' + target.id; }
  function renderMemos() {
    var target = memoTarget(), list = byId('memo-list'); empty(list);
    var valid = target.type === 'project' || !!target.id;
    var named = target.type === 'project' ? 'Project' : target.type === 'unit' ? target.id : (project.codes.find(function (c) { return c.id === target.id; }) || {}).name;
    byId('memo-context').textContent = valid ? 'Memos for ' + named : 'Select a ' + target.type + ' first.';
    byId('memo-text').disabled = !valid; byId('save-memo').disabled = !valid;
    byId('memo-text').value = drafts[draftKey(target)] || '';
    project.memos.filter(function (m) { return m.target_type === target.type && m.target_id === target.id; }).forEach(function (memo) {
      var form = el('form', null, { class: 'memo-entry' });
      var label = el('label', 'Memo · ' + memo.ts), input = el('textarea', null, { rows: '5', required: '' });
      input.value = Object.prototype.hasOwnProperty.call(drafts, memo.id) ? drafts[memo.id] : memo.text;
      input.addEventListener('input', function () { drafts[memo.id] = input.value; }); label.appendChild(input); form.appendChild(label);
      form.appendChild(el('button', 'Save memo', { type: 'submit' }));
      form.addEventListener('submit', function (event) { event.preventDefault(); mutate(function () { QCA.saveMemo(project, memo.target_type, memo.target_id, input.value, memo.id); delete drafts[memo.id]; }, 'Memo saved.'); });
      form.appendChild(button('Delete memo', function () {
        confirmAction('Delete this memo?', function () { mutate(function () { QCA.deleteMemo(project, memo.id); delete drafts[memo.id]; }, 'Memo deleted.'); });
      }));
      list.appendChild(form);
    });
  }
  byId('memo-target').addEventListener('change', renderMemos);
  byId('memo-text').addEventListener('input', function () { drafts[draftKey(memoTarget())] = this.value; });
  byId('memo-form').addEventListener('submit', function (event) {
    event.preventDefault(); var target = memoTarget();
    mutate(function () { QCA.saveMemo(project, target.type, target.id, byId('memo-text').value); delete drafts[draftKey(target)]; }, 'Memo added.');
  });
  function renderCoding() {
    fillSelect('filter-source', project.sources, state.source, 'All sources');
    fillSelect('filter-code', project.codes, state.filterCode, 'All codes');
    fillSelect('filter-speaker', speakerChoices(), state.speaker, 'All speakers');
    byId('filter-coder').value = state.filterCoder; byId('coder').value = state.coder;
    byId('layer-note').textContent = state.coder === 'llm' ? 'Machine layer: read-only. Inspect, accept into A, or delete machine codings. Both layers remain visible.' : 'Human layer A: apply codes to the selected unit. Machine codings remain separate and outlined.';
    renderTree(); renderCodeDetail(); renderUnits(); renderMemos();
  }
  [['filter-source', 'source'], ['filter-code', 'filterCode'], ['filter-speaker', 'speaker'], ['filter-coder', 'filterCoder'], ['coder', 'coder']].forEach(function (pair) {
    byId(pair[0]).addEventListener('change', function () { state[pair[1]] = this.value; reconcile(); renderCoding(); });
  });
  var report = { scope:'all', coder:'A', analysisCoder:'A', measure:'units_coded', query:'' };
  var llmPreview = null, llmRead = 0;
  function reportProject() {
    return report.scope === 'filtered' ? Object.assign({},project,{ units:visibleUnits() }) : project;
  }
  function reportContext() {
    var p = reportProject();
    return (report.scope === 'filtered' ? 'Current Code tab filter' : 'All units') + ': ' + p.units.length + ' / ' + project.units.length + ' units · ' +
      p.units.reduce(function (sum,u) { return sum+u.word_count; },0) + ' words. Change filters in the Code tab.';
  }
  function numeric(value) { return value === null ? 'undefined' : Number.isInteger(value) ? String(value) : value.toFixed(6).replace(/0+$/,'').replace(/\.$/,''); }
  function column(key,label) { return { key:key, label:label || key }; }
  function table(id,caption,columns,rows) {
    var host = byId(id); empty(host);
    var node = el('table'), head = el('thead'), tr = el('tr'), body = el('tbody');
    node.appendChild(el('caption',caption));
    columns.forEach(function (c) { tr.appendChild(el('th',c.label,{ scope:'col' })); });
    head.appendChild(tr); node.appendChild(head);
    rows.forEach(function (row) {
      var line = el('tr');
      columns.forEach(function (c) {
        var td = el('td'), value = c.get ? c.get(row) : row[c.key];
        if (value && typeof value === 'object' && value.tagName) td.appendChild(value);
        else td.textContent = value == null ? '' : String(value);
        line.appendChild(td);
      });
      body.appendChild(line);
    });
    node.appendChild(body); host.appendChild(node);
    if (!rows.length) host.appendChild(el('p','No matching rows.',{ class:'empty' }));
  }
  function codeNames(ids) {
    return ids.map(function (id) { var c=project.codes.find(function (v) { return v.id===id; }); return c ? c.name + ' (' + id + ')' : id; }).join(', ');
  }
  function unitLink(id) {
    return button(id,function () {
      state.source=''; state.filterCode=''; state.speaker=''; state.filterCoder=''; state.unit=id;
      reconcile(); renderCoding(); switchTab('code');
      var node=byId('unit-'+id); if (node) node.scrollIntoView({ block:'nearest' });
    },{ 'aria-label':'Inspect unit '+id });
  }
  function renderCodesheet() {
    byId('sheet-coder').value=report.coder; byId('sheet-scope').value=report.scope;
    byId('sheet-context').textContent=reportContext()+' Coder: '+report.coder+(report.coder==='llm' ? ' · machine.' : ' · human.');
    var cols=[column('unit_id'),column('source'),column('source_type','Source type'),column('speaker'),column('word_count')];
    project.codes.forEach(function (c,i) { cols.push({ label:c.name+' ('+c.id+')',get:function (r) { return r.values[i]; } }); });
    table('codesheet-table','Codesheet · '+report.coder,cols,QCA.codesheet(reportProject(),report.coder));
  }
  function renderMatrix(p,dimension,id) {
    var rows=QCA.matrix(p,dimension,{ coders:[report.analysisCoder] });
    var groups=Array.from(new Set(rows.map(function (r) { return r.group; })));
    var lookup=new Map(rows.map(function (r) { return [JSON.stringify([r.code_id,r.group]),r[report.measure]]; }));
    var cols=[column('name','Code')].concat(groups.map(function (g) {
      return { label:g===null?'No speaker':g,get:function (code) { return numeric(lookup.get(JSON.stringify([code.id,g])) || 0); } };
    }));
    table(id,(dimension==='speaker'?'Speaker':'Source type')+' matrix · '+report.analysisCoder+' · '+(report.measure==='units_coded'?'counts':'rate per 1,000 words'),cols,p.units.length?p.codes:[]);
  }
  function renderKWIC() {
    table('kwic-table','KWIC · '+(report.query || 'enter a single word'),[
      { label:'Unit',get:function (r) { return unitLink(r.unit_id); } },column('speaker'),column('before','Before'),column('keyword','Keyword'),column('after','After')
    ],QCA.kwic(reportProject(),report.query));
  }
  function renderAnalysis() {
    var p=reportProject();
    byId('analysis-scope').value=report.scope; byId('analysis-coder').value=report.analysisCoder; byId('matrix-measure').value=report.measure;
    byId('analysis-context').textContent=reportContext();
    table('frequencies-table','Frequencies · both coders',[column('code_name','Code'),column('coder','Coder'),column('units_coded','Units coded'),column('total_units','Total units'),column('total_words','Total words'),
      { label:'Share of units',get:function (r) { return numeric(r.share); } },{ label:'Rate per 1,000 words',get:function (r) { return numeric(r.rate_per_1000_words); } }],QCA.frequencies(p));
    renderMatrix(p,'speaker','speaker-matrix'); renderMatrix(p,'source_type','type-matrix');
    table('cooccurrence-table','Same-unit code pairs · '+report.analysisCoder,[
      { label:'Code A',get:function (r) { return codeNames([r.code_a]); } },{ label:'Code B',get:function (r) { return codeNames([r.code_b]); } },column('units_coded','Units together'),
      { label:'Share of units',get:function (r) { return numeric(r.share); } },{ label:'Rate per 1,000 words',get:function (r) { return numeric(r.rate_per_1000_words); } }
    ],QCA.cooccurrence(p,{ coders:[report.analysisCoder] }));
    byId('stopwords').value=(project.settings && project.settings.stopwords || QCA.DEFAULT_STOPWORDS).join('\n');
    table('words-table','Word frequency',[column('word','Word'),column('count','Count')],QCA.wordFrequency(p,{ stopwords:project.settings && project.settings.stopwords || QCA.DEFAULT_STOPWORDS }));
    renderKWIC();
    table('reliability-table','Presence/absence reliability · built-ins excluded',[column('code_name','Code'),column('n','n'),
      { label:'p_o',get:function (r) { return numeric(r.p_o); } },{ label:'p_e',get:function (r) { return numeric(r.p_e); } },{ label:'Kappa',get:function (r) { return numeric(r.kappa); } },column('reason','Undefined reason')],QCA.reliability(p));
    table('disagreements-table','Disagreements on jointly reviewed units',[
      { label:'Unit',get:function (r) { return unitLink(r.unit_id); } },column('text','Unit text'),
      { label:'A codes',get:function (r) { return codeNames(r.a_codes); } },{ label:'llm codes · machine',get:function (r) { return codeNames(r.llm_codes); } },
      { label:'llm evidence',get:function (r) { return r.llm_evidence.map(function (c) { return codeNames([c.code_id])+': '+c.evidence; }).join('\n'); } }
    ],QCA.disagreements(p));
  }
  function download(text,name,type) {
    var url=URL.createObjectURL(new Blob([text],{ type:type }));
    var link=el('a',null,{ href:url,download:name }); document.body.appendChild(link); link.click(); link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); },1000);
    byId('status').textContent='Download requested: '+name;
  }
  function renderExport() {
    byId('export-scope').value=report.scope; byId('export-coder').value=report.coder; byId('export-context').textContent=reportContext();
    byId('codebook-version').textContent='Current codebook version: '+QCA.exportCodebook(project).codebook_version;
    var host=byId('csv-downloads'); empty(host);
    ['codebook','codesheet','frequencies','matrix','cooccurrence','reliability','disagreements'].forEach(function (name) {
      host.appendChild(button('Download '+name+'.csv',function () {
        clearError(); try { download(QCA.exportCSVs(reportProject(),report.coder)[name],name+'.csv','text/csv;charset=utf-8'); } catch (error) { showError(error); }
      }));
    });
  }
  function renderReports() {
    if (state.tab==='codesheet') renderCodesheet();
    else if (state.tab==='analysis') renderAnalysis();
    else if (state.tab==='export') renderExport();
  }
  ['sheet-scope','analysis-scope','export-scope'].forEach(function (id) { byId(id).addEventListener('change',function () { report.scope=this.value; renderReports(); }); });
  ['sheet-coder','export-coder'].forEach(function (id) { byId(id).addEventListener('change',function () { report.coder=this.value; renderReports(); }); });
  byId('analysis-coder').addEventListener('change',function () { report.analysisCoder=this.value; renderAnalysis(); });
  byId('matrix-measure').addEventListener('change',function () { report.measure=this.value; renderAnalysis(); });
  byId('stopwords-form').addEventListener('submit',function (event) {
    event.preventDefault(); var words=byId('stopwords').value.trim().split(/\s+/u).filter(Boolean);
    mutate(function () { QCA.setStopwords(project,words); },'Project stopwords saved.');
  });
  byId('kwic-form').addEventListener('submit',function (event) {
    event.preventDefault(); report.query=byId('kwic-query').value.trim(); renderKWIC();
  });
  byId('export-units').addEventListener('click',function () {
    clearError(); try {
      var p=byId('units-export-scope').value==='filtered'?Object.assign({},project,{ units:visibleUnits() }):project;
      download(QCA.exportUnitsJSONL(p),'units.jsonl','application/x-ndjson;charset=utf-8');
    } catch (error) { showError(error); }
  });
  byId('export-codebook').addEventListener('click',function () {
    clearError(); try { download(JSON.stringify(QCA.exportCodebook(project),null,2)+'\n','codebook.json','application/json'); } catch (error) { showError(error); }
  });
  var codebookPreview = null, codebookRead = 0;
  function cancelCodebookPreview() {
    ++codebookRead; codebookPreview = null; byId('codebook-preview').hidden = true;
  }
  byId('codebook-cancel').addEventListener('click', cancelCodebookPreview);
  byId('codebook-file').addEventListener('change', function () {
    var file = this.files[0]; this.value = ''; cancelCodebookPreview(); clearError();
    var token = codebookRead;
    if (!file) return;
    if (!/\.json$/i.test(file.name)) { showError(new Error('Choose a codebook.json exported by this tool')); return; }
    readText(file, function (text) {
      if (token !== codebookRead) return;
      try {
        codebookPreview = QCA.planCodebookImport(project, JSON.parse(text));
        var counts = codebookPreview.counts;
        byId('codebook-summary').textContent = counts.added + ' added · ' + counts.updated + ' updated · ' + counts.unchanged + ' unchanged · ' + counts.skipped + ' skipped. No changes applied.';
        var warnings = byId('codebook-warnings'); empty(warnings);
        codebookPreview.warnings.forEach(function (warning) { warnings.appendChild(el('p', warning)); });
        var rows = codebookPreview.entries.map(function (entry) {
          var parent = project.codes.concat(codebookPreview.entries.filter(function (e) { return e.code; }).map(function (e) { return e.code; })).find(function (c) { return c.id === entry.parent_id; });
          return { action: entry.action, name: entry.name, parent: parent ? parent.name : 'Top level', fields: entry.fields.join(', '), reason: entry.reason };
        });
        table('codebook-preview-table', 'Proposed codebook changes', [column('action', 'Action'), column('name', 'Code'), column('parent', 'Parent'), column('fields', 'Changed fields'), column('reason', 'Reason')], rows);
        byId('codebook-preview').hidden = false; byId('codebook-apply').focus();
      } catch (error) { cancelCodebookPreview(); showError(new Error('Codebook not imported: ' + error.message)); }
    }, function (error) { if (token === codebookRead) showError(error); });
  });
  byId('codebook-apply').addEventListener('click', function () {
    mutate(function () {
      project = QCA.applyCodebookImport(project, codebookPreview); cancelCodebookPreview();
    }, 'Codebook imported. Counts and source version recorded in history.');
  });
  function cancelLLMPreview() { llmPreview=null; byId('llm-preview').hidden=true; byId('llm-commit').disabled=true; }
  byId('llm-cancel').addEventListener('click',cancelLLMPreview);
  byId('llm-text').addEventListener('input',function () { ++llmRead; cancelLLMPreview(); });
  byId('llm-file').addEventListener('change',function () {
    var file=this.files[0],token=++llmRead; this.value=''; cancelLLMPreview(); if (!file) return;
    readText(file,function (text) { if (token!==llmRead) return; byId('llm-text').value=text; byId('status').textContent='Machine file read. Preview it before committing.'; },showError);
  });
  byId('llm-preview-form').addEventListener('submit',function (event) {
    event.preventDefault(); clearError();
    try {
      llmPreview=QCA.previewLLMImport(project,byId('llm-text').value);
      byId('llm-summary').textContent=llmPreview.added+' added · '+llmPreview.replaced+' replaced · '+llmPreview.skipped.length+' skipped. No changes committed.';
      var warnings=byId('llm-warnings'); empty(warnings); llmPreview.warnings.forEach(function (w) { warnings.appendChild(el('p',w)); });
      var rows=llmPreview.entries.map(function (e) { return { line:e.line,status:e.action,unit:e.coding.unit_id,code:e.coding.code_id===null?'Empty review':e.coding.code_id,reason:'' }; })
        .concat(llmPreview.skipped.map(function (e) { return { line:e.line,status:'skipped',unit:'',code:'',reason:e.reason }; })).sort(function (a,b) { return a.line-b.line; });
      table('llm-preview-table','Line-by-line validation',[column('line','Line'),column('status','Action'),column('unit','Unit'),column('code','Code'),column('reason','Reason')],rows);
      byId('llm-preview').hidden=false; byId('llm-commit').disabled=!llmPreview.entries.length;
    } catch (error) { cancelLLMPreview(); showError(error); }
  });
  byId('llm-commit').addEventListener('click',function () {
    mutate(function () {
      var summary=QCA.applyLLMImport(project,llmPreview); cancelLLMPreview();
      byId('status').textContent='Machine import committed: '+summary.added+' added · '+summary.replaced+' replaced · '+summary.skipped.length+' skipped. Human codings preserved; model/version metadata recorded in history.';
    });
  });

  function render() { renderSources(); renderCoding(); renderReports(); }

  byId('save-project').addEventListener('click', function () {
    clearError();
    try {
      var blob = new Blob([QCA.serializeProject(project)], { type: 'application/json' });
      var url = URL.createObjectURL(blob), link = el('a', null, { href: url, download: 'content-analysis-' + new Date().toISOString().slice(0, 10) + '.json' });
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      byId('status').textContent = 'Project download requested. Keep the .json file as your source of truth. Unsaved form drafts are not included.';
    } catch (error) { showError(error); }
  });
  byId('load-project').addEventListener('change', function () {
    var file = this.files[0], token = ++projectRead; this.value = '';
    if (!file) return;
    cancelConfirmation();
    readText(file, function (text) {
      if (token !== projectRead) return;
      try {
        var loaded = QCA.parseProject(text);
        clearError();
        confirmAction('Replace the current workspace with “' + file.name + '”? The file replaces local autosave, including all history. Unsaved drafts will be discarded.', function () {
          cancelLLMPreview(); ++llmRead; cancelCodebookPreview();
          project = loaded; drafts = Object.create(null); state.source = ''; state.speaker = ''; state.filterCode = ''; state.unit = null; state.code = null;
          byId('source-editor').hidden = true; byId('code-editor').hidden = true; reconcile(); autosave(); render();
          byId('status').textContent = 'Loaded project file. It replaces the local autosave.';
        });
      } catch (error) { showError(new Error('Project not loaded: ' + error.message)); }
    }, function (error) { if (token === projectRead) showError(error); });
  });
  var restoreFailed = false;
  try {
    var saved = localStorage.getItem(storageKey);
    if (saved) { project = QCA.parseProject(saved); byId('status').textContent = 'Restored local autosave. Load a saved file to replace it.'; }
    var theme = localStorage.getItem('qca.theme');
    if (['auto', 'light', 'dark'].indexOf(theme) >= 0) { byId('theme').value = theme; document.documentElement.dataset.theme = theme; }
  } catch (error) { restoreFailed = true; showError(new Error('Local autosave could not be restored. Load a project file. ' + error.message)); byId('autosave-status').textContent = 'Autosave unavailable or invalid. Save a .json file to keep your work.'; }
  reconcile(); render(); if (!restoreFailed) autosave();
}());
