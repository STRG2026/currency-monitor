import assert from 'node:assert/strict';
import { createProxyServer, listen } from '../src/server.js';
import { CbrSoapClient } from '../src/cbr-client.js';
import { CurrencyService } from '../src/currency-service.js';
import { UserSoapClient } from '../shared/user-client.js';
import { parser } from '../src/xml.js';
import { moscowToday } from '../src/dates.js';

// Сквозная проверка с реальным ЦБ. Тест не подменяет ответы внешнего сервиса.
const upstream = [];
const proxy = await listen(createProxyServer({
  service: new CurrencyService(new CbrSoapClient({trace: record => upstream.push(record)}))
}), 0);
try {
  const client = new UserSoapClient({url:'http://127.0.0.1:' + proxy.address().port + '/soap',parser});
  const currencies = await client.getValutes();
  assert.ok(currencies.length > 0);
  assert.ok(currencies.every(row=>typeof row.code==='string' && typeof row.name==='string' && typeof row.value==='number'));
  assert.ok(currencies.some(row=>row.code==='R01010'));
  const history = await client.getValute('R01010','2023-03-01','2023-03-15');
  assert.ok(history.length > 0);
  assert.deepEqual(history[0],{date:'01.03.2023',value:50.4031});
  assert.deepEqual(history.at(-1),{date:'15.03.2023',value:49.9956});
  assert.deepEqual(upstream.map(record=>record.operation).sort(),['EnumValutesXML','GetCursDynamicXML','GetCursOnDateXML']);
  assert.ok(upstream.every(record=>record.status===200));
  console.log(JSON.stringify({
    status:'PASS', date:moscowToday(), currencyCount:currencies.length,
    historyCount:history.length, first:history[0], last:history.at(-1),
    operations:upstream.map(({operation,status,durationMs})=>({operation,status,durationMs}))
  },null,2));
} finally {
  await new Promise(resolve=>proxy.close(resolve));
}
