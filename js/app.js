(() => {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const MONTHS_FALLBACK = [
    { chave: '2026-08', rotulo: 'Agosto' },
    { chave: '2026-09', rotulo: 'Setembro' },
    { chave: '2026-10', rotulo: 'Outubro' },
    { chave: '2026-11', rotulo: 'Novembro' }
  ];
  const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const STORAGE_PREFIX = 'controleEstagio300:v1:';

  const state = {
    students: [],
    studentData: null,
    schedule: null,
    activeStudent: null,
    entries: {},
    editing: null,
    modal: null,
    historyMonths: MONTHS_FALLBACK
  };

  document.addEventListener('DOMContentLoaded', init);

  async function init() {
    bindEvents();
    try {
      const [studentsResponse, scheduleResponse] = await Promise.all([
        fetch('./data/alunos.json', { cache: 'no-store' }),
        fetch('./data/disponibilidade.json', { cache: 'no-store' })
      ]);
      if (!studentsResponse.ok || !scheduleResponse.ok) {
        throw new Error('Não foi possível carregar os arquivos JSON da pasta data.');
      }

      const studentsData = await studentsResponse.json();
      state.schedule = await scheduleResponse.json();
      state.students = Array.isArray(studentsData.alunos) ? studentsData.alunos : [];
      state.studentData = studentsData;
      state.historyMonths = Array.isArray(studentsData.mesesHistorico) && studentsData.mesesHistorico.length
        ? studentsData.mesesHistorico
        : MONTHS_FALLBACK;

      validateConfiguration();
      populateStudents();
      $('#studentSelect').disabled = false;
      $('#loadError').classList.add('d-none');
      $('#calendarRange').textContent = `${formatDate(state.schedule.periodo.inicio)} a ${formatDate(state.schedule.periodo.fim)}`;
      $('#dataRangeNote').textContent = `Período do calendário: ${formatDate(state.schedule.periodo.inicio)} até ${formatDate(state.schedule.periodo.fim)}.`;
    } catch (error) {
      showLoadError(error.message || 'Erro ao carregar os dados.');
    }
  }

  function bindEvents() {
    $('#studentSelect').addEventListener('change', (event) => selectStudent(event.target.value));
    $('#calendarMonths').addEventListener('click', (event) => {
      const button = event.target.closest('[data-date][data-shift]');
      if (!button) return;
      openShiftEditor(button.dataset.date, button.dataset.shift);
    });

    $('#shiftStatus').addEventListener('change', () => {
      if ($('#shiftStatus').value !== 'worked') {
        $('#startTime').value = '';
        $('#endTime').value = '';
      }
      updateModalVisibility();
      persistModalEntry();
    });
    $('#startTime').addEventListener('input', persistModalEntry);
    $('#endTime').addEventListener('input', persistModalEntry);
    $('#startTime').addEventListener('change', persistModalEntry);
    $('#endTime').addEventListener('change', persistModalEntry);

    const modalElement = $('#shiftModal');
    state.modal = bootstrap.Modal.getOrCreateInstance(modalElement);
    modalElement.addEventListener('hidden.bs.modal', () => {
      state.editing = null;
    });
  }

  function validateConfiguration() {
    const schedule = state.schedule;
    if (!schedule?.periodo?.inicio || !schedule?.periodo?.fim || !schedule.turnos) {
      throw new Error('O arquivo data/disponibilidade.json está incompleto. Confira período e turnos.');
    }
    if (!Array.isArray(schedule.diasDisponiveisSemana) || !Array.isArray(schedule.turnosDisponiveis)) {
      throw new Error('Configure diasDisponiveisSemana e turnosDisponiveis em data/disponibilidade.json.');
    }
    if (!schedule.regras) throw new Error('A seção regras está ausente em disponibilidade.json.');
    for (const shiftId of schedule.turnosDisponiveis) {
      if (!schedule.turnos[shiftId]) throw new Error(`O turno "${shiftId}" não está definido em disponibilidade.json.`);
    }
  }

  function populateStudents() {
    const select = $('#studentSelect');
    select.innerHTML = '<option value="">Escolha seu nome...</option>';
    const sorted = [...state.students].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    for (const student of sorted) {
      const option = document.createElement('option');
      option.value = student.id;
      option.textContent = student.nome;
      select.appendChild(option);
    }
  }

  function selectStudent(studentId) {
    const student = state.students.find((item) => item.id === studentId);
    if (!student) {
      state.activeStudent = null;
      state.entries = {};
      $('#studentWorkspace').classList.add('d-none');
      return;
    }

    state.activeStudent = student;
    state.entries = loadStudentEntries(student.id);
    $('#selectedStudentName').textContent = student.nome;
    $('#studentWorkspace').classList.remove('d-none');
    renderDashboard();
    renderCalendar();
  }

  function loadStudentEntries(studentId) {
    try {
      const raw = localStorage.getItem(STORAGE_PREFIX + studentId);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed.entries === 'object' && parsed.entries ? parsed.entries : {};
    } catch (error) {
      setSaveIndicator('Não foi possível ler os registros salvos neste navegador.', 'error');
      return {};
    }
  }

  function persistEntries() {
    if (!state.activeStudent) return;
    try {
      localStorage.setItem(STORAGE_PREFIX + state.activeStudent.id, JSON.stringify({
        version: 1,
        atualizadoEm: new Date().toISOString(),
        entries: state.entries
      }));
      setSaveIndicator('Salvo automaticamente neste navegador.', 'saved');
    } catch (error) {
      setSaveIndicator('Falha ao salvar. Verifique o armazenamento do navegador.', 'error');
    }
  }

  function setSaveIndicator(message, status = '') {
    const box = $('#saveIndicator');
    box.classList.toggle('is-saved', status === 'saved');
    box.classList.toggle('is-error', status === 'error');
    $('#saveText').textContent = message;
  }

  function showLoadError(message) {
    const error = $('#loadError');
    error.textContent = `${message} Abra a página por um servidor web (por exemplo, GitHub Pages, Live Server ou python -m http.server); não use o endereço file://.`;
    error.classList.remove('d-none');
    $('#studentSelect').innerHTML = '<option value="">Não foi possível carregar a lista</option>';
  }

  function openShiftEditor(dateKey, shiftId) {
    if (!state.activeStudent) return;
    const shift = state.schedule.turnos[shiftId];
    if (!shift) return;
    state.editing = { date: dateKey, shift: shiftId };

    $('#shiftModalDate').textContent = formatDateLong(dateKey);
    $('#shiftModalTitle').textContent = `Turno da ${shift.nome.toLowerCase()}`;
    const entry = getEntry(dateKey, shiftId);
    $('#shiftStatus').value = entry.status || 'pending';
    $('#startTime').value = entry.start || '';
    $('#endTime').value = entry.end || '';
    updateModalVisibility();
    updateDurationPreview();
    state.modal.show();
  }

  function updateModalVisibility() {
    const isWorked = $('#shiftStatus').value === 'worked';
    $('#timeFields').classList.toggle('d-none', !isWorked);
  }

  function persistModalEntry() {
    if (!state.editing || !state.activeStudent) return;
    const status = $('#shiftStatus').value;
    const entry = {
      status,
      start: status === 'worked' ? $('#startTime').value : '',
      end: status === 'worked' ? $('#endTime').value : ''
    };
    const { date, shift } = state.editing;
    if (!state.entries[date]) state.entries[date] = {};
    state.entries[date][shift] = entry;
    persistEntries();
    updateDurationPreview();
    renderDashboard();
    renderCalendar();
  }

  function updateDurationPreview() {
    const preview = $('#durationPreview');
    preview.classList.remove('is-valid', 'is-invalid');
    if ($('#shiftStatus').value !== 'worked') return;
    const start = $('#startTime').value;
    const end = $('#endTime').value;
    if (!start || !end) {
      preview.textContent = 'Informe os dois horários. O turno só será contabilizado quando estiver completo.';
      return;
    }
    const minutes = durationFromTimes(start, end);
    if (minutes === null) {
      preview.textContent = 'O horário de saída precisa ser posterior ao horário de entrada.';
      preview.classList.add('is-invalid');
      return;
    }
    const shiftId = state.editing?.shift;
    const shift = shiftId ? state.schedule.turnos[shiftId] : null;
    const maxShift = Math.min(
      Number(state.schedule.regras.maxHorasPorTurno || 5),
      Number(shift?.maxHoras || state.schedule.regras.maxHorasPorTurno || 5)
    ) * 60;
    if (minutes > maxShift) {
      preview.textContent = `Duração: ${formatDuration(minutes)}. O limite deste turno é ${formatDuration(maxShift)}.`;
      preview.classList.add('is-invalid');
      return;
    }
    preview.textContent = `Duração registrada: ${formatDuration(minutes)}.`;
    preview.classList.add('is-valid');
  }

  function getEntry(dateKey, shiftId) {
    return state.entries?.[dateKey]?.[shiftId] || { status: 'pending', start: '', end: '' };
  }

  function getDurationForEntry(entry, shiftId) {
    if (!entry || entry.status !== 'worked') return null;
    if (!entry.start || !entry.end) return null;
    const duration = durationFromTimes(entry.start, entry.end);
    if (duration === null) return null;
    const shift = state.schedule.turnos[shiftId];
    const max = Math.min(
      Number(state.schedule.regras.maxHorasPorTurno || 5),
      Number(shift?.maxHoras || state.schedule.regras.maxHorasPorTurno || 5)
    ) * 60;
    return duration <= max ? duration : null;
  }

  function validateEntries() {
    const errors = [];
    const errorsByDate = {};
    const actualByDate = {};
    const actualByWeek = {};
    const dayMaximum = Number(state.schedule.regras.maxHorasPorDia || 8) * 60;
    const weekMaximum = Number(state.schedule.regras.maxHorasPorSemana || 40) * 60;

    const addError = (date, message) => {
      const full = `${formatDate(date)}: ${message}`;
      if (!errors.includes(full)) errors.push(full);
      if (!errorsByDate[date]) errorsByDate[date] = [];
      errorsByDate[date].push(message);
    };

    const rangeStart = state.schedule.periodo.inicio;
    const rangeEnd = state.schedule.periodo.fim;
    for (const [date, dayEntries] of Object.entries(state.entries || {})) {
      // Registros de períodos que não aparecem mais no calendário são ignorados.
      if (date < rangeStart || date > rangeEnd) continue;
      let dayActual = 0;
      const intervals = {};
      for (const shiftId of state.schedule.turnosDisponiveis) {
        const entry = dayEntries?.[shiftId];
        if (!entry || entry.status !== 'worked') continue;
        if (!entry.start || !entry.end) {
          addError(date, `preencha entrada e saída do turno ${state.schedule.turnos[shiftId].nome.toLowerCase()}.`);
          continue;
        }
        const rawDuration = durationFromTimes(entry.start, entry.end);
        if (rawDuration === null) {
          addError(date, `o horário do turno ${state.schedule.turnos[shiftId].nome.toLowerCase()} está inválido.`);
          continue;
        }
        const shiftMax = Math.min(
          Number(state.schedule.regras.maxHorasPorTurno || 5),
          Number(state.schedule.turnos[shiftId].maxHoras || state.schedule.regras.maxHorasPorTurno || 5)
        ) * 60;
        if (rawDuration > shiftMax) {
          addError(date, `o turno ${state.schedule.turnos[shiftId].nome.toLowerCase()} ultrapassa o limite de ${formatDuration(shiftMax)}.`);
          continue;
        }
        dayActual += rawDuration;
        intervals[shiftId] = { start: timeToMinutes(entry.start), end: timeToMinutes(entry.end), duration: rawDuration };
      }

      // Só existe conflito entre turnos quando os DOIS foram efetivamente
      // registrados como estagiados e possuem horários válidos. Um turno
      // isolado (inclusive manhã de sábado) nunca deve exigir o outro.
      const morningWasWorked = dayEntries?.manha?.status === 'worked';
      const afternoonWasWorked = dayEntries?.tarde?.status === 'worked';
      if (
        morningWasWorked && afternoonWasWorked &&
        intervals.manha !== undefined && intervals.tarde !== undefined &&
        intervals.tarde.start < intervals.manha.end
      ) {
        addError(date, 'a saída da manhã precisa ser anterior ou igual à entrada da tarde.');
      }
      if (dayActual > dayMaximum) {
        addError(date, `a soma dos turnos ultrapassa o limite diário de ${formatDuration(dayMaximum)}.`);
      }
      actualByDate[date] = dayActual;
      const weekKey = mondayOf(date);
      actualByWeek[weekKey] = (actualByWeek[weekKey] || 0) + dayActual;
    }

    for (const [weekKey, minutes] of Object.entries(actualByWeek)) {
      if (minutes > weekMaximum) {
        addError(weekKey, `a semana iniciada em ${formatDate(weekKey)} soma ${formatDuration(minutes)}, acima do limite de ${formatDuration(weekMaximum)}.`);
      }
    }

    return { errors, errorsByDate, actualByDate, actualByWeek };
  }

  function getHistoricalMinutes() {
    if (!state.activeStudent) return { complete: false, total: 0, months: {} };
    const months = {};
    let total = 0;
    let complete = true;
    for (const month of state.historyMonths) {
      const value = state.activeStudent.horasMeses?.[month.chave];
      if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) || Number(value) < 0) {
        complete = false;
        months[month.chave] = null;
      } else {
        const minutes = Math.round(Number(value) * 60);
        months[month.chave] = minutes;
        total += minutes;
      }
    }
    return { complete, total, months };
  }

  function computeForecast(validation = validateEntries()) {
    const history = getHistoricalMinutes();
    const actualTotal = Object.values(validation.actualByDate).reduce((sum, value) => sum + value, 0);
    const result = {
      history,
      validation,
      actualTotal,
      finishDate: null,
      alreadyCompleted: false,
      projectedSlots: {},
      projectedTotal: history.total + actualTotal,
      canPredict: history.complete && validation.errors.length === 0
    };

    if (!history.complete || validation.errors.length) return result;

    const target = Number(state.schedule.regras.metaHoras || state.studentData.metaHoras || 300) * 60;
    let accumulated = history.total;
    if (accumulated >= target) {
      result.alreadyCompleted = true;
      result.projectedTotal = accumulated + actualTotal;
      return result;
    }

    const start = parseDate(state.schedule.periodo.inicio);
    const end = parseDate(state.schedule.periodo.fim);
    const today = parseDate(toDateKey(new Date()));
    const forecastWeekdays = state.schedule.diasConsideradosNaPrevisao || [1, 2, 3, 4, 5];
    const dayMax = Number(state.schedule.regras.maxHorasPorDia || 8) * 60;
    const weekMax = Number(state.schedule.regras.maxHorasPorSemana || 40) * 60;
    const actualDayTotals = validation.actualByDate;
    const actualWeekTotals = validation.actualByWeek;
    const projectedDayTotals = {};
    const projectedWeekTotals = {};

    for (let cursor = start; cursor <= end; cursor = addDays(cursor, 1)) {
      const dateKey = toDateKey(cursor);
      const weekday = cursor.getDay();
      const shifts = getAvailableShifts(dateKey);
      for (const shiftId of shifts) {
        const entry = getEntry(dateKey, shiftId);
        if (entry.status === 'worked') {
          const minutes = getDurationForEntry(entry, shiftId);
          if (minutes !== null) accumulated += minutes;
        // Dias anteriores a hoje não recebem horas presumidas: somente
        // turnos efetivamente registrados nesses dias entram no cálculo.
        // Hoje e os dias seguintes podem receber a estimativa configurada.
        } else if (entry.status === 'pending' && cursor >= today && forecastWeekdays.includes(weekday)) {
          const expected = Math.round(Number(state.schedule.turnos[shiftId].horasEstimadas || 4) * 60);
          const weekKey = mondayOf(dateKey);
          const dayUsed = (actualDayTotals[dateKey] || 0) + (projectedDayTotals[dateKey] || 0);
          const weekUsed = (actualWeekTotals[weekKey] || 0) + (projectedWeekTotals[weekKey] || 0);
          if (dayUsed + expected <= dayMax && weekUsed + expected <= weekMax) {
            if (!result.projectedSlots[dateKey]) result.projectedSlots[dateKey] = {};
            result.projectedSlots[dateKey][shiftId] = expected;
            projectedDayTotals[dateKey] = (projectedDayTotals[dateKey] || 0) + expected;
            projectedWeekTotals[weekKey] = (projectedWeekTotals[weekKey] || 0) + expected;
            accumulated += expected;
          }
        }
        if (accumulated >= target) {
          result.finishDate = dateKey;
          result.projectedTotal = accumulated;
          return result;
        }
      }
    }
    result.projectedTotal = accumulated;
    return result;
  }

  function renderDashboard() {
    const history = getHistoricalMinutes();
    const validation = validateEntries();
    const calculation = computeForecast(validation);
    const actualTotal = calculation.actualTotal;
    const historicTotal = history.complete ? history.total : null;
    const combinedTotal = history.complete ? history.total + actualTotal : null;
    const target = Number(state.schedule.regras.metaHoras || state.studentData.metaHoras || 300) * 60;

    $('#historicWarning').classList.toggle('d-none', history.complete);
    $('#validationWarning').classList.toggle('d-none', validation.errors.length === 0);
    if (validation.errors.length) {
      const visible = validation.errors.slice(0, 4);
      const more = validation.errors.length > visible.length ? `<div class="small mt-1">E mais ${validation.errors.length - visible.length} ocorrência(s).</div>` : '';
      $('#validationWarning').innerHTML = `<strong>Revise os registros do calendário:</strong><ul class="mb-0 mt-1 small">${visible.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>${more}`;
    }

    $('#completedHours').textContent = combinedTotal === null ? '—' : formatDuration(combinedTotal);
    $('#remainingHours').textContent = combinedTotal === null ? '—' : formatDuration(Math.max(0, target - combinedTotal));
    $('#calendarHours').textContent = formatDuration(actualTotal);
    $('#monthlyTotal').textContent = historicTotal === null ? 'Pendente' : formatDuration(historicTotal);

    if (!history.complete) {
      $('#finishDate').textContent = 'Dados pendentes';
      $('#finishFoot').textContent = 'Informe novembro em data/alunos.json';
    } else if (validation.errors.length) {
      $('#finishDate').textContent = 'Corrigir registros';
      $('#finishFoot').textContent = 'A previsão depende de horários válidos';
    } else if (calculation.alreadyCompleted) {
      $('#finishDate').textContent = 'Meta alcançada';
      $('#finishFoot').textContent = 'As horas até novembro já somam 300h ou mais';
    } else if (calculation.finishDate) {
      $('#finishDate').textContent = formatDateShort(calculation.finishDate);
      $('#finishFoot').textContent = 'Previsão considerando os turnos futuros';
    } else {
      $('#finishDate').textContent = 'Não prevista';
      $('#finishFoot').textContent = `A carga não é alcançada até ${formatDateShort(state.schedule.periodo.fim)}`;
    }

    const percent = combinedTotal === null ? null : Math.min(100, (combinedTotal / target) * 100);
    $('#progressPercent').textContent = percent === null ? '—' : `${Math.round(percent)}%`;
    $('#progressBar').style.width = percent === null ? '0%' : `${percent}%`;
    $('#progressBarOuter').setAttribute('aria-valuenow', combinedTotal === null ? '0' : String(Math.min(target, combinedTotal) / 60));
    $('#progressCurrent').textContent = combinedTotal === null ? 'Horas anteriores não cadastradas' : `${formatDuration(combinedTotal)} cumpridas`;

    const monthlyCards = $('#monthlyCards');
    monthlyCards.innerHTML = '';
    for (const month of state.historyMonths) {
      const minutes = history.months[month.chave];
      const col = document.createElement('div');
      col.className = 'col-6 col-lg-3';
      const card = document.createElement('div');
      card.className = `month-card h-100${minutes === null ? ' pending' : ''}`;
      card.innerHTML = `<div class="month-name">${escapeHtml(month.rotulo)}</div><div class="month-hours">${minutes === null ? 'Não cadastrado' : formatDuration(minutes)}</div>`;
      col.appendChild(card);
      monthlyCards.appendChild(col);
    }
  }

  function renderCalendar() {
    const container = $('#calendarMonths');
    container.innerHTML = '';
    const start = parseDate(state.schedule.periodo.inicio);
    const end = parseDate(state.schedule.periodo.fim);
    const firstMonth = new Date(start.getFullYear(), start.getMonth(), 1);
    const lastMonth = new Date(end.getFullYear(), end.getMonth(), 1);
    const calculation = computeForecast();
    const todayKey = toDateKey(new Date());

    for (let monthCursor = firstMonth; monthCursor <= lastMonth; monthCursor = new Date(monthCursor.getFullYear(), monthCursor.getMonth() + 1, 1)) {
      const year = monthCursor.getFullYear();
      const month = monthCursor.getMonth();
      const section = document.createElement('section');
      section.className = 'month-block';
      const monthLabel = monthCursor.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
      section.innerHTML = `
        <div class="month-block-title"><h4>${escapeHtml(monthLabel)}</h4><span>Selecione M ou T</span></div>
        <div class="calendar-grid" aria-label="${escapeHtml(monthLabel)}">
          ${WEEKDAYS.map((day) => `<div class="weekday-heading">${day}</div>`).join('')}
        </div>`;
      const grid = section.querySelector('.calendar-grid');
      const firstWeekday = new Date(year, month, 1).getDay();
      for (let i = 0; i < firstWeekday; i += 1) {
        const blank = document.createElement('div');
        blank.className = 'day-cell is-outside';
        blank.setAttribute('aria-hidden', 'true');
        grid.appendChild(blank);
      }

      const daysInMonth = new Date(year, month + 1, 0).getDate();
      for (let day = 1; day <= daysInMonth; day += 1) {
        const date = new Date(year, month, day);
        const dateKey = toDateKey(date);
        const isWithin = date >= start && date <= end;
        const shifts = isWithin ? getAvailableShifts(dateKey) : [];
        const classes = ['day-cell'];
        if (date.getDay() === 0) classes.push('is-sunday');
        if (date.getDay() === 6) classes.push('is-saturday');
        if (!isWithin) classes.push('is-outside');
        if (dateKey === todayKey) classes.push('is-today');
        if (calculation.finishDate === dateKey) classes.push('is-finish');

        const cell = document.createElement('div');
        cell.className = classes.join(' ');
        const tag = dateKey === todayKey ? 'HOJE' : calculation.finishDate === dateKey ? 'TÉRMINO' : date.getDay() === 6 ? 'SÁB' : '';
        cell.innerHTML = `<div class="day-top"><span class="day-number">${day}</span><span class="day-tag">${tag}</span></div>`;

        if (shifts.length) {
          const slots = document.createElement('div');
          slots.className = 'day-slots';
          for (const shiftId of shifts) {
            const shift = state.schedule.turnos[shiftId];
            const entry = getEntry(dateKey, shiftId);
            const actualMinutes = getDurationForEntry(entry, shiftId);
            const projectedMinutes = calculation.projectedSlots?.[dateKey]?.[shiftId];
            let className = Number(shift.horasEstimadas) >= 5 ? 'slot-5h' : 'slot-4h';
            let amount = '';
            let statusText = shift.nome;
            if (entry.status === 'worked') {
              if (actualMinutes !== null) {
                className = 'slot-worked';
                amount = formatDuration(actualMinutes);
                statusText = 'Estagiado';
              } else {
                className = 'slot-incomplete';
                amount = 'horário?';
                statusText = 'Completar';
              }
            } else if (entry.status === 'not_worked') {
              className = 'slot-missed';
              statusText = 'Não estagiou';
              amount = 'não fez';
            } else if (projectedMinutes !== undefined) {
              amount = `${formatDuration(projectedMinutes)} prev.`;
            } else if (isForecastCandidate(date, shiftId)) {
              amount = `${formatDuration(Math.round(Number(shift.horasEstimadas || 4) * 60))} prev.`;
            }

            const button = document.createElement('button');
            button.type = 'button';
            button.className = `slot-trigger ${className}`;
            button.dataset.date = dateKey;
            button.dataset.shift = shiftId;
            button.title = `${shift.nome}: ${statusText}${amount ? ` · ${amount}` : ''}. Clique para editar.`;
            button.setAttribute('aria-label', `${dateKey}, turno ${shift.nome}. ${statusText}. Clique para registrar.`);
            button.innerHTML = `<span class="slot-long">${escapeHtml(shift.nome)}</span><span class="slot-short">${escapeHtml(shift.abreviacao || shift.nome[0])}</span><span class="slot-hours">${escapeHtml(amount)}</span>`;
            slots.appendChild(button);
          }
          cell.appendChild(slots);
          const actualDay = calculation.validation.actualByDate[dateKey] || 0;
          if (actualDay > 0) {
            const total = document.createElement('div');
            total.className = 'day-total';
            total.textContent = `Realizado: ${formatDuration(actualDay)}`;
            cell.appendChild(total);
          }
        } else if (isWithin && date.getDay() === 0) {
          const note = document.createElement('div');
          note.className = 'day-total';
          note.textContent = 'Sem estágio';
          cell.appendChild(note);
        } else if (isWithin && date.getDay() !== 0) {
          const note = document.createElement('div');
          note.className = 'day-total';
          note.textContent = 'Indisponível';
          cell.appendChild(note);
        }
        grid.appendChild(cell);
      }

      const totalCells = firstWeekday + daysInMonth;
      const remainder = totalCells % 7;
      if (remainder) {
        for (let i = 0; i < 7 - remainder; i += 1) {
          const blank = document.createElement('div');
          blank.className = 'day-cell is-outside';
          blank.setAttribute('aria-hidden', 'true');
          grid.appendChild(blank);
        }
      }
      container.appendChild(section);
    }
  }

  function isForecastCandidate(date, shiftId) {
    const today = parseDate(toDateKey(new Date()));
    const dateOnly = parseDate(toDateKey(date));
    const weekdays = state.schedule.diasConsideradosNaPrevisao || [1, 2, 3, 4, 5];
    return dateOnly >= today && weekdays.includes(date.getDay()) && getAvailableShifts(toDateKey(date)).includes(shiftId);
  }

  function getAvailableShifts(dateKey) {
    const date = parseDate(dateKey);
    const start = parseDate(state.schedule.periodo.inicio);
    const end = parseDate(state.schedule.periodo.fim);
    if (date < start || date > end || state.schedule.datasIndisponiveis?.includes(dateKey)) return [];
    const override = (state.schedule.substituicoesPorData || []).find((item) => item.data === dateKey);
    if (override) return (override.turnos || []).filter((id) => state.schedule.turnosDisponiveis.includes(id));
    if (!state.schedule.diasDisponiveisSemana.includes(date.getDay())) return [];
    return [...state.schedule.turnosDisponiveis];
  }

  function durationFromTimes(start, end) {
    const startMinutes = timeToMinutes(start);
    const endMinutes = timeToMinutes(end);
    if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) return null;
    return endMinutes - startMinutes;
  }

  function timeToMinutes(time) {
    if (typeof time !== 'string' || !/^\d{2}:\d{2}$/.test(time)) return null;
    const [hours, minutes] = time.split(':').map(Number);
    if (hours > 23 || minutes > 59) return null;
    return hours * 60 + minutes;
  }

  function parseDate(dateKey) {
    const [year, month, day] = dateKey.split('-').map(Number);
    return new Date(year, month - 1, day);
  }

  function toDateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function addDays(date, amount) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);
  }

  function mondayOf(dateKey) {
    const date = parseDate(dateKey);
    const offset = (date.getDay() + 6) % 7;
    return toDateKey(addDays(date, -offset));
  }

  function formatDate(dateKey) {
    return parseDate(dateKey).toLocaleDateString('pt-BR');
  }

  function formatDateShort(dateKey) {
    return parseDate(dateKey).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '');
  }

  function formatDateLong(dateKey) {
    return parseDate(dateKey).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }

  function formatDuration(minutes) {
    if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '—';
    const safeMinutes = Math.max(0, Math.round(minutes));
    const hours = Math.floor(safeMinutes / 60);
    const rest = safeMinutes % 60;
    if (safeMinutes === 0) return '0h';
    if (!hours) return `${rest}min`;
    if (!rest) return `${hours}h`;
    return `${hours}h${String(rest).padStart(2, '0')}`;
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
  }
})();
