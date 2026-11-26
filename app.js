(function () {
  'use strict';
  var byId = function (id) { return document.getElementById(id); };
  var project = QCA.newProject();
  var fileRead = 0;
  byId('theme').addEventListener('change', function () {
    document.documentElement.dataset.theme = this.value;
  });
  byId('file').addEventListener('change', function () {
    var file = this.files[0];
    if (!file) return;
    var currentRead = ++fileRead;
    var reader = new FileReader();
    reader.onload = function () {
      if (currentRead !== fileRead) return;
      byId('source-text').value = reader.result;
      byId('source-name').value = file.name;
      if (/\.vtt$/i.test(file.name)) {
        byId('mode').value = 'vtt';
        byId('source-type').value = 'focus_group';
      } else {
        byId('mode').value = 'paragraphs';
        byId('source-type').value = /\.md$/i.test(file.name) ? 'writeup' : 'fieldnote';
      }
      byId('status').textContent = 'File loaded. Choose a mode and preview units.';
    };
    reader.onerror = function () {
      if (currentRead === fileRead) byId('status').textContent = 'Could not read this file. Try choosing it again.';
    };
    reader.readAsText(file);
  });
  byId('import-form').addEventListener('submit', function (event) {
    event.preventDefault();
    try {
      project = QCA.newProject();
      QCA.addSource(project, { name: byId('source-name').value, type: byId('source-type').value,
        mode: byId('mode').value, text: byId('source-text').value });
      var list = byId('units');
      list.textContent = '';
      project.units.forEach(function (unit) {
        var item = document.createElement('li');
        var meta = document.createElement('p');
        meta.className = 'unit-meta';
        meta.textContent = unit.id + ' · ' + (unit.speaker || 'No speaker') + ' · ' + unit.word_count + ' words';
        var body = document.createElement('p');
        body.className = 'unit-text';
        body.textContent = unit.text;
        item.appendChild(meta);
        item.appendChild(body);
        list.appendChild(item);
      });
      var words = project.units.reduce(function (sum, unit) { return sum + unit.word_count; }, 0);
      byId('status').textContent = project.units.length ? project.units.length + ' units · ' + words + ' words' :
        'No units found. Check the text and unitizing mode.';
    } catch (error) {
      byId('status').textContent = 'Import failed: ' + error.message;
    }
  });
}());
