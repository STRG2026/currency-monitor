import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createProxyServer, listen } from '../src/server.js';
import { CbrSoapClient } from '../src/cbr-client.js';
import { CurrencyService } from '../src/currency-service.js';
import { UserSoapClient } from '../shared/user-client.js';
import { CBR_NS, PROXY_NS, parseBody, content, local, operationXml, faultXml, SoapError } from '../shared/soap.js';
import { parser } from '../src/xml.js';
import { fixture } from './fixtures.js';

export function mockCbr(log = []) {
  return http.createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const node = parseBody(Buffer.concat(chunks).toString(), parser);
      const op = local(node);
      assert.equal(node.namespaceURI, CBR_NS);
      assert.equal(req.headers.soapaction, '"' + CBR_NS + op + '"');
      const fields = Object.fromEntries(Array.from(node.childNodes).filter(n => n.nodeType === 1).map(n => [local(n), n.textContent]));
      log.push({ op, fields });
      if (content(node, 'ValutaCode') === 'R99999') {
        res.writeHead(500, {'Content-Type':'text/xml'});
        res.end(faultXml(new SoapError('Ошибка внешнего сервиса.')));
        return;
      }
      const body = fixture(op, content(node, 'ValutaCode'));
      if (!body) throw new Error('Неизвестная операция');
      res.writeHead(200, {'Content-Type':'text/xml; charset=utf-8'});
      res.end(body);
    } catch {
      res.writeHead(500, {'Content-Type':'text/xml'});
      res.end(faultXml(new SoapError('Ошибка тестового сервиса.')));
    }
  });
}

test('Полная цепочка: два SOAP-клиента, SOAP-прокси, WSDL, CLI, ошибки и пустые данные', async () => {
  const log = [];
  const upstream = await listen(mockCbr(log), 0);
  const proxy = await listen(createProxyServer({
    service: new CurrencyService(new CbrSoapClient({url:'http://127.0.0.1:' + upstream.address().port}), () => '2023-03-01')
  }), 0);
  const origin = 'http://127.0.0.1:' + proxy.address().port;
  const traces = [];
  const client = new UserSoapClient({url:origin + '/soap',parser,trace:r=>traces.push(r)});
  try {
    const data = await client.getValutes();
    assert.equal(data.length, 3);
    assert.deepEqual(Object.keys(data[0]), ['code','name','value']);
    assert.equal(data[2].code, 'R01580');
    assert.equal(log.find(item=>item.op==='GetCursOnDateXML').fields.On_date,'2023-03-01T00:00:00');
    assert.equal(log.find(item=>item.op==='EnumValutesXML').fields.Seld,'false');
    const history = await client.getValute('r01010', '01.03.2023', '2023-03-15');
    assert.equal(history[0].value, 50.4031);
    assert.deepEqual(log.at(-1).fields,{FromDate:'2023-03-01T00:00:00',ToDate:'2023-03-15T00:00:00',ValutaCode:'R01010'});
    assert.equal(traces.at(-1).status,200);
    assert.ok(traces.at(-1).response.includes('getValuteResult'));
    assert.deepEqual(await client.getValute('R01820','2023-03-01','2023-03-15'),[]);
    await assert.rejects(client.getValute('USD','2023-03-01','2023-03-15'),error=>error.code==='Client');
    await assert.rejects(client.getValute('R99999','2023-03-01','2023-03-15'),/Ошибка внешнего сервиса/);
    const unknown = await fetch(origin+'/soap',{method:'POST',headers:{'Content-Type':'text/xml'},body:operationXml(PROXY_NS,'unknown')});
    assert.equal(unknown.status,500);
    assert.throws(()=>parseBody(traces.at(-1).response,parser), /Ошибка внешнего сервиса/);
    const wsdl = await (await fetch(origin+'/soap?WSDL')).text();
    assert.ok(wsdl.includes('location="'+origin+'/soap"'));
    assert.ok(wsdl.includes('name="getValute"'));
    assert.ok(wsdl.includes('name="getValutes"'));
    const cli = await promisify(execFile)(process.execPath, [
      fileURLToPath(new URL('../src/cli.js', import.meta.url)), 'getValutes', '--trace'
    ], {env:{...process.env,SOAP_URL:origin+'/soap'}});
    assert.deepEqual(JSON.parse(cli.stdout), data);
    assert.ok(cli.stderr.includes('Запрос SOAP'));
    assert.equal((await fetch(origin+'/')).status,200);
  } finally {
    await Promise.all([new Promise(resolve=>proxy.close(resolve)),new Promise(resolve=>upstream.close(resolve))]);
  }
});
