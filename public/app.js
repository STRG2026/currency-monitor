import { UserSoapClient } from '/shared/user-client.js';

const $ = id => document.getElementById(id);
let currencies = [];
let latestTrace = null;
const client = new UserSoapClient({
  url: new URL('/soap', location.href).href, parser: new DOMParser(),
  trace: record => {
    latestTrace = record;
    $('diag-op').textContent = record.operation;
    $('diag-status').textContent = record.status ?? 'Нет ответа';
    $('diag-time').textContent = record.durationMs + ' мс';
    $('raw-request').textContent = record.request;
    $('raw-response').textContent = record.response || 'Сервис не вернул ответ.';
    $('raw-json').textContent = 'Ожидание обработки результата.';
    $('diagnostic-tag').textContent = 'Последний обмен';
  }
});

const format = value => Number(value).toLocaleString('ru-RU', {
  minimumFractionDigits: 4, maximumFractionDigits: 4
});

function status(id, message, type = '') {
  $(id).textContent = message;
  $(id).className = 'message ' + type;
}
function connection(message, type = '') {
  $('connection-label').textContent = message;
  $('connection-dot').className = 'dot ' + type;
}
function showJson(operation, data) {
  if (latestTrace?.operation === operation) $('raw-json').textContent = JSON.stringify(data, null, 2);
}
function showError(operation, error) {
  if (latestTrace?.operation === operation) $('raw-json').textContent = 'Ошибка: ' + error.message;
}

function renderCurrencies() {
  const search = $('search').value.trim().toLocaleLowerCase('ru-RU');
  const selected = $('code').value.trim().toUpperCase();
  const filtered = currencies.filter(item => (item.code + ' ' + item.name).toLocaleLowerCase('ru-RU').includes(search));
  $('list-count').textContent = filtered.length + ' / ' + currencies.length;
  const fragment = document.createDocumentFragment();
  for (const item of filtered) {
    const row = document.createElement('tr');
    row.classList.toggle('selected', item.code === selected);
    const label = document.createElement('td');
    const code = document.createElement('strong');
    code.textContent = item.code;
    const name = document.createElement('small');
    name.textContent = item.name;
    label.append(code, name);
    const rate = document.createElement('td');
    rate.className = 'right';
    rate.textContent = format(item.value);
    const control = document.createElement('td');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pick';
    button.disabled = $('history-submit').disabled;
    button.textContent = '→';
    button.setAttribute('aria-label', 'Выбрать ' + item.name);
    button.addEventListener('click', () => {
      $('code').value = item.code;
      updateSelection();
      $('from').focus();
    });
    control.append(button);
    row.append(label, rate, control);
    fragment.append(row);
  }
  if (!filtered.length) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 3;
    cell.textContent = currencies.length ? 'Валюты не найдены.' : 'Нет данных.';
    row.append(cell);
    fragment.append(row);
  }
  $('currency-rows').replaceChildren(fragment);
}
function updateSelection() {
  const selected = currencies.find(item => item.code === $('code').value.trim().toUpperCase());
  $('selected-name').textContent = selected?.name || 'Можно выбрать валюту из списка или ввести код вручную.';
  renderCurrencies();
}

