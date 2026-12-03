
(() => {
  'use strict';

  const STORAGE_PREFIX = 'controleEstagio300:v1:';

  const SEED_KEY =
    'controleEstagio300:seed:dezembro2026:v1';

  const TARGET_HOURS = 300;

  const $ = (selector) =>
    document.querySelector(selector);

  let students = [];
  let plans = [];

  document.addEventListener('DOMContentLoaded', init);

  $('#executeButton').addEventListener('click', executeSeed);
  $('#reloadButton').addEventListener('click', init);

  // =====================================================
  // INICIALIZAÇÃO
  // =====================================================

  async function init() {
    const button = $('#executeButton');

    button.disabled = true;

    showStatus('Carregando alunos e calculando registros...');

    try {
      const response = await fetch('./data/alunos.json', {
        cache: 'no-store'
      });

      if (!response.ok) {
        throw new Error(
          'Não foi possível carregar data/alunos.json.'
        );
      }

      const data = await response.json();

      students = Array.isArray(data.alunos)
        ? data.alunos
        : [];

      if (!students.length) {
        throw new Error('Nenhum estudante encontrado.');
      }

      plans = students.map(createStudentPlan);

      renderPreview();

      const alreadyExecuted = localStorage.getItem(SEED_KEY);

      if (alreadyExecuted) {
        showStatus(
          `Este seed já foi executado neste navegador em ${alreadyExecuted}.`,
          'error'
        );

        return;
      }

      const existingRecords = findExistingDecemberRecords();

      if (existingRecords.length > 0) {
        showStatus(
          `Execução bloqueada: já existem registros de dezembro para ${existingRecords.length} estudante(s).`,
          'error'
        );

        return;
      }

      button.disabled = false;

      showStatus(
        `Prévia pronta: ${students.length} estudantes. ` +
        'Primeira semana: 36h. Demais semanas: até 40h.',
        'success'
      );

    } catch (error) {
      showStatus(error.message, 'error');
    }
  }

  // =====================================================
  // CRIAÇÃO DOS TURNOS DISPONÍVEIS
  // =====================================================

  function buildAvailableSlots() {
    const slots = [];

    const start = new Date(2026, 11, 1);
    const end = new Date(2026, 11, 31);

    for (
      let date = new Date(start);
      date <= end;
      date.setDate(date.getDate() + 1)
    ) {
      const weekday = date.getDay();

      const key = dateKey(date);

      // Segunda a sexta: manhã e tarde.
      if (weekday >= 1 && weekday <= 5) {

        slots.push({
          date: key,
          shift: 'manha',
          start: '07:00',
          end: '11:00',
          hours: 4
        });

        slots.push({
          date: key,
          shift: 'tarde',
          start: '13:00',
          end: '17:00',
          hours: 4
        });

      }

      // Exceção: sábado, dia 05/12, somente manhã.
      else if (key === '2026-12-05') {

        slots.push({
          date: key,
          shift: 'manha',
          start: '07:00',
          end: '11:00',
          hours: 4
        });

      }
    }

    return slots;
  }

  // =====================================================
  // HISTÓRICO DO ESTUDANTE
  // =====================================================

  function getHistoricalHours(student) {
    const months = [
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11'
    ];

    let total = 0;

    for (const month of months) {
      const value = student.horasMeses?.[month];

      if (
        value === null ||
        value === undefined ||
        value === '' ||
        !Number.isFinite(Number(value)) ||
        Number(value) < 0
      ) {
        throw new Error(
          `Histórico incompleto para ${student.nome}: ${month}.`
        );
      }

      total += Number(value);
    }

    return total;
  }

  // =====================================================
  // PLANEJAMENTO INDIVIDUAL
  // =====================================================

  function createStudentPlan(student) {
    const historicalHours = getHistoricalHours(student);

    const slots = buildAvailableSlots();

    const entries = {};

    let accumulated = historicalHours;
    let shiftsUsed = 0;

    for (const slot of slots) {

      // Para assim que alcançar ou ultrapassar 300h.
      if (accumulated >= TARGET_HOURS) {
        break;
      }

      if (!entries[slot.date]) {
        entries[slot.date] = {};
      }

      entries[slot.date][slot.shift] = {
        status: 'worked',
        start: slot.start,
        end: slot.end
      };

      accumulated += slot.hours;
      shiftsUsed++;
    }

    const decemberHours = shiftsUsed * 4;

    const dates = Object.keys(entries);

    const lastDate = dates.length
      ? dates[dates.length - 1]
      : '—';

    return {
      student,
      historicalHours,
      shiftsUsed,
      decemberHours,
      finalHours: historicalHours + decemberHours,
      lastDate,
      entries
    };
  }

  // =====================================================
  // VERIFICAÇÃO DE REGISTROS EXISTENTES
  // =====================================================

  function findExistingDecemberRecords() {
    const found = [];

    for (const student of students) {
      const raw = localStorage.getItem(
        STORAGE_PREFIX + student.id
      );

      if (!raw) continue;

      try {
        const parsed = JSON.parse(raw);

        const entries = parsed?.entries || {};

        const hasDecember = Object.keys(entries).some(
          date => date.startsWith('2026-12-')
        );

        if (hasDecember) {
          found.push(student.nome);
        }

      } catch {
        found.push(student.nome + ' (registro inválido)');
      }
    }

    return found;
  }

  // =====================================================
  // PRÉVIA
  // =====================================================

  function renderPreview() {
    const tbody = $('#previewTable');

    tbody.innerHTML = plans.map(plan => `
      <tr>
        <td>${escapeHtml(plan.student.nome)}</td>

        <td class="numeric">
          ${formatHours(plan.historicalHours)}
        </td>

        <td class="numeric">
          ${plan.shiftsUsed}
        </td>

        <td class="numeric">
          ${formatHours(plan.decemberHours)}
        </td>

        <td class="numeric">
          <strong>${formatHours(plan.finalHours)}</strong>
        </td>

        <td>
          ${formatDate(plan.lastDate)}
        </td>
      </tr>
    `).join('');
  }

  // =====================================================
  // EXECUÇÃO DO SEED
  // =====================================================

  function executeSeed() {
    const button = $('#executeButton');

    if (!plans.length || button.disabled) {
      return;
    }

    if (localStorage.getItem(SEED_KEY)) {
      showStatus(
        'O seed já foi executado. Operação cancelada.',
        'error'
      );

      button.disabled = true;
      return;
    }

    const existingRecords = findExistingDecemberRecords();

    if (existingRecords.length > 0) {
      showStatus(
        'Foram encontrados registros de dezembro. Nenhum dado foi alterado.',
        'error'
      );

      button.disabled = true;
      return;
    }

    const totalShifts = plans.reduce(
      (sum, plan) => sum + plan.shiftsUsed,
      0
    );

    const confirmation = confirm(
      `Confirma a geração dos registros?\n\n` +
      `Estudantes: ${students.length}\n` +
      `Turnos a registrar: ${totalShifts}\n\n` +
      `Primeira semana: 36h por estudante.\n` +
      `Demais semanas: até 40h.\n` +
      `Cada turno terá 4 horas completas.\n\n` +
      `Será baixado um backup antes da gravação.`
    );

    if (!confirmation) {
      return;
    }

    // Backup dos dados atuais.
    const backup = {
      geradoEm: new Date().toISOString(),
      registros: {}
    };

    for (const student of students) {
      const key = STORAGE_PREFIX + student.id;

      const current = localStorage.getItem(key);

      if (current !== null) {
        backup.registros[key] = current;
      }
    }

    downloadJSON(
      backup,
      'backup-antes-seed-dezembro-2026.json'
    );

    try {
      for (const plan of plans) {
        const key = STORAGE_PREFIX + plan.student.id;

        const payload = {
          version: 1,
          atualizadoEm: new Date().toISOString(),
          entries: plan.entries
        };

        localStorage.setItem(
          key,
          JSON.stringify(payload)
        );
      }

      // Trava contra execução duplicada.
      localStorage.setItem(
        SEED_KEY,
        new Date().toISOString()
      );

      button.disabled = true;

      showStatus(
        `Seed concluído! ${students.length} estudantes receberam ` +
        `${totalShifts} turnos de estágio. Atualize o painel do orientador.`,
        'success'
      );

    } catch (error) {
      button.disabled = true;

      showStatus(
        `Erro ao gravar os dados: ${error.message}. ` +
        'Consulte o backup baixado. A gravação pode ter sido parcial.',
        'error'
      );
    }
  }

  // =====================================================
  // BACKUP
  // =====================================================

  function downloadJSON(data, filename) {
    const blob = new Blob(
      [JSON.stringify(data, null, 2)],
      { type: 'application/json;charset=utf-8' }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');

    link.href = url;
    link.download = filename;

    link.click();

    URL.revokeObjectURL(url);
  }

  // =====================================================
  // UTILITÁRIOS
  // =====================================================

  function dateKey(date) {
    const year = date.getFullYear();

    const month = String(
      date.getMonth() + 1
    ).padStart(2, '0');

    const day = String(
      date.getDate()
    ).padStart(2, '0');

    return `${year}-${month}-${day}`;
  }

  function formatDate(key) {
    if (key === '—') return '—';

    return new Date(
      `${key}T12:00:00`
    ).toLocaleDateString('pt-BR');
  }

  function formatHours(hours) {
    return `${Number(hours).toLocaleString('pt-BR')}h`;
  }

  function escapeHtml(value) {
    return String(value).replace(
      /[&<>"']/g,
      char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      })[char]
    );
  }

  function showStatus(message, type = '') {
    const status = $('#status');

    status.textContent = message;

    status.className = type;
  }

})();
