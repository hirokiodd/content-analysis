(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.QCA = api;
}(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  function normalize(text) {
    return String(text == null ? '' : text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  }
  function wordCount(text) {
    var trimmed = normalize(text).trim();
    return trimmed ? trimmed.split(/\s+/u).length : 0;
  }
  function unit(text, speaker) {
    return { speaker: speaker || null, text: text.trim(), word_count: wordCount(text) };
  }
  function unitizeParagraphs(text) {
    return normalize(text).split(/\n[\t ]*\n+/).map(function (part) {
      return unit(part, null);
    }).filter(function (part) { return part.text; });
  }
  function speakerLine(line) {
    // Markdown labels must close after the colon: **Name:** text.
    var match = line.match(/^\s*\*\*([^*\n:]+):\*\*\s*(.*)$/) ||
      line.match(/^([^:\n]+):[\t ]*(.*)$/);
    return match ? { speaker: match[1].trim(), text: match[2] } : null;
  }
  function unitizeSpeakers(text) {
    var turns = [];
    normalize(text).split('\n').forEach(function (line) {
      var label = speakerLine(line);
      if (label) turns.push({ speaker: label.speaker, text: label.text });
      else if (turns.length) turns[turns.length - 1].text += '\n' + line;
      else if (line.trim()) turns.push({ speaker: null, text: line });
    });
    return turns.map(function (turn) { return unit(turn.text, turn.speaker); })
      .filter(function (turn) { return turn.text; });
  }
  function parseVtt(text) {
    var timing = /^(?:(\d{2,}):)?(\d{2}):(\d{2}\.\d{3})\s+-->\s+(?:(\d{2,}):)?(\d{2}):(\d{2}\.\d{3})(?:\s+.*)?$/;
    function seconds(h, m, s) { return Number(h || 0) * 3600 + Number(m) * 60 + Number(s); }
    return normalize(text).trim().split(/\n[\t ]*\n+/).reduce(function (cues, block) {
      var lines = block.split('\n');
      if (/^(WEBVTT(?:\s|$)|NOTE(?:\s|$)|STYLE\s*$|REGION\s*$)/.test(lines[0])) return cues;
      var index = timing.test(lines[0]) ? 0 : 1;
      var match = lines[index] && lines[index].match(timing);
      if (!match) return cues;
      var body = lines.slice(index + 1).join('\n').trim();
      // Support standard WebVTT voice tags as well as Zoom's Name: labels.
      var voice = body.match(/^<v(?:\.[^\s>]*)?\s+([^>]+)>([\s\S]*)$/);
      var speaker = voice ? voice[1].trim() : null;
      body = (voice ? voice[2] : body).replace(/<[^>]*>/g, '');
      body = body.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
      var label = speakerLine(body.split('\n')[0]);
      if (!speaker && label) {
        speaker = label.speaker;
        body = [label.text].concat(body.split('\n').slice(1)).join('\n');
      }
      if (body.trim()) cues.push({ start: seconds(match[1], match[2], match[3]),
        end: seconds(match[4], match[5], match[6]), speaker: speaker, text: body.trim() });
      return cues;
    }, []);
  }
  function unitizeVtt(text) {
    return parseVtt(text).reduce(function (turns, cue) {
      var last = turns[turns.length - 1];
      // Unknown speakers are separate cues; we cannot infer they are the same person.
      if (last && cue.speaker !== null && last.speaker === cue.speaker) {
        last.text += ' ' + cue.text;
        last.word_count = wordCount(last.text);
      } else turns.push(unit(cue.text, cue.speaker));
      return turns;
    }, []);
  }
  function generateId(items, prefix) {
    var ids = new Set(items.map(function (item) { return item.id; }));
    var next = 1;
    while (ids.has(prefix + next)) next += 1;
    return prefix + next;
  }
  function appendLog(project, action, detail) {
    var entry = { ts: new Date().toISOString(), action: action,
      detail: JSON.parse(JSON.stringify(detail || {})) };
    project.log.push(entry);
    return entry;
  }
  function newProject() {
    var project = { version: 1, sources: [], units: [], codes: [], codings: [], memos: [], log: [] };
    ['Good quote', 'Struggling to code', 'Left off here'].forEach(function (name, index) {
      project.codes.push({ id: 'c' + (index + 1), name: name, parent_id: null,
        kind: 'nominal', scale_max: 5, origin: 'a_priori', definition: '', include: '',
        exclude: '', example: '', builtin: true });
      appendLog(project, 'code.create', { code_id: 'c' + (index + 1), builtin: true });
    });
    appendLog(project, 'project.create', { version: 1 });
    return project;
  }
  function addSource(project, options) {
    options = options || {};
    if (options.name !== undefined && (typeof options.name !== 'string' || !options.name.trim())) throw new Error('Source name is required');
    if (options.attrs !== undefined && (!record(options.attrs) || Object.keys(options.attrs).some(function (key) {
      return typeof options.attrs[key] !== 'string';
    }))) throw new Error('Attributes must be key-value text pairs');
    var type = options.type || 'fieldnote';
    if (['fieldnote', 'writeup', 'focus_group'].indexOf(type) < 0) throw new Error('Invalid source type');
    var mode = options.mode || (type === 'focus_group' ? 'vtt' : 'paragraphs');
    var parsers = { paragraphs: unitizeParagraphs, speakers: unitizeSpeakers, vtt: unitizeVtt };
    if (!parsers[mode]) throw new Error('Invalid unitizing mode');
    var source = { id: generateId(project.sources, 's'), name: options.name || 'Untitled source',
      type: type, attrs: JSON.parse(JSON.stringify(options.attrs || {})), text: normalize(options.text) };
    var parsed = parsers[mode](source.text);
    project.sources.push(source);
    appendLog(project, 'source.create', { source_id: source.id, mode: mode });
    parsed.forEach(function (part, index) {
      var item = { id: generateId(project.units, 'u'), source_id: source.id, index: index,
        speaker: part.speaker, text: part.text, word_count: part.word_count };
      project.units.push(item);
      appendLog(project, 'unit.create', { unit_id: item.id, source_id: source.id });
    });
    return source;
  }

  function selectedUnits(project, options) {
    options = options || {};
    return project.units.filter(function (item) {
      return (!options.source_id || item.source_id === options.source_id) &&
        (options.speaker === undefined || item.speaker === options.speaker);
    });
  }
  function measures(count, units) {
    var words = units.reduce(function (sum, item) { return sum + item.word_count; }, 0);
    return { units_coded: count, total_units: units.length, total_words: words,
      share: units.length ? count / units.length : 0,
      rate_per_1000_words: words ? count / words * 1000 : 0 };
  }
  function codedSet(project, codeId, coder) {
    return new Set(project.codings.filter(function (coding) {
      return coding.code_id === codeId && coding.coder === coder;
    }).map(function (coding) { return coding.unit_id; }));
  }
  function frequencies(project, options) {
    options = options || {};
    var units = selectedUnits(project, options);
    var rows = [];
    project.codes.forEach(function (code) {
      (options.coders || ['A', 'llm']).forEach(function (coder) {
        var coded = codedSet(project, code.id, coder);
        rows.push(Object.assign({ code_id: code.id, code_name: code.name, coder: coder },
          measures(units.filter(function (item) { return coded.has(item.id); }).length, units)));
      });
    });
    return rows;
  }
  function matrix(project, dimension, options) {
    if (dimension !== 'speaker' && dimension !== 'source_type') throw new Error('Invalid matrix dimension');
    options = options || {};
    var sources = new Map(project.sources.map(function (source) { return [source.id, source]; }));
    var groups = new Map();
    selectedUnits(project, options).forEach(function (item) {
      var source = sources.get(item.source_id);
      var group = dimension === 'speaker' ? item.speaker : (source ? source.type : null);
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(item);
    });
    var rows = [];
    groups.forEach(function (units, group) {
      frequencies(Object.assign({}, project, { units: units }), { coders: options.coders }).forEach(function (row) {
        rows.push(Object.assign({ dimension: dimension, group: group }, row));
      });
    });
    return rows;
  }
  function cooccurrence(project, options) {
    options = options || {};
    var units = selectedUnits(project, options);
    var rows = [];
    (options.coders || ['A', 'llm']).forEach(function (coder) {
      project.codes.forEach(function (left, i) {
        project.codes.slice(i + 1).forEach(function (right) {
          var a = codedSet(project, left.id, coder), b = codedSet(project, right.id, coder);
          rows.push(Object.assign({ code_a: left.id, code_b: right.id, coder: coder },
            measures(units.filter(function (item) { return a.has(item.id) && b.has(item.id); }).length, units)));
        });
      });
    });
    return rows;
  }
  function tokenKey(word) {
    return word.toLocaleLowerCase('en').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  }
  function tokens(text) { return normalize(text).trim().split(/\s+/u).filter(Boolean); }
  var DEFAULT_STOPWORDS = ['a', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'for',
    'from', 'he', 'her', 'his', 'i', 'in', 'is', 'it', 'its', 'of', 'on', 'or', 'our',
    'she', 'that', 'the', 'their', 'they', 'this', 'to', 'was', 'we', 'were', 'with', 'you'];
  function wordFrequency(project, options) {
    options = options || {};
    var stopwords = new Set((options.stopwords || DEFAULT_STOPWORDS).map(tokenKey));
    var counts = new Map();
    selectedUnits(project, options).forEach(function (item) {
      tokens(item.text).map(tokenKey).forEach(function (word) {
        if (word && !stopwords.has(word)) counts.set(word, (counts.get(word) || 0) + 1);
      });
    });
    return Array.from(counts, function (pair) { return { word: pair[0], count: pair[1] }; })
      .sort(function (a, b) { return b.count - a.count || a.word.localeCompare(b.word, 'en'); });
  }
  function kwic(project, query, options) {
    options = options || {};
    var needle = tokenKey(String(query || '').trim());
    if (!needle || /\s/u.test(needle)) return [];
    var rows = [];
    selectedUnits(project, options).forEach(function (item) {
      var words = tokens(item.text);
      words.forEach(function (word, index) {
        if (tokenKey(word) === needle) rows.push({ unit_id: item.id, source_id: item.source_id,
          speaker: item.speaker, token_index: index, before: words.slice(Math.max(0, index - 5), index).join(' '),
          keyword: word, after: words.slice(index + 1, index + 6).join(' ') });
      });
    });
    return rows;
  }
  function overlapUnits(project, options) {
    // A code_id:null coding with meta.reviewed:true records a completed empty review.
    var reviewed = { A: new Set(), llm: new Set() };
    var validCodes = new Set(project.codes.map(function (code) { return code.id; }));
    project.codings.forEach(function (coding) {
      if (reviewed[coding.coder] && (validCodes.has(coding.code_id) ||
          (coding.code_id === null && coding.meta && coding.meta.reviewed === true))) {
        reviewed[coding.coder].add(coding.unit_id);
      }
    });
    return selectedUnits(project, options).filter(function (item) {
      return reviewed.A.has(item.id) && reviewed.llm.has(item.id);
    });
  }
  function reliability(project, options) {
    var units = overlapUnits(project, options);
    return project.codes.filter(function (code) { return !code.builtin; }).map(function (code) {
      var a = codedSet(project, code.id, 'A'), b = codedSet(project, code.id, 'llm');
      var table = { both: 0, a_only: 0, llm_only: 0, neither: 0 };
      units.forEach(function (item) {
        table[a.has(item.id) ? (b.has(item.id) ? 'both' : 'a_only') :
          (b.has(item.id) ? 'llm_only' : 'neither')] += 1;
      });
      var n = units.length;
      var po = n ? (table.both + table.neither) / n : null;
      // Integer marginal products detect p_e=1 without a floating-point tolerance.
      var numerator = (table.both + table.a_only) * (table.both + table.llm_only) +
        (table.llm_only + table.neither) * (table.a_only + table.neither);
      var pe = n ? numerator / (n * n) : null;
      var undefinedKappa = !n || numerator === n * n;
      return { code_id: code.id, code_name: code.name, n: n, table: table, p_o: po, p_e: pe,
        kappa: undefinedKappa ? null : (po - pe) / (1 - pe),
        status: undefinedKappa ? 'undefined' : 'defined',
        reason: !n ? 'no_overlap' : (undefinedKappa ? 'p_e_equals_1' : null) };
    });
  }
  function disagreements(project, options) {
    var codes = new Map(project.codes.filter(function (code) { return !code.builtin; })
      .map(function (code) { return [code.id, code]; }));
    return overlapUnits(project, options).reduce(function (rows, item) {
      function layer(coder) {
        var ids = new Set(project.codings.filter(function (coding) {
          return coding.unit_id === item.id && coding.coder === coder && codes.has(coding.code_id);
        }).map(function (coding) { return coding.code_id; }));
        return Array.from(ids).sort();
      }
      var a = layer('A'), b = layer('llm');
      if (JSON.stringify(a) !== JSON.stringify(b)) rows.push({ unit_id: item.id,
        source_id: item.source_id, speaker: item.speaker, text: item.text, a_codes: a, llm_codes: b,
        llm_evidence: project.codings.filter(function (coding) {
          return coding.unit_id === item.id && coding.coder === 'llm' && codes.has(coding.code_id);
        }).map(function (coding) { return { code_id: coding.code_id, evidence: coding.evidence || '' }; }) });
      return rows;
    }, []);
  }

  // DOM-free project commands. Like addSource, these mutate only the supplied project.
  function copy(value) { return JSON.parse(JSON.stringify(value)); }
  function record(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
  function required(items, id, label) {
    var found = items.find(function (item) { return item.id === id; });
    if (!found) throw new Error('Unknown ' + label);
    return found;
  }
  function removeWhere(project, collection, predicate, action) {
    project[collection] = project[collection].filter(function (item) {
      if (!predicate(item)) return true;
      appendLog(project, action, { removed: item });
      return false;
    });
  }
  function updateSource(project, id, changes) {
    var source = required(project.sources, id, 'source');
    if (typeof changes.name !== 'string' || !changes.name.trim()) throw new Error('Source name is required');
    if (['fieldnote', 'writeup', 'focus_group'].indexOf(changes.type) < 0) throw new Error('Invalid source type');
    if (!record(changes.attrs) || Object.keys(changes.attrs).some(function (key) {
      return typeof changes.attrs[key] !== 'string';
    })) throw new Error('Attributes must be key-value text pairs');
    var before = copy(source);
    source.name = changes.name.trim(); source.type = changes.type; source.attrs = copy(changes.attrs);
    appendLog(project, 'source.edit', { before: before, after: source });
    return source;
  }
  function deleteUnit(project, id) {
    required(project.units, id, 'unit');
    removeWhere(project, 'codings', function (c) { return c.unit_id === id; }, 'coding.delete');
    removeWhere(project, 'memos', function (m) { return m.target_type === 'unit' && m.target_id === id; }, 'memo.delete');
    removeWhere(project, 'units', function (u) { return u.id === id; }, 'unit.delete');
  }
  function deleteSource(project, id) {
    required(project.sources, id, 'source');
    project.units.filter(function (u) { return u.source_id === id; }).forEach(function (u) { deleteUnit(project, u.id); });
    removeWhere(project, 'sources', function (s) { return s.id === id; }, 'source.delete');
  }
  function updateUnit(project, id, changes) {
    var item = required(project.units, id, 'unit');
    if (typeof changes.text !== 'string' || !changes.text.trim()) throw new Error('Unit text is required');
    if (changes.speaker !== null && typeof changes.speaker !== 'string') throw new Error('Invalid speaker');
    var before = copy(item);
    item.text = normalize(changes.text).trim(); item.speaker = changes.speaker || null;
    item.word_count = wordCount(item.text);
    appendLog(project, 'unit.edit', { before: before, after: item });
    return item;
  }
  function saveCode(project, changes, id) {
    var old = id ? required(project.codes, id, 'code') : null;
    var code = Object.assign({ id: id || generateId(project.codes, 'c'), name: '', parent_id: null,
      kind: 'nominal', scale_max: 5, origin: 'emergent', definition: '', include: '', exclude: '',
      example: '', builtin: false }, old || {});
    ['name', 'parent_id', 'kind', 'scale_max', 'origin', 'definition', 'include', 'exclude', 'example'].forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(changes, key)) code[key] = changes[key];
    });
    if (typeof code.name !== 'string' || !code.name.trim()) throw new Error('Code name is required');
    code.name = code.name.trim();
    if (['nominal', 'rating'].indexOf(code.kind) < 0 || !Number.isInteger(code.scale_max) || code.scale_max < 1) {
      throw new Error('Choose nominal or a rating scale with an integer maximum of at least 1');
    }
    if (['a_priori', 'emergent'].indexOf(code.origin) < 0) throw new Error('Invalid code origin');
    ['definition', 'include', 'exclude', 'example'].forEach(function (key) {
      if (typeof code[key] !== 'string') throw new Error('Code descriptions must be text');
    });
    if (old && old.builtin && (code.name !== old.name || code.parent_id !== null || code.kind !== 'nominal')) {
      throw new Error('Built-in names, hierarchy and kind are protected');
    }
    if (code.parent_id !== null) {
      var parent = required(project.codes, code.parent_id, 'parent code');
      if (parent.id === code.id || parent.parent_id !== null || project.codes.some(function (c) {
        return c.parent_id === code.id;
      })) throw new Error('Codes support two levels only; move child codes first');
    }
    if (old && project.codings.some(function (c) { return c.code_id === id; }) &&
        (old.kind !== code.kind || (code.kind === 'rating' && old.scale_max !== code.scale_max))) {
      throw new Error('Remove existing codings before changing this code’s kind or rating scale');
    }
    if (old) {
      var before = copy(old);
      Object.assign(old, code);
      appendLog(project, 'code.edit', { before: before, after: old });
      return old;
    }
    project.codes.push(code); appendLog(project, 'code.create', { code: code }); return code;
  }
  function deleteCode(project, id) {
    var code = required(project.codes, id, 'code');
    if (code.builtin) throw new Error('Built-in codes cannot be deleted');
    project.codes.filter(function (c) { return c.parent_id === id; }).forEach(function (child) {
      var before = copy(child); child.parent_id = null;
      appendLog(project, 'code.edit', { before: before, after: child });
    });
    removeWhere(project, 'codings', function (c) { return c.code_id === id; }, 'coding.delete');
    removeWhere(project, 'memos', function (m) { return m.target_type === 'code' && m.target_id === id; }, 'memo.delete');
    removeWhere(project, 'codes', function (c) { return c.id === id; }, 'code.delete');
  }
  function mergeCodes(project, sourceId, targetId) {
    var source = required(project.codes, sourceId, 'source code');
    var target = required(project.codes, targetId, 'target code');
    if (sourceId === targetId || source.builtin) throw new Error('Choose a different code; built-ins cannot be merged away');
    if (source.kind !== target.kind || (source.kind === 'rating' && source.scale_max !== target.scale_max)) {
      throw new Error('Merge requires matching code kinds and rating scales');
    }
    // Promote a target child before moving the other children, avoiding cycles and a third level.
    if (target.parent_id === sourceId) {
      var beforeTarget = copy(target); target.parent_id = null;
      appendLog(project, 'code.edit', { before: beforeTarget, after: target });
    }
    project.codes.filter(function (c) { return c.parent_id === sourceId; }).forEach(function (c) {
      var before = copy(c); c.parent_id = target.parent_id === null ? targetId : null;
      appendLog(project, 'code.edit', { before: before, after: c });
    });
    var moving = project.codings.filter(function (c) { return c.code_id === sourceId; });
    moving.forEach(function (c) {
      var collision = project.codings.some(function (other) {
        return other !== c && other.code_id === targetId && other.unit_id === c.unit_id && other.coder === c.coder;
      });
      if (collision) {
        project.codings.splice(project.codings.indexOf(c), 1);
        appendLog(project, 'coding.delete', { reason: 'merge_duplicate_target_wins', removed: c });
      } else {
        var before = copy(c); c.code_id = targetId;
        appendLog(project, 'coding.edit', { before: before, after: c });
      }
    });
    project.memos.filter(function (m) { return m.target_type === 'code' && m.target_id === sourceId; }).forEach(function (m) {
      var before = copy(m); m.target_id = targetId;
      appendLog(project, 'memo.edit', { before: before, after: m });
    });
    removeWhere(project, 'codes', function (c) { return c.id === sourceId; }, 'code.delete');
    appendLog(project, 'code.merge', { source: source, target_id: targetId, duplicate_policy: 'target_wins' });
  }
  function setCoding(project, unitId, codeId, value) {
    required(project.units, unitId, 'unit');
    var code = required(project.codes, codeId, 'code');
    if (code.kind === 'rating' && (!Number.isInteger(value) || value < 1 || value > code.scale_max)) {
      throw new Error('Rating must be an integer from 1 to ' + code.scale_max);
    }
    var existing = project.codings.find(function (c) { return c.unit_id === unitId && c.code_id === codeId && c.coder === 'A'; });
    var coding = { unit_id: unitId, code_id: codeId, coder: 'A', value: code.kind === 'rating' ? value : null,
      evidence: '', meta: {}, ts: new Date().toISOString() };
    if (existing) {
      var before = copy(existing); Object.assign(existing, coding);
      appendLog(project, 'coding.edit', { before: before, after: existing }); return existing;
    }
    project.codings.push(coding); appendLog(project, 'coding.create', { coding: coding }); return coding;
  }
  function deleteCoding(project, unitId, codeId, coder) {
    if (['A', 'llm'].indexOf(coder) < 0) throw new Error('Invalid coder');
    removeWhere(project, 'codings', function (c) {
      return c.unit_id === unitId && c.code_id === codeId && c.coder === coder;
    }, 'coding.delete');
  }
  function acceptLLMCoding(project, unitId, codeId) {
    var machine = project.codings.find(function (c) { return c.unit_id === unitId && c.code_id === codeId && c.coder === 'llm'; });
    if (!machine || codeId === null) throw new Error('Machine coding not found');
    // Never overwrite an existing human decision, including an existing rating.
    if (project.codings.some(function (c) { return c.unit_id === unitId && c.code_id === codeId && c.coder === 'A'; })) {
      throw new Error('Coder A already has this code; remove it first to accept the machine value');
    }
    var coding = setCoding(project, unitId, codeId, machine.value);
    coding.evidence = machine.evidence;
    coding.meta = Object.assign({}, copy(machine.meta), { accepted_from_llm: true, llm_ts: machine.ts });
    // Log the full accepted record as well as the initial creation.
    appendLog(project, 'coding.accept_llm', { coding: coding }); return coding;
  }
  function saveMemo(project, targetType, targetId, text, id) {
    if (['project', 'unit', 'code'].indexOf(targetType) < 0) throw new Error('Invalid memo target');
    if (targetType === 'project' && targetId !== null) throw new Error('Project memos have no target ID');
    if (targetType !== 'project') required(project[targetType === 'unit' ? 'units' : 'codes'], targetId, 'memo target');
    if (typeof text !== 'string' || !text.trim()) throw new Error('Memo text is required');
    var old = id ? required(project.memos, id, 'memo') : null;
    if (old && (old.target_type !== targetType || old.target_id !== targetId)) throw new Error('Memo target cannot change');
    var memo = { id: id || generateId(project.memos, 'm'), target_type: targetType, target_id: targetId,
      text: text, ts: new Date().toISOString() };
    if (old) {
      var before = copy(old); Object.assign(old, memo);
      appendLog(project, 'memo.edit', { before: before, after: old }); return old;
    }
    project.memos.push(memo); appendLog(project, 'memo.create', { memo: memo }); return memo;
  }
  function deleteMemo(project, id) {
    required(project.memos, id, 'memo');
    removeWhere(project, 'memos', function (m) { return m.id === id; }, 'memo.delete');
  }
  function filterUnits(project, options) {
    options = options || {};
    return selectedUnits(project, options).filter(function (u) {
      return !options.code_id || project.codings.some(function (c) {
        return c.unit_id === u.id && c.code_id === options.code_id && (!options.coder || c.coder === options.coder);
      });
    });
  }
  function validateProject(project) {
    var errors = [];
    function check(ok, message) { if (!ok) errors.push(message); }
    function str(v) { return typeof v === 'string'; }
    function nonempty(v) { return str(v) && v.trim().length > 0; }
    function timestamp(v) { return str(v) && Number.isFinite(Date.parse(v)); }
    if (!record(project)) return { valid: false, errors: ['Project must be an object'] };
    check(project.version === 1, 'Project version must be 1');
    if (project.settings !== undefined) check(record(project.settings) && (project.settings.stopwords === undefined ||
      Array.isArray(project.settings.stopwords) && project.settings.stopwords.every(str)), 'Invalid stopword settings');
    var collections = ['sources', 'units', 'codes', 'codings', 'memos', 'log'];
    collections.forEach(function (key) { check(Array.isArray(project[key]), key + ' must be an array'); });
    if (errors.length) return { valid: false, errors: errors };
    collections.forEach(function (key) {
      check(project[key].every(record), key + ' entries must be objects');
      if (['codings', 'log'].indexOf(key) < 0) {
        var ids = project[key].filter(record).map(function (item) { return item.id; });
        check(ids.every(nonempty) && new Set(ids).size === ids.length, key + ' IDs must be nonempty and unique');
      }
    });
    if (errors.length) return { valid: false, errors: errors };
    var sources = new Set(project.sources.map(function (s) { return s.id; }));
    var units = new Set(project.units.map(function (u) { return u.id; }));
    var codes = new Map(project.codes.map(function (c) { return [c.id, c]; }));
    project.sources.forEach(function (s) {
      check(nonempty(s.name) && ['fieldnote', 'writeup', 'focus_group'].indexOf(s.type) >= 0 && str(s.text) &&
        record(s.attrs) && Object.keys(s.attrs).every(function (k) { return str(s.attrs[k]); }), 'Invalid source ' + s.id);
    });
    project.units.forEach(function (u) {
      check(sources.has(u.source_id) && Number.isInteger(u.index) && u.index >= 0 &&
        (u.speaker === null || str(u.speaker)) && nonempty(u.text) && u.word_count === wordCount(u.text), 'Invalid unit ' + u.id);
    });
    project.codes.forEach(function (c) {
      var parent = codes.get(c.parent_id);
      check(nonempty(c.name) && ['nominal', 'rating'].indexOf(c.kind) >= 0 && Number.isInteger(c.scale_max) && c.scale_max >= 1 &&
        ['a_priori', 'emergent'].indexOf(c.origin) >= 0 && typeof c.builtin === 'boolean' &&
        ['definition', 'include', 'exclude', 'example'].every(function (key) { return str(c[key]); }) &&
        (c.parent_id === null || (parent && parent.id !== c.id && parent.parent_id === null)), 'Invalid code ' + c.id);
    });
    ['Good quote', 'Struggling to code', 'Left off here'].forEach(function (name) {
      check(project.codes.filter(function (c) { return c.builtin && c.name === name && c.parent_id === null && c.kind === 'nominal'; }).length === 1,
        'Required built-in code: ' + name);
    });
    check(project.codes.filter(function (c) { return c.builtin; }).length === 3, 'Exactly three built-in codes are required');
    var keys = new Set();
    project.codings.forEach(function (c) {
      var code = codes.get(c.code_id), empty = c.code_id === null && record(c.meta) && c.meta.reviewed === true;
      var key = JSON.stringify([c.unit_id, c.code_id, c.coder]);
      check(!keys.has(key), 'Duplicate coding for ' + c.unit_id); keys.add(key);
      check(units.has(c.unit_id) && ['A', 'llm'].indexOf(c.coder) >= 0 && str(c.evidence) && record(c.meta) && timestamp(c.ts) &&
        (empty ? c.value === null : code && (code.kind === 'nominal' ? c.value === null :
          Number.isInteger(c.value) && c.value >= 1 && c.value <= code.scale_max)), 'Invalid coding for ' + c.unit_id);
    });
    project.memos.forEach(function (m) {
      check(str(m.text) && timestamp(m.ts) && ((m.target_type === 'project' && m.target_id === null) ||
        (m.target_type === 'unit' && units.has(m.target_id)) || (m.target_type === 'code' && codes.has(m.target_id))), 'Invalid memo ' + m.id);
    });
    project.log.forEach(function (l) { check(timestamp(l.ts) && nonempty(l.action) && record(l.detail), 'Invalid log entry'); });
    return { valid: errors.length === 0, errors: errors };
  }
  function serializeProject(project) {
    var result = validateProject(project);
    if (!result.valid) throw new Error(result.errors.slice(0, 6).join('; '));
    return JSON.stringify(project, null, 2);
  }
  function parseProject(text) {
    var project;
    try { project = JSON.parse(text); } catch (error) { throw new Error('Invalid JSON: ' + error.message); }
    var result = validateProject(project);
    if (!result.valid) throw new Error(result.errors.slice(0, 6).join('; '));
    return project;
  }

  // Canonical JSON sorts object keys recursively; array order is significant.
  function canonicalJSON(value) {
    if (Array.isArray(value)) return '[' + value.map(canonicalJSON).join(',') + ']';
    if (record(value)) return '{' + Object.keys(value).sort().map(function (key) {
      return JSON.stringify(key) + ':' + canonicalJSON(value[key]);
    }).join(',') + '}';
    return JSON.stringify(value);
  }
  // Small synchronous SHA-256 so codebook versions also work on file:// without SubtleCrypto.
  function sha256(text) {
    var bytes = [];
    Array.from(String(text)).forEach(function (char) {
      var cp = char.codePointAt(0);
      if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
      if (cp < 128) bytes.push(cp);
      else if (cp < 2048) bytes.push(192 | cp >> 6, 128 | cp & 63);
      else if (cp < 65536) bytes.push(224 | cp >> 12, 128 | cp >> 6 & 63, 128 | cp & 63);
      else bytes.push(240 | cp >> 18, 128 | cp >> 12 & 63, 128 | cp >> 6 & 63, 128 | cp & 63);
    });
    var bitLength = bytes.length * 8;
    bytes.push(128);
    while (bytes.length % 64 !== 56) bytes.push(0);
    var high = Math.floor(bitLength / 0x100000000), low = bitLength >>> 0;
    [high, low].forEach(function (word) { bytes.push(word >>> 24, word >>> 16 & 255, word >>> 8 & 255, word & 255); });
    var h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var k = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
      0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    function rotr(x, n) { return x >>> n | x << 32 - n; }
    for (var offset = 0; offset < bytes.length; offset += 64) {
      var w = [];
      for (var i = 0; i < 16; i++) w[i] = bytes[offset+i*4] << 24 | bytes[offset+i*4+1] << 16 | bytes[offset+i*4+2] << 8 | bytes[offset+i*4+3];
      for (i = 16; i < 64; i++) {
        var x = w[i-15], y = w[i-2];
        w[i] = (w[i-16] + (rotr(x,7)^rotr(x,18)^x>>>3) + w[i-7] + (rotr(y,17)^rotr(y,19)^y>>>10)) | 0;
      }
      var a=h[0], b=h[1], c=h[2], d=h[3], e=h[4], f=h[5], g=h[6], v=h[7];
      for (i = 0; i < 64; i++) {
        var t1 = (v + (rotr(e,6)^rotr(e,11)^rotr(e,25)) + (e&f ^ ~e&g) + k[i] + w[i]) | 0;
        var t2 = ((rotr(a,2)^rotr(a,13)^rotr(a,22)) + (a&b ^ a&c ^ b&c)) | 0;
        v=g; g=f; f=e; e=(d+t1)|0; d=c; c=b; b=a; a=(t1+t2)|0;
      }
      [a,b,c,d,e,f,g,v].forEach(function (value, j) { h[j] = (h[j] + value) | 0; });
    }
    return h.map(function (value) { return (value >>> 0).toString(16).padStart(8, '0'); }).join('');
  }
  function exportCodebook(project, timestamp) {
    var codes = project.codes.filter(function (c) { return !c.builtin; }).map(function (c) {
      var out = {};
      ['id','name','parent_id','kind','scale_max','definition','include','exclude','example'].forEach(function (key) { out[key] = c[key]; });
      return out;
    });
    return { codebook_version: sha256(canonicalJSON(codes)).slice(0,12),
      exported_at: timestamp || new Date().toISOString(), codes: codes };
  }
  function codebookImportSignature(project) {
    return canonicalJSON({ codes: project.codes, codings: project.codings });
  }
  function planCodebookImport(project, json) {
    if (!record(json) || !Array.isArray(json.codes)) throw new Error('Codebook must be an object with a codes array');
    if (['sources', 'units', 'codings', 'memos', 'log'].some(function (key) { return Object.prototype.hasOwnProperty.call(json, key); })) throw new Error('Choose an exported codebook.json, not a project file');
    if (json.codebook_version !== undefined && typeof json.codebook_version !== 'string') throw new Error('codebook_version must be text');
    var descriptions = ['definition', 'include', 'exclude', 'example'];
    var byId = new Map(), siblings = new Set();
    var codes = json.codes.map(function (input, index) {
      var label = 'Code ' + (index + 1);
      if (!record(input) || typeof input.name !== 'string' || !input.name.trim()) throw new Error(label + ': non-empty name is required');
      var c = Object.assign({ parent_id: null, kind: 'nominal', scale_max: 5, origin: 'a_priori', definition: '', include: '', exclude: '', example: '' }, copy(input));
      c.name = c.name.trim();
      if (c.id !== undefined && (typeof c.id !== 'string' || !c.id.trim() || byId.has(c.id))) throw new Error(label + ': id must be non-empty and unique');
      if (c.parent_id !== null && (typeof c.parent_id !== 'string' || !c.parent_id.trim())) throw new Error(label + ': invalid parent_id');
      if (['nominal', 'rating'].indexOf(c.kind) < 0) throw new Error(label + ': kind must be nominal or rating');
      if (c.kind === 'rating' && input.scale_max === undefined) throw new Error(label + ': rating scale_max is required');
      if (!Number.isInteger(c.scale_max) || c.scale_max < (c.kind === 'rating' ? 2 : 1)) throw new Error(label + ': scale_max must be an integer of at least ' + (c.kind === 'rating' ? 2 : 1));
      if (['a_priori', 'emergent'].indexOf(c.origin) < 0) throw new Error(label + ': invalid origin');
      descriptions.forEach(function (key) { if (typeof c[key] !== 'string') throw new Error(label + ': ' + key + ' must be text'); });
      var sibling = JSON.stringify([c.parent_id, c.name.toLowerCase()]);
      if (siblings.has(sibling)) throw new Error(label + ': duplicate name within the same parent');
      siblings.add(sibling);
      if (c.id !== undefined) byId.set(c.id, c);
      return c;
    });
    codes.forEach(function (c) {
      if (c.parent_id === null) return;
      var parent = byId.get(c.parent_id);
      if (!parent) throw new Error('Unknown parent_id for ' + c.name);
      if (parent === c || parent.parent_id !== null) throw new Error('Codebook supports two levels only: ' + c.name);
    });
    var working = copy(project.codes), remapped = new Map(), entries = [], warnings = [];
    var builtinNames = new Set(project.codes.filter(function (c) { return c.builtin; }).map(function (c) { return c.name.trim().toLowerCase(); }));
    // Parents first, even when the source file lists children before parents.
    codes.filter(function (c) { return c.parent_id === null; }).concat(codes.filter(function (c) { return c.parent_id !== null; })).forEach(function (c) {
      var parentId = c.parent_id === null ? null : remapped.get(c.parent_id);
      var reason = builtinNames.has(c.name.toLowerCase()) ? 'Built-in name is protected' : parentId === undefined ? 'Parent code was skipped' : '';
      if (reason) { entries.push({ action: 'skipped', name: c.name, parent_id: parentId || null, fields: [], reason: reason }); return; }
      var matches = working.filter(function (existing) { return existing.parent_id === parentId && existing.name.trim().toLowerCase() === c.name.toLowerCase(); });
      if (matches.length > 1) throw new Error('Ambiguous existing code name within the same parent: ' + c.name);
      var old = matches[0], next, fields;
      if (old) {
        next = copy(old);
        descriptions.concat(['kind', 'scale_max']).forEach(function (key) { next[key] = c[key]; });
        if (project.codings.some(function (coding) { return coding.code_id === old.id; }) && (next.kind !== old.kind || next.scale_max !== old.scale_max)) {
          next.kind = old.kind; next.scale_max = old.scale_max;
          warnings.push(c.name + ': kind and scale_max kept because this code already has codings.');
        }
        fields = descriptions.concat(['kind', 'scale_max']).filter(function (key) { return old[key] !== next[key]; });
        Object.assign(old, next);
      } else {
        // Reserve source IDs too, so new IDs cannot accidentally reuse an imported ID.
        next = { id: generateId(working.concat(codes), 'c'), name: c.name, parent_id: parentId, kind: c.kind,
          scale_max: c.scale_max, origin: c.origin, builtin: false };
        descriptions.forEach(function (key) { next[key] = c[key]; });
        working.push(next); fields = [];
      }
      if (c.id !== undefined) remapped.set(c.id, next.id);
      entries.push({ action: old ? (fields.length ? 'updated' : 'unchanged') : 'added', name: c.name,
        parent_id: parentId, fields: fields, code: copy(next), reason: '' });
    });
    var counts = { added: 0, updated: 0, unchanged: 0, skipped: 0 };
    entries.forEach(function (e) { counts[e.action]++; });
    return { source: copy(json), signature: codebookImportSignature(project), entries: entries, warnings: warnings,
      counts: counts, codebook_version: json.codebook_version || null };
  }
  function applyCodebookImport(project, plan, timestamp) {
    if (!plan || plan.signature !== codebookImportSignature(project)) throw new Error('Project changed. Preview this codebook import again before applying.');
    var fresh = planCodebookImport(project, plan.source), result = copy(project);
    fresh.entries.forEach(function (entry) {
      if (entry.action === 'added') result.codes.push(copy(entry.code));
      else if (entry.action === 'updated') Object.assign(required(result.codes, entry.code.id, 'code'), copy(entry.code));
    });
    var ts = timestamp === undefined ? new Date().toISOString() : timestamp;
    if (typeof ts !== 'string' || !Number.isFinite(Date.parse(ts))) throw new Error('Invalid import timestamp');
    result.log.push({ ts: ts, action: 'codebook.import', detail: Object.assign({}, fresh.counts,
      { codebook_version: fresh.codebook_version, warnings: fresh.warnings, entries: fresh.entries }) });
    return result;
  }
  function exportUnitsJSONL(project, options) {
    var sources = new Map(project.sources.map(function (s) { return [s.id,s]; }));
    var lines = filterUnits(project, options).map(function (u) {
      return JSON.stringify({ unit_id: u.id, source_id: u.source_id, source_type: sources.get(u.source_id).type,
        speaker: u.speaker, text: u.text, word_count: u.word_count });
    });
    return lines.length ? lines.join('\n') + '\n' : '';
  }
  function codesheet(project, coder) {
    if (['A','llm'].indexOf(coder) < 0) throw new Error('Invalid coder');
    var sources = new Map(project.sources.map(function (s) { return [s.id,s]; }));
    var assignments = new Map(project.codings.filter(function (c) { return c.coder === coder; })
      .map(function (c) { return [JSON.stringify([c.unit_id,c.code_id]),c]; }));
    return project.units.map(function (u) {
      var source = sources.get(u.source_id);
      return { unit_id: u.id, source: source.name, source_type: source.type, speaker: u.speaker,
        word_count: u.word_count, values: project.codes.map(function (code) {
          var c = assignments.get(JSON.stringify([u.id,code.id]));
          return code.kind === 'rating' ? (c ? c.value : '') : (c ? 1 : 0);
        }) };
    });
  }
  function csv(rows) {
    return '\uFEFF' + rows.map(function (row) {
      return row.map(function (value) {
        var text = value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
        return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
      }).join(',');
    }).join('\r\n') + '\r\n';
  }
  function exportCSVs(project, coder) {
    coder = coder || 'A';
    function objects(rows, fields) { return csv([fields].concat(rows.map(function (r) { return fields.map(function (f) { return r[f]; }); }))); }
    var stats = ['code_id','code_name','coder','units_coded','total_units','total_words','share','rate_per_1000_words'];
    var rel = reliability(project).map(function (r) {
      return Object.assign({}, r, r.table, { p_o: r.p_o === null ? 'undefined' : r.p_o,
        p_e: r.p_e === null ? 'undefined' : r.p_e, kappa: r.kappa === null ? 'undefined' : r.kappa });
    });
    return {
      codebook: objects(project.codes, ['id','name','parent_id','kind','scale_max','origin','definition','include','exclude','example','builtin']),
      codesheet: csv([['unit_id','source','source_type','speaker','word_count'].concat(project.codes.map(function (c) { return c.id + ': ' + c.name; }))]
        .concat(codesheet(project,coder).map(function (r) { return [r.unit_id,r.source,r.source_type,r.speaker,r.word_count].concat(r.values); }))),
      frequencies: objects(frequencies(project),stats),
      matrix: objects(matrix(project,'speaker').concat(matrix(project,'source_type')), ['dimension','group'].concat(stats)),
      cooccurrence: objects(cooccurrence(project), ['code_a','code_b','coder','units_coded','total_units','total_words','share','rate_per_1000_words']),
      reliability: objects(rel, ['code_id','code_name','n','both','a_only','llm_only','neither','p_o','p_e','kappa','status','reason']),
      disagreements: objects(disagreements(project), ['unit_id','source_id','speaker','text','a_codes','llm_codes','llm_evidence'])
    };
  }
  function setStopwords(project, words) {
    if (!Array.isArray(words) || !words.every(function (w) { return typeof w === 'string'; })) throw new Error('Stopwords must be text');
    var cleaned = Array.from(new Set(words.map(tokenKey).filter(Boolean)));
    var before = project.settings && project.settings.stopwords || DEFAULT_STOPWORDS;
    if (JSON.stringify(before) === JSON.stringify(cleaned)) return;
    if (!project.settings) project.settings = {};
    project.settings.stopwords = cleaned;
    appendLog(project,'settings.stopwords.edit',{ before: before, after: cleaned });
  }
  function importSignature(project) {
    return sha256(canonicalJSON({ codes: project.codes, units: project.units, codings: project.codings }));
  }
  function previewLLMImport(project, text) {
    var version = exportCodebook(project).codebook_version;
    var units = new Set(project.units.map(function (u) { return u.id; }));
    var codes = new Map(project.codes.map(function (c) { return [c.id,c]; }));
    var existing = new Set(project.codings.filter(function (c) { return c.coder === 'llm'; })
      .map(function (c) { return JSON.stringify([c.unit_id,c.code_id]); }));
    var seen = new Set(), warnings = new Set(), entries = [], skipped = [], added = 0, replaced = 0;
    normalize(text).split('\n').forEach(function (line, index) {
      if (!line.trim()) return;
      try {
        var c;
        try { c = JSON.parse(line); } catch (error) { throw new Error('Invalid JSON'); }
        if (!record(c)) throw new Error('Expected an object');
        if (!units.has(c.unit_id)) throw new Error('Unknown unit_id');
        if (c.coder !== 'llm') throw new Error('coder must be llm; human codings are never imported');
        if (!record(c.meta)) throw new Error('meta must be an object');
        if (typeof c.evidence !== 'string') throw new Error('evidence must be text');
        if (typeof c.ts !== 'string' || !Number.isFinite(Date.parse(c.ts))) throw new Error('ts must be a valid timestamp');
        var code = codes.get(c.code_id);
        if (c.code_id === null) {
          if (c.meta.reviewed !== true || c.value !== null) throw new Error('Empty review requires meta.reviewed true and value null');
        } else {
          if (!code) throw new Error('Unknown code_id');
          if (code.kind === 'rating' ? !Number.isInteger(c.value) || c.value < 1 || c.value > code.scale_max : c.value !== null) {
            throw new Error(code.kind === 'rating' ? 'Rating value must be an integer from 1 to ' + code.scale_max : 'Nominal value must be null');
          }
        }
        var key = JSON.stringify([c.unit_id,c.code_id]);
        if (seen.has(key)) throw new Error('Duplicate unit/code in file; first valid line wins');
        seen.add(key);
        var coding = { unit_id:c.unit_id, code_id:c.code_id, coder:'llm', value:c.value, evidence:c.evidence, meta:copy(c.meta), ts:c.ts };
        var action = existing.has(key) ? 'replaced' : 'added';
        if (action === 'added') added++; else replaced++;
        entries.push({ line:index+1, action:action, coding:coding });
        if (c.meta.codebook_version && c.meta.codebook_version !== version) warnings.add('Codebook version mismatch: ' + c.meta.codebook_version + ' (current ' + version + ')');
      } catch (error) { skipped.push({ line:index+1, reason:error.message }); }
    });
    entries.filter(function (e) { return e.coding.code_id === null; }).forEach(function (e) {
      if (project.codings.concat(entries.map(function (v) { return v.coding; })).some(function (c) {
        return c.coder === 'llm' && c.unit_id === e.coding.unit_id && c.code_id !== null;
      })) warnings.add('Empty review for ' + e.coding.unit_id + ' does not remove existing or supplied machine assignments. Remove unwanted machine codes explicitly.');
    });
    return { text:String(text), signature:importSignature(project), entries:entries, added:added, replaced:replaced,
      skipped:skipped, warnings:Array.from(warnings), codebook_version:version };
  }
  function applyLLMImport(project, preview) {
    if (!preview || preview.signature !== importSignature(project)) throw new Error('Project changed. Preview this import again before committing.');
    // Revalidate from the original text rather than trusting mutable preview entries.
    var fresh = previewLLMImport(project,preview.text);
    fresh.entries.forEach(function (entry) {
      var c = entry.coding;
      var old = project.codings.find(function (v) { return v.coder === 'llm' && v.unit_id === c.unit_id && v.code_id === c.code_id; });
      if (old) { var before = copy(old); Object.assign(old,copy(c)); appendLog(project,'coding.edit',{ before:before, after:old, reason:'llm_import' }); }
      else { project.codings.push(copy(c)); appendLog(project,'coding.create',{ coding:c, reason:'llm_import' }); }
    });
    appendLog(project,'llm.import',{ added:fresh.added, replaced:fresh.replaced, skipped:fresh.skipped.length,
      models:Array.from(new Set(fresh.entries.map(function (e) { return e.coding.meta.model; }).filter(Boolean))),
      codebook_versions:Array.from(new Set(fresh.entries.map(function (e) { return e.coding.meta.codebook_version; }).filter(Boolean))),
      current_codebook_version:fresh.codebook_version, warnings:fresh.warnings });
    return fresh;
  }

  return { planCodebookImport: planCodebookImport, applyCodebookImport: applyCodebookImport,
    canonicalJSON: canonicalJSON, sha256: sha256, exportCodebook: exportCodebook,
    exportUnitsJSONL: exportUnitsJSONL, codesheet: codesheet, csv: csv, exportCSVs: exportCSVs,
    setStopwords: setStopwords, previewLLMImport: previewLLMImport, applyLLMImport: applyLLMImport,
    updateSource: updateSource, deleteSource: deleteSource, updateUnit: updateUnit, deleteUnit: deleteUnit,
    saveCode: saveCode, deleteCode: deleteCode, mergeCodes: mergeCodes, setCoding: setCoding,
    deleteCoding: deleteCoding, acceptLLMCoding: acceptLLMCoding, saveMemo: saveMemo, deleteMemo: deleteMemo,
    filterUnits: filterUnits, validateProject: validateProject, serializeProject: serializeProject, parseProject: parseProject,
    unitizeParagraphs: unitizeParagraphs, unitizeSpeakers: unitizeSpeakers,
    parseVtt: parseVtt, unitizeVtt: unitizeVtt, wordCount: wordCount, generateId: generateId,
    newProject: newProject, addSource: addSource, appendLog: appendLog,
    frequencies: frequencies, matrix: matrix, cooccurrence: cooccurrence,
    wordFrequency: wordFrequency, kwic: kwic, reliability: reliability,
    disagreements: disagreements, DEFAULT_STOPWORDS: DEFAULT_STOPWORDS.slice() };
}));
