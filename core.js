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
  return { unitizeParagraphs: unitizeParagraphs, unitizeSpeakers: unitizeSpeakers,
    parseVtt: parseVtt, unitizeVtt: unitizeVtt, wordCount: wordCount, generateId: generateId,
    newProject: newProject, addSource: addSource, appendLog: appendLog,
    frequencies: frequencies, matrix: matrix, cooccurrence: cooccurrence,
    wordFrequency: wordFrequency, kwic: kwic, reliability: reliability,
    disagreements: disagreements, DEFAULT_STOPWORDS: DEFAULT_STOPWORDS.slice() };
}));
