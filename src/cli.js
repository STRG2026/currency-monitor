import { UserSoapClient } from '../shared/user-client.js';
import { parser } from './xml.js';

const args = process.argv.slice(2);
const traceEnabled = args.includes('--trace');
const filtered = args.filter(item => item !== '--trace');
const [operation, ...params] = filtered;
const url = process.env.SOAP_URL || 'http://127.0.0.1:3000/soap';

function usage() {
  console.log('Использование:\n  npm run cli -- getValutes\n  npm run cli -- getValute R01010 2023-03-01 2023-03-15\n  npm run cli -- getValutes --trace');
}

const client = new UserSoapClient({
  url, parser, trace: traceEnabled ? record => {
    // Диагностика выводится в stderr, оставляя stdout валидным JSON.
    console.error('Запрос SOAP (' + record.action + '):\n' + record.request);
    console.error('Ответ SOAP (HTTP ' + (record.status ?? '—') + '):\n' + record.response);
  } : undefined
});
try {
  if (operation === '--help' || !operation) usage();
  else if (operation === 'getValutes' && params.length === 0) {
    console.log(JSON.stringify(await client.getValutes(), null, 2));
  } else if (operation === 'getValute' && params.length === 3) {
    console.log(JSON.stringify(await client.getValute(...params), null, 2));
  } else {
    usage();
    process.exitCode = 1;
  }
} catch (error) {
  console.error('Ошибка:', error.message);
  process.exitCode = 1;
}