async function loadCurrencies() {
  $('reload').disabled = true;
  status('list-status', 'Запрашиваем SOAP-операцию getValutes…');
  connection('Выполняется запрос', 'busy');
  try {
    currencies = await client.getValutes();
    updateSelection();
    status('list-status', currencies.length ? 'Получены официальные котировки: ' + currencies.length + '.' : 'ЦБ не вернул котировки на текущую дату.', 'success');
    connection('Получен ответ ЦБ', 'ok');
    showJson('getValutes', currencies);
  } catch (error) {
    currencies = [];
    updateSelection();
    status('list-status', error.message, 'error');
    connection('Ошибка обращения к ЦБ', 'error');
    showError('getValutes', error);
  } finally {
    $('reload').disabled = false;
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function svgElement(tag, attributes, text) {
  const item = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) item.setAttribute(key, value);
  if (text !== undefined) item.textContent = text;
  return item;
}
function dateMillis(date) {
  const [day, month, year] = date.split('.');
  return Date.parse(year + '-' + month + '-' + day + 'T00:00:00Z');
}

function renderChart(data) {
  const svg = $('chart-svg');
  svg.replaceChildren();
  svg.toggleAttribute('hidden', !data.length);
  $('chart-placeholder').hidden = !!data.length;
  if (!data.length) {
    $('chart-placeholder').textContent = 'Нет котировок за выбранный период';
    return;
  }
  let min = Infinity, max = -Infinity;
  for (const row of data) { min = Math.min(min, row.value); max = Math.max(max, row.value); }
  const padding = (max - min || Math.abs(max) * .02 || 1) * .1;
  const low = Math.max(0, min - padding), high = max + padding;
  const first = dateMillis(data[0].date), last = dateMillis(data.at(-1).date);
  const width = 520, left = 76, right = 20, top = 16, bottom = 194;
  const x = date => first === last ? (left + width - right) / 2 : left + (dateMillis(date) - first) / (last - first) * (width - left - right);
  const y = value => bottom - (value - low) / (high - low) * (bottom - top);

  // Координата по горизонтали соответствует календарной дате, а не номеру строки.
  for (let i = 0; i <= 4; i++) {
    const value = low + (high - low) * i / 4;
    const py = y(value);
    svg.append(svgElement('line', { x1: left, y1: py, x2: width - right, y2: py, stroke: '#dce4ef', 'stroke-dasharray': '4 4' }));
    svg.append(svgElement('text', { x: left - 8, y: py + 4, 'text-anchor': 'end', fill: '#65748b', 'font-size': 11 }, format(value)));
  }
  const coords = data.map(row => [x(row.date), y(row.value)]);
  const path = coords.map(([px, py], index) => (index ? 'L' : 'M') + px.toFixed(2) + ' ' + py.toFixed(2)).join(' ');
  if (data.length > 1) {
    const area = path + ' L' + coords.at(-1)[0] + ' ' + bottom + ' L' + coords[0][0] + ' ' + bottom + ' Z';
    svg.append(svgElement('path', { d: area, fill: '#2858ce', opacity: .09 }));
    svg.append(svgElement('path', { d: path, fill: 'none', stroke: '#2858ce', 'stroke-width': 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  }
  coords.forEach(([px, py], index) => {
    if (data.length > 100 && index !== 0 && index !== data.length - 1) return;
    const point = svgElement('circle', { cx: px, cy: py, r: 3.2, fill: '#2858ce' });
    point.append(svgElement('title', {}, data[index].date + ': ' + format(data[index].value) + ' ₽'));
    svg.append(point);
  });
  const indices = data.length > 2 ? [0, Math.floor((data.length - 1) / 2), data.length - 1] : data.map((_, index) => index);
  let previousX = -100;
  for (const index of indices) {
    const px = x(data[index].date);
    if (px - previousX < 83 && index !== data.length - 1) continue;
    if (index !== data.length - 1 && x(data.at(-1).date) - px < 83 && data.length > 1) continue;
    svg.append(svgElement('text', { x: px, y: 213, 'text-anchor': index === 0 ? 'start' : index === data.length - 1 ? 'end' : 'middle', fill: '#65748b', 'font-size': 11 }, data[index].date));
    previousX = px;
  }
  svg.setAttribute('aria-label', 'Динамика курса: минимум ' + format(min) + ', максимум ' + format(max) + ' рублей.');
}

function renderHistory(data) {
  const fragment = document.createDocumentFragment();
  for (const item of data) {
    const row = document.createElement('tr');
    const date = document.createElement('td');
    date.textContent = item.date;
    const value = document.createElement('td');
    value.textContent = format(item.value);
    value.className = 'right';
    row.append(date, value);
    fragment.append(row);
  }
  $('history-rows').replaceChildren(fragment);
  let minimum = Infinity, maximum = -Infinity;
  for (const item of data) { minimum = Math.min(minimum, item.value); maximum = Math.max(maximum, item.value); }
  $('min').textContent = data.length ? format(minimum) : '—';
  $('max').textContent = data.length ? format(maximum) : '—';
  $('points').textContent = String(data.length);
  renderChart(data);
}

$('reload').addEventListener('click', loadCurrencies);
$('search').addEventListener('input', renderCurrencies);
$('code').addEventListener('input', updateSelection);
$('history-form').addEventListener('submit', async event => {
  event.preventDefault();
  const code = $('code').value.trim().toUpperCase();
  const from = $('from').value;
  const to = $('to').value;
  if (!/^R\d{5}[A-Z0-9]{0,10}$/.test(code) || !from || !to || from > to) {
    renderHistory([]);
    status('history-status', 'Укажите код ЦБ и корректный период: дата начала не позже даты окончания.', 'error');
    return;
  }
  $('history-submit').disabled = true;
  for (const id of ['code', 'from', 'to']) $(id).disabled = true;
  renderCurrencies();
  // Не показываем данные предыдущего запроса под новым выбранным периодом.
  renderHistory([]);
  $('chart-placeholder').textContent = 'Получаем данные…';
  status('history-status', 'Запрашиваем SOAP-операцию getValute…');
  connection('Выполняется запрос', 'busy');
  try {
    const data = await client.getValute(code, from, to);
    renderHistory(data);
    status('history-status', data.length ? 'Получено котировок: ' + data.length + ' · ' + code + '.' : 'Нет котировок за указанный период.', 'success');
    connection('Получен ответ ЦБ', 'ok');
    showJson('getValute', data);
  } catch (error) {
    renderHistory([]);
    status('history-status', error.message, 'error');
    connection('Ошибка обращения к ЦБ', 'error');
    showError('getValute', error);
  } finally {
    $('history-submit').disabled = false;
    for (const id of ['code', 'from', 'to']) $(id).disabled = false;
    updateSelection();
  }
});

renderCurrencies();
loadCurrencies();
