(() => {
  'use strict';
  const $ = (s, root = document) => root.querySelector(s);
  const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const STORAGE_PREFIX = 'controleEstagio300:v1:';
  const state = { students: [], studentData: null, schedule: null, records: new Map(), editing: null, modal: null };

  document.addEventListener('DOMContentLoaded', init);

  async function init() {
    bindEvents();
    state.modal = bootstrap.Modal.getOrCreateInstance($('#advisorShiftModal'));
    try {
      const [studentsResponse, scheduleResponse] = await Promise.all([
        fetch('./data/alunos.json', { cache: 'no-store' }),
        fetch('./data/disponibilidade.json', { cache: 'no-store' })
      ]);
      if (!studentsResponse.ok || !scheduleResponse.ok) throw new Error('Não foi possível carregar os arquivos JSON da pasta data.');
      state.studentData = await studentsResponse.json();
      state.schedule = await scheduleResponse.json();
      state.students = [...(state.studentData.alunos || [])].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
      if (!state.students.length) throw new Error('Nenhum estudante foi encontrado em data/alunos.json.');
      $('#studentCount').textContent = state.students.length;
      refreshRecords();
      renderAll();
    } catch (error) {
      $('#loadError').textContent = `${error.message} Abra a página por um servidor web, como GitHub Pages ou Live Server.`;
      $('#loadError').classList.remove('d-none');
    }
  }

  function bindEvents() {
    $('#studentSearch').addEventListener('input', renderGrid);
    $('#refreshButton').addEventListener('click', () => { refreshRecords(); renderAll(); });
    $('#studentGrid').addEventListener('click', (event) => {
      const button = event.target.closest('[data-student][data-date][data-shift]');
      if (button) openEditor(button.dataset.student, button.dataset.date, button.dataset.shift);
    });
    $('#advisorShiftStatus').addEventListener('change', () => {
      const worked = $('#advisorShiftStatus').value === 'worked';
      if (!worked) { $('#advisorStartTime').value = ''; $('#advisorEndTime').value = ''; }
      $('#advisorTimeFields').classList.toggle('d-none', !worked);
      persistEditor();
    });
    ['advisorStartTime', 'advisorEndTime'].forEach((id) => {
      $(`#${id}`).addEventListener('input', persistEditor);
      $(`#${id}`).addEventListener('change', persistEditor);
    });
    $('#advisorShiftModal').addEventListener('hidden.bs.modal', () => { state.editing = null; });
  }

  function refreshRecords() {
    state.records.clear();
    let found = 0;
    for (const student of state.students) {
      const entries = loadEntries(student.id);
      if (Object.keys(entries).length) found += 1;
      state.records.set(student.id, entries);
    }
    const notice = $('#storageNotice');
    if (found === 0) {
      notice.textContent = 'Nenhum registro de dezembro foi encontrado neste navegador. Verifique se os estudantes preencheram a página individual neste mesmo navegador, perfil e domínio.';
      notice.classList.remove('d-none');
    } else {
      notice.textContent = `${found} de ${state.students.length} estudantes possuem registros salvos neste navegador. Os demais podem ainda não ter preenchido seus calendários.`;
      notice.classList.remove('d-none');
    }
  }

  function loadEntries(studentId) {
    try {
      const raw = localStorage.getItem(STORAGE_PREFIX + studentId);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && parsed.entries && typeof parsed.entries === 'object' ? parsed.entries : {};
    } catch { return {}; }
  }

  function persistEntries(studentId, entries) {
    localStorage.setItem(STORAGE_PREFIX + studentId, JSON.stringify({ version: 1, atualizadoEm: new Date().toISOString(), entries }));
  }

  function renderAll() { renderGrid(); renderFinishTable(); }

  function renderGrid() {
    const query = $('#studentSearch').value.trim().toLocaleLowerCase('pt-BR');
    const grid = $('#studentGrid');
    grid.innerHTML = '';
    const filtered = state.students.filter((student) => student.nome.toLocaleLowerCase('pt-BR').includes(query));
    $('#emptyState').classList.toggle('d-none', filtered.length > 0);
    for (const student of filtered) {
      const entries = state.records.get(student.id) || {};
      const calc = calculate(student, entries);
      const historic = historical(student);
      const actualHours = Object.values(calc.validation.actualByDate).reduce((sum, minutes) => sum + minutes, 0);
      const total = historic.complete ? historic.total + actualHours : null;
      const forecastLabel = calc.finishDate ? formatDate(calc.finishDate) : historic.complete ? (calc.validation.errors.length ? 'Revisar registros' : 'Após dezembro / não previsto') : 'Pendente (novembro)';
      const card = document.createElement('article');
      card.className = 'advisor-student-card';
      card.innerHTML = `
        <div class="advisor-card-head">
          <h3 class="advisor-student-name">${esc(student.nome)}</h3>
          <div class="advisor-card-meta"><span>Acumulado: <strong>${total === null ? '—' : duration(total)}</strong></span><span>Dezembro realizado: <strong>${duration(actualHours)}</strong></span><span>Restante: <strong>${total === null ? '—' : duration(Math.max(0, targetMinutes() - total))}</strong></span></div>
        </div>
        <div class="advisor-card-body">
          ${calendarMarkup(student, entries, calc)}
          <div class="advisor-card-footer"><span>Previsão de término</span><span class="advisor-forecast ${calc.finishDate ? '' : 'is-pending'}">${esc(forecastLabel)}</span></div>
        </div>`;
      grid.appendChild(card);
    }
  }

  function calendarMarkup(student, entries, calc) {
    const start = parseDate(state.schedule.periodo.inicio);
    const end = parseDate(state.schedule.periodo.fim);
    const first = new Date(start.getFullYear(), start.getMonth(), 1);
    const lastDay = new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate();
    const todayKey = dateKey(new Date());
    let html = '<div class="advisor-legend"><span><i style="background:#e7f1ff"></i> Previsto 4h</span><span><i style="background:#fff1d9"></i> Previsto 5h</span><span><i style="background:#dff3e7"></i> Realizado</span><span><i style="background:#f0f0f2"></i> Domingo</span><span><i style="background:#fffaf0"></i> Sábado</span></div><div class="advisor-calendar">';
    html += WEEKDAYS.map((day) => `<div class="advisor-weekday">${day}</div>`).join('');
    for (let i = 0; i < first.getDay(); i++) html += '<div class="advisor-day is-outside" aria-hidden="true"></div>';
    for (let day = 1; day <= lastDay; day++) {
      const date = new Date(first.getFullYear(), first.getMonth(), day);
      const key = dateKey(date);
      const shifts = getAvailableShifts(key);
      const classes = ['advisor-day'];
      if (date.getDay() === 0) classes.push('is-sunday');
      if (date.getDay() === 6) classes.push('is-saturday');
      if (key === todayKey) classes.push('is-today');
      if (key === calc.finishDate) classes.push('is-finish');
      html += `<div class="${classes.join(' ')}"><div class="advisor-day-top"><span class="advisor-day-number">${day}</span><span class="advisor-day-tag">${key === todayKey ? 'HOJE' : key === calc.finishDate ? 'FIM' : date.getDay() === 6 ? 'SÁB' : ''}</span></div>`;
      for (const shiftId of shifts) {
        const shift = state.schedule.turnos[shiftId];
        const entry = entries[key]?.[shiftId] || { status: 'pending' };
        const minutes = durationFor(entry, shiftId);
        const projected = calc.projectedSlots[key]?.[shiftId];
        let cls = Number(shift.horasEstimadas) >= 5 ? 'slot-5h' : 'slot-4h';
        let label = shift.abreviacao || shift.nome[0];
        let amount = '';
        if (entry.status === 'worked') {
          if (minutes !== null) { cls = 'slot-worked'; amount = duration(minutes); }
          else { cls = 'slot-incomplete'; amount = 'horário?'; }
        } else if (entry.status === 'not_worked') { cls = 'slot-missed'; amount = 'não'; }
        else if (projected !== undefined) amount = `${duration(projected)} prev.`;
        else if (isForecastDay(date, shiftId)) amount = `${duration(Number(shift.horasEstimadas || 4) * 60)} prev.`;
        html += `<button type="button" class="advisor-slot ${cls}" data-student="${esc(student.id)}" data-date="${key}" data-shift="${esc(shiftId)}" title="${esc(shift.nome)} · ${esc(amount || 'Clique para editar')}"><span class="advisor-slot-label">${label}</span><span class="advisor-slot-hours">${esc(amount)}</span></button>`;
      }
      const actual = calc.validation.actualByDate[key] || 0;
      if (actual) html += `<div class="advisor-day-total">Total ${duration(actual)}</div>`;
      html += '</div>';
    }
    html += '</div>';
    return html;
  }

  function renderFinishTable() {
    const body = $('#finishTableBody');
    body.innerHTML = '';
    let available = 0;
    for (const student of state.students) {
      const calc = calculate(student, state.records.get(student.id) || {});
      const tr = document.createElement('tr');
      const tdName = document.createElement('td'); tdName.textContent = student.nome;
      const tdDate = document.createElement('td'); tdDate.className = `text-end ${calc.finishDate ? 'date-cell' : 'pending-cell'}`;
      tdDate.textContent = calc.finishDate ? formatDate(calc.finishDate) : historical(student).complete ? (calc.validation.errors.length ? 'Revisar registros' : 'Não previsto no período') : 'Pendente — falta novembro';
      if (calc.finishDate) available++;
      tr.append(tdName, tdDate); body.appendChild(tr);
    }
    $('#forecastCount').textContent = `${available} previsão(ões) calculada(s)`;
  }

  function openEditor(studentId, date, shiftId) {
    const student = state.students.find((item) => item.id === studentId);
    const shift = state.schedule.turnos[shiftId];
    if (!student || !shift) return;
    state.editing = { studentId, date, shiftId };
    const entry = (state.records.get(studentId) || {})[date]?.[shiftId] || {};
    $('#advisorModalStudent').textContent = student.nome;
    $('#advisorModalDate').textContent = formatLong(date);
    $('#advisorShiftModalTitle').textContent = `Turno da ${shift.nome.toLowerCase()}`;
    $('#advisorShiftStatus').value = entry.status || 'pending';
    $('#advisorStartTime').value = entry.start || '';
    $('#advisorEndTime').value = entry.end || '';
    $('#advisorTimeFields').classList.toggle('d-none', entry.status !== 'worked');
    updateDurationPreview();
    state.modal.show();
  }

  function persistEditor() {
    if (!state.editing) return;
    const { studentId, date, shiftId } = state.editing;
    const entries = state.records.get(studentId) || {};
    if (!entries[date]) entries[date] = {};
    const status = $('#advisorShiftStatus').value;
    entries[date][shiftId] = { status, start: status === 'worked' ? $('#advisorStartTime').value : '', end: status === 'worked' ? $('#advisorEndTime').value : '' };
    try {
      persistEntries(studentId, entries);
      state.records.set(studentId, entries);
      updateDurationPreview();
      renderAll();
    } catch {
      $('#advisorDurationPreview').textContent = 'Não foi possível salvar no armazenamento deste navegador.';
      $('#advisorDurationPreview').classList.add('is-invalid');
    }
  }

  function updateDurationPreview() {
    const preview = $('#advisorDurationPreview');
    preview.classList.remove('is-valid', 'is-invalid');
    if ($('#advisorShiftStatus').value !== 'worked') return;
    const start = $('#advisorStartTime').value, end = $('#advisorEndTime').value;
    if (!start || !end) { preview.textContent = 'Informe entrada e saída. O turno só será contabilizado quando estiver completo.'; return; }
    const minutes = durationFromTimes(start, end);
    if (minutes === null) { preview.textContent = 'A saída precisa ser posterior à entrada.'; preview.classList.add('is-invalid'); return; }
    const shift = state.schedule.turnos[state.editing.shiftId];
    const max = Math.min(Number(state.schedule.regras.maxHorasPorTurno || 5), Number(shift.maxHoras || 5)) * 60;
    if (minutes > max) { preview.textContent = `Duração ${duration(minutes)}. Limite: ${duration(max)}.`; preview.classList.add('is-invalid'); }
    else { preview.textContent = `Duração registrada: ${duration(minutes)}.`; preview.classList.add('is-valid'); }
  }

  function calculate(student, entries) {
    const validation = validateEntries(entries);
    const history = historical(student);
    const actualTotal = Object.values(validation.actualByDate).reduce((sum, value) => sum + value, 0);
    const result = { validation, finishDate: null, projectedSlots: {}, actualTotal };
    if (!history.complete || validation.errors.length) return result;
    const target = targetMinutes();
    let accumulated = history.total;
    if (accumulated >= target) return result;
    const start = parseDate(state.schedule.periodo.inicio), end = parseDate(state.schedule.periodo.fim);
    const today = parseDate(dateKey(new Date()));
    const weekdays = state.schedule.diasConsideradosNaPrevisao || [1, 2, 3, 4, 5];
    const dayMax = Number(state.schedule.regras.maxHorasPorDia || 8) * 60;
    const weekMax = Number(state.schedule.regras.maxHorasPorSemana || 40) * 60;
    const projectedDay = {}, projectedWeek = {};
    for (let cursor = start; cursor <= end; cursor = addDays(cursor, 1)) {
      const key = dateKey(cursor);
      for (const shiftId of getAvailableShifts(key)) {
        const entry = entries[key]?.[shiftId] || { status: 'pending' };
        if (entry.status === 'worked') {
          const minutes = durationFor(entry, shiftId);
          if (minutes !== null) accumulated += minutes;
        // Não presumir horas em dias anteriores a hoje; nesses dias só
        // contam registros efetivamente lançados. A projeção começa hoje.
        } else if (entry.status === 'pending' && cursor >= today && weekdays.includes(cursor.getDay())) {
          const expected = Math.round(Number(state.schedule.turnos[shiftId].horasEstimadas || 4) * 60);
          const week = mondayOf(key);
          const usedDay = (validation.actualByDate[key] || 0) + (projectedDay[key] || 0);
          const usedWeek = (validation.actualByWeek[week] || 0) + (projectedWeek[week] || 0);
          if (usedDay + expected <= dayMax && usedWeek + expected <= weekMax) {
            (result.projectedSlots[key] ||= {})[shiftId] = expected;
            projectedDay[key] = (projectedDay[key] || 0) + expected;
            projectedWeek[week] = (projectedWeek[week] || 0) + expected;
            accumulated += expected;
          }
        }
        if (accumulated >= target) { result.finishDate = key; return result; }
      }
    }
    return result;
  }

  function validateEntries(entries) {
    const errors = [], actualByDate = {}, actualByWeek = {};
    const start = state.schedule.periodo.inicio, end = state.schedule.periodo.fim;
    const dayMax = Number(state.schedule.regras.maxHorasPorDia || 8) * 60;
    const weekMax = Number(state.schedule.regras.maxHorasPorSemana || 40) * 60;
    for (const [key, dayEntries] of Object.entries(entries)) {
      if (key < start || key > end) continue;
      let total = 0; const intervals = {};
      for (const shiftId of state.schedule.turnosDisponiveis) {
        const entry = dayEntries?.[shiftId];
        if (!entry || entry.status !== 'worked') continue;
        if (!entry.start || !entry.end) { errors.push(`${key}: horário incompleto`); continue; }
        const minutes = durationFromTimes(entry.start, entry.end);
        if (minutes === null) { errors.push(`${key}: horário inválido`); continue; }
        const shift = state.schedule.turnos[shiftId];
        const max = Math.min(Number(state.schedule.regras.maxHorasPorTurno || 5), Number(shift.maxHoras || 5)) * 60;
        if (minutes > max) { errors.push(`${key}: turno acima de ${duration(max)}`); continue; }
        total += minutes; intervals[shiftId] = { start: toMinutes(entry.start), end: toMinutes(entry.end) };
      }
      // Só validar sobreposição quando manhã e tarde foram marcadas como
      // estagiadas e ambos os horários estão completos e válidos.
      const morningWasWorked = dayEntries?.manha?.status === 'worked';
      const afternoonWasWorked = dayEntries?.tarde?.status === 'worked';
      if (
        morningWasWorked && afternoonWasWorked &&
        intervals.manha !== undefined && intervals.tarde !== undefined &&
        intervals.tarde.start < intervals.manha.end
      ) errors.push(`${key}: horários da manhã e tarde se sobrepõem`);
      if (total > dayMax) errors.push(`${key}: limite diário excedido`);
      actualByDate[key] = total;
      const week = mondayOf(key); actualByWeek[week] = (actualByWeek[week] || 0) + total;
    }
    for (const [week, minutes] of Object.entries(actualByWeek)) if (minutes > weekMax) errors.push(`${week}: limite semanal excedido`);
    return { errors, actualByDate, actualByWeek };
  }

  function historical(student) {
    const months = state.studentData.mesesHistorico || [];
    let total = 0, complete = true;
    for (const month of months) {
      const value = student.horasMeses?.[month.chave];
      if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) || Number(value) < 0) complete = false;
      else total += Math.round(Number(value) * 60);
    }
    return { complete, total };
  }

  function getAvailableShifts(key) {
    const date = parseDate(key), start = parseDate(state.schedule.periodo.inicio), end = parseDate(state.schedule.periodo.fim);
    if (date < start || date > end || state.schedule.datasIndisponiveis?.includes(key)) return [];
    const override = (state.schedule.substituicoesPorData || []).find((item) => item.data === key);
    if (override) return (override.turnos || []).filter((id) => state.schedule.turnosDisponiveis.includes(id));
    return state.schedule.diasDisponiveisSemana.includes(date.getDay()) ? [...state.schedule.turnosDisponiveis] : [];
  }
  function isForecastDay(date, shiftId) { const today = parseDate(dateKey(new Date())); return date >= today && (state.schedule.diasConsideradosNaPrevisao || [1,2,3,4,5]).includes(date.getDay()) && getAvailableShifts(dateKey(date)).includes(shiftId); }
  function durationFor(entry, shiftId) {
    if (entry?.status !== 'worked' || !entry.start || !entry.end) return null;
    const minutes = durationFromTimes(entry.start, entry.end); if (minutes === null) return null;
    const shift = state.schedule.turnos[shiftId];
    const max = Math.min(Number(state.schedule.regras.maxHorasPorTurno || 5), Number(shift.maxHoras || 5)) * 60;
    return minutes <= max ? minutes : null;
  }
  function durationFromTimes(a, b) { const x = toMinutes(a), y = toMinutes(b); return x === null || y === null || y <= x ? null : y - x; }
  function toMinutes(value) { if (typeof value !== 'string' || !/^\d{2}:\d{2}$/.test(value)) return null; const [h,m] = value.split(':').map(Number); return h <= 23 && m <= 59 ? h*60+m : null; }
  function parseDate(key) { const [y,m,d] = key.split('-').map(Number); return new Date(y,m-1,d); }
  function dateKey(date) { return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`; }
  function addDays(date, n) { return new Date(date.getFullYear(),date.getMonth(),date.getDate()+n); }
  function mondayOf(key) { const date = parseDate(key); return dateKey(addDays(date,-((date.getDay()+6)%7))); }
  function duration(minutes) { if (minutes === null || minutes === undefined) return '—'; const h=Math.floor(minutes/60), m=Math.round(minutes%60); return h ? `${h}h${m ? String(m).padStart(2,'0') : ''}` : `${m}min`; }
  function formatDate(key) { return parseDate(key).toLocaleDateString('pt-BR'); }
  function formatLong(key) { return parseDate(key).toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long',year:'numeric'}); }
  function targetMinutes() { return Number(state.schedule.regras.metaHoras || state.studentData.metaHoras || 300) * 60; }
  function esc(value) { return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
})();
