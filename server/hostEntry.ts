import { createServer } from 'node:http';

export function createHostEntry(tablePort: number, hostKey: string) {
  return createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.method !== 'GET' || (req.url !== '/' && req.url !== '/host')) {
      res.writeHead(404).end();
      return;
    }
    const address = req.socket.localAddress?.replace(/^::ffff:/, '') ?? '127.0.0.1';
    const host = address.includes(':') ? `[${address}]` : address;
    res.writeHead(302, { Location: `http://${host}:${tablePort}/host#${hostKey}` }).end();
  });
}
