import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDate, moscowToday, validateHistory } from '../src/dates.js';
import { mergeCurrencies, mapHistory } from '../src/currency-service.js';
import { parser } from '../src/xml.js';
import { parseBody, responseResult, CBR_NS, PROXY_NS, operationXml, faultXml, SoapError, escapeXml, envelope } from '../shared/soap.js';
import { parseCbrRows } from '../src/cbr-client.js';
import { fixture } from './fixtures.js';

test('Даты нормализуются без смещения календарного дня', () => {
  assert.equal(normalizeDate('01.03.2023'), '2023-03-01');
  assert.equal(normalizeDate('2024-02-29'), '2024-02-29');
  assert.throws(() => normalizeDate('2023-02-29'), /несуществующая/);
  assert.throws(() => normalizeDate('2023-13-01'), /несуществующая/);
  assert.equal(moscowToday(new Date('2023-03-01T22:00:00Z')), '2023-03-02');
  assert.throws(() => validateHistory('USD', '2023-03-01', '2023-03-15'), /внутренний код/);
  assert.throws(() => validateHistory('R01010', '2023-03-15', '2023-03-01'), /позже/);
});

test('Справочник объединяется по ISO, учитываются пробелы, номинал и ведущие нули', () => {
  const daily = parseCbrRows(responseResult(fixture('GetCursOnDateXML'), parser, CBR_NS, 'GetCursOnDateXML'), 'ValuteCursOnDate');
  const directory = parseCbrRows(responseResult(fixture('EnumValutesXML'), parser, CBR_NS, 'EnumValutesXML'), 'EnumValutes');
  assert.deepEqual(mergeCurrencies(daily, directory), [
    { code: 'R01010', name: 'Австралийский доллар', value: 50.4031 },
    { code: 'R01820', name: 'Японская иена', value: 61.25 },
    { code: 'R01580', name: 'Саудовский риял', value: 22.2 }
  ]);
  assert.throws(() => mergeCurrencies(daily, []), /сопоставить/);
  assert.throws(() => mergeCurrencies([{...daily[0], Vcurs: 'NaN'}], directory), /некорректное значение/);
});

test('История сортируется по дате и использует Vcurs, а не VunitRate', () => {
  const rows = parseCbrRows(responseResult(fixture('GetCursDynamicXML'), parser, CBR_NS, 'GetCursDynamicXML'), 'ValuteCursDynamic');
  assert.deepEqual(mapHistory(rows), [{date:'01.03.2023',value:50.4031},{date:'15.03.2023',value:49.9956}]);
  assert.deepEqual(mapHistory([]), []);
});

test('XML-конверты экранируют текст, обрабатывают вложенный XML и SOAP Fault', () => {
  const request = operationXml(PROXY_NS, 'getValute', { code: 'A<&' });
  assert.equal(parseBody(request, parser).firstChild.textContent, 'A<&');
  assert.throws(() => parseBody(faultXml(new SoapError('Ошибка & тест', 'Client')), parser), error => error.code === 'Client' && error.message === 'Ошибка & тест');
  assert.throws(() => parseBody('<!DOCTYPE root [<!ENTITY x "test">]><root>&x;</root>', parser), /Недопустимый/);
  assert.throws(() => parseBody('<root>', parser), /XML/);
  const xml = '<ValuteData><ValuteCursDynamic><Vcurs>50</Vcurs></ValuteCursDynamic></ValuteData>';
  const escaped = envelope('<GetCursDynamicXMLResponse xmlns="' + CBR_NS + '"><GetCursDynamicXMLResult>' + escapeXml(xml) + '</GetCursDynamicXMLResult></GetCursDynamicXMLResponse>');
  assert.deepEqual(parseCbrRows(responseResult(escaped, parser, CBR_NS, 'GetCursDynamicXML'), 'ValuteCursDynamic'), [{Vcurs:'50'}]);
  assert.throws(() => responseResult(fixture('EnumValutesXML'), parser, CBR_NS, 'GetCursOnDateXML'), /другой операции/);
});
