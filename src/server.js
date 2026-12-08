import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { PROXY_NS, SoapError, parseBody, elements, local, escapeXml, envelope, faultXml } from '../shared/soap.js';
import { parser } from './xml.js';
import { CbrSoapClient } from './cbr-client.js';
import { CurrencyService } from './currency-service.js';

const WSDL = await readFile(new URL('../wsdl/currency.wsdl', import.meta.url), 'utf8');
const staticFiles = new Map([
  ['/', ['../public/index.html', 'text/html']],
  ['/index.html', ['../public/index.html', 'text/html']],
  ['/app.js', ['../public/app.js', 'text/javascript']],
  ['/styles.css', ['../public/styles.css', 'text/css']],
  ['/shared/soap.js', ['../shared/soap.js', 'text/javascript']],
  ['/shared/user-client.js', ['../shared/user-client.js', 'text/javascript']]
]);

function send(res, status, body, contentType = 'text/xml') {
  res.writeHead(status, {
    'Content-Type': contentType + '; charset=utf-8',
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 1_000_000) throw new SoapError('Размер SOAP-запроса превышает ограничение.', 'Client');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function processSoap(req, service) {
  let node;
  try {
    node = parseBody(await readBody(req), parser);
  } catch (error) {
    throw new SoapError(error.message, 'Client');
  }
  const operation = local(node);
  if (node.namespaceURI !== PROXY_NS || !['getValutes', 'getValute'].includes(operation)) {
    throw new SoapError('Неизвестная операция SOAP-прокси.', 'Client');
  }
  const action = String(req.headers.soapaction || '').replace(/^"|"$/g, '');
  if (action && action !== PROXY_NS + '/' + operation) {
    throw new SoapError('SOAPAction не соответствует операции.', 'Client');
  }
  const fields = elements(node);
  const expected = operation === 'getValutes' ? [] : ['code', 'fromDate', 'toDate'];
  if (fields.length !== expected.length ||
      fields.some((field, index) => local(field) !== expected[index] ||
        field.namespaceURI !== PROXY_NS || elements(field).length)) {
    throw new SoapError('Некорректные параметры операции ' + operation + '.', 'Client');
  }
  const values = fields.map(field => field.textContent.trim());
  const result = await service[operation](...values);
  // JSON экранируется как текст XML, поэтому ответ остаётся валидным SOAP 1.1.
  return envelope('<' + operation + 'Response xmlns="' + PROXY_NS + '">' +
    '<' + operation + 'Result>' + escapeXml(JSON.stringify(result)) + '</' + operation + 'Result>' +
    '</' + operation + 'Response>');
}

export function createProxyServer({ service = new CurrencyService(new CbrSoapClient()) } = {}) {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/soap' &&
          [...url.searchParams.keys()].some(key => key.toLowerCase() === 'wsdl')) {
        const host = req.headers.host || '127.0.0.1:' + req.socket.localPort;
        const address = escapeXml('http://' + host + '/soap');
        send(res, 200, WSDL.replace('__SOAP_ADDRESS__', address));
      } else if (req.method === 'POST' && url.pathname === '/soap') {
        if (!/^text\/xml(?:;|$)/i.test(req.headers['content-type'] || '')) {
          throw new SoapError('Ожидался Content-Type text/xml для SOAP 1.1.', 'Client');
        }
        send(res, 200, await processSoap(req, service));
      } else if (req.method === 'GET' && staticFiles.has(url.pathname)) {
        const [file, mime] = staticFiles.get(url.pathname);
        send(res, 200, await readFile(new URL(file, import.meta.url), 'utf8'), mime);
      } else {
        send(res, 404, 'Ресурс не найден.', 'text/plain');
      }
    } catch (error) {
      if (res.destroyed || res.headersSent) return;
      const soapError = error instanceof SoapError ? error : new SoapError('Внутренняя ошибка прокси.');
      send(res, 500, faultXml(soapError));
    }
  });
}

export async function listen(server, port = 3000, host = '127.0.0.1') {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cbr = new CbrSoapClient({
    url: process.env.CBR_URL || undefined,
    trace: record => console.log('ЦБ:', record.operation, 'HTTP', record.status ?? '—', record.durationMs + ' мс')
  });
  const server = createProxyServer({ service: new CurrencyService(cbr) });
  try {
    await listen(server, Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1');
    const address = server.address();
    console.log('Интерфейс: http://localhost:' + address.port);
    console.log('WSDL: http://localhost:' + address.port + '/soap?wsdl');
  } catch (error) {
    console.error('Не удалось запустить сервер:', error.message);
    process.exitCode = 1;
  }
}
