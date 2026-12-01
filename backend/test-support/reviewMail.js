import { createServer } from 'node:net';
import { once } from 'node:events';

// A loopback SMTP mailbox receives the exact MIME message produced by Nodemailer.
export async function reviewMailbox(t) {
  const messages = [];
  const server = createServer((socket) => {
    let buffer = '',
      body = '',
      inMessage = false;
    socket.setEncoding('utf8');
    socket.write('220 localhost test\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk;
      while (buffer.includes('\r\n')) {
        const end = buffer.indexOf('\r\n'),
          line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (inMessage && line !== '.') {
          body += line + '\n';
          continue;
        }
        if (inMessage) {
          messages.push(body);
          body = '';
          inMessage = false;
          socket.write('250 queued\r\n');
        } else if (line === 'DATA') {
          inMessage = true;
          socket.write('354 Send message\r\n');
        } else if (line === 'QUIT') socket.end('221 Bye\r\n');
        else socket.write('250 localhost\r\n');
      }
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  process.env.SMTP_URL = 'smtp://127.0.0.1:' + server.address().port;
  process.env.SMTP_FROM = 'notifications@example.invalid';
  return { messages };
}
