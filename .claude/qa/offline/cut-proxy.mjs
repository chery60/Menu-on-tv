// A line to the test café that can be cut. node cut-proxy.mjs <listen> <target> ; control on <listen>+100:
//   /cut  every connection drops   /up  works again   /hang  accepts and never answers
//   /block?path=/api/x&method=POST  only those drop   /unblock
//   /reset  as when it started, with an empty log
//   /lose?n=1&path=/api/x&then=cut  forwards the next n matching POSTs, then drops the reply; with then=cut the line goes in that
//   same moment, as Chrome sends a request again by itself when a used connection ends without an answer   /log  what passed
import http from 'node:http';
const [listen, target] = process.argv.slice(2).map(Number);
// /tear?path=/x&at=0.5  the next refresh of that page (a GET with an rsc header, with load=1 the page itself, with method=POST an action) gets that part of its answer,
//   and then the line goes; with stays=1 only that answer breaks off, and every later one too, until /untear
let tear = null;
// /hold?path=/x&forward=1  matching POSTs get no answer and no end, with forward=1 after the server had them   /unhold ends them
let hold = null;
const held = new Set();
let mode = 'up',
  lose = 0,
  losePath = '',
  then = null,
  block = null;
const log = [],
  sockets = new Set();
const server = http.createServer((req, res) => {
  if (mode === 'cut') return req.socket.destroy();
  if (mode === 'hang') return;
  if (block && req.url.includes(block.path) && req.method === block.method) return req.socket.destroy();
  const holding = hold && req.method === 'POST' && req.url.includes(hold.path);
  if (holding) {
    held.add(req.socket);
    log.push(`held ${req.url.split('?')[0]}`);
    if (!hold.forward) return req.resume();
  }
  const drop = req.method === 'POST' && lose > 0 && req.url.includes(losePath);
  if (drop) lose -= 1;
  const up = http.request({ port: target, host: 'localhost', path: req.url, method: req.method, headers: req.headers }, (r) => {
    if (req.method === 'POST' || req.url.includes('/api/studio/offline')) log.push(`${req.method} ${req.url.split('?')[0]} ${r.statusCode}${drop ? ' reply lost' : ''}`);
    if (holding) {
      r.resume();
      r.on('end', () => log.push('held, and the server had it'));
      return;
    }
    if (drop) {
      r.resume();
      r.on('end', () => {
        if (then !== 'cut') return req.socket.destroy();
        mode = 'cut';
        for (const s of sockets) s.destroy();
      });
      return;
    }
    if (
      tear &&
      req.method === tear.method &&
      (req.method === 'POST' || (tear.load ? !req.headers.rsc && /text\/html/.test(req.headers.accept) : req.headers.rsc && !req.headers['next-router-prefetch'])) &&
      req.url.split('?')[0] === tear.path
    ) {
      const { at, stays } = tear;
      if (!stays) tear = null;
      const parts = [];
      r.on('data', (part) => parts.push(part));
      r.on('end', () => {
        const body = Buffer.concat(parts);
        log.push(`torn ${req.url.split('?')[0]} ${Math.round(body.length * at)} of ${body.length}`);
        res.writeHead(r.statusCode, Object.fromEntries(Object.entries(r.headers).filter(([name]) => name !== 'content-length')));
        res.write(body.subarray(0, Math.round(body.length * at)));
        setTimeout(() => {
          if (stays) return req.socket.destroy();
          mode = 'cut';
          for (const s of sockets) s.destroy();
        }, 100);
      });
      return;
    }
    res.writeHead(r.statusCode, r.headers);
    r.pipe(res);
  });
  up.on('error', () => req.socket.destroy());
  res.on('close', () => up.destroy());
  req.pipe(up);
});
server.on('connection', (s) => {
  sockets.add(s);
  s.on('close', () => sockets.delete(s));
  if (mode === 'cut') s.destroy();
});
server.listen(listen);
http
  .createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/log') return res.end(log.join('\n') + '\n');
    if (u.pathname === '/hold') {
      hold = { path: u.searchParams.get('path'), forward: u.searchParams.get('forward') === '1' };
      return res.end('hold\n');
    }
    if (u.pathname === '/tear') {
      tear = {
        path: u.searchParams.get('path'),
        at: Number(u.searchParams.get('at') ?? 0.5),
        method: u.searchParams.get('method') ?? 'GET',
        load: u.searchParams.has('load'),
        stays: u.searchParams.has('stays'),
      };
      return res.end('tear\n');
    }
    if (u.pathname === '/untear') {
      tear = null;
      return res.end('untear\n');
    }
    if (u.pathname === '/unhold') {
      hold = null;
      for (const s of held) s.destroy();
      held.clear();
      return res.end('unhold\n');
    }
    if (u.pathname === '/reset') {
      mode = 'up';
      hold = null;
      for (const s of held) s.destroy();
      held.clear();
      lose = 0;
      losePath = '';
      then = null;
      block = null;
      tear = null;
      log.length = 0;
      return res.end('reset\n');
    }
    if (u.pathname === '/block') {
      block = { path: u.searchParams.get('path'), method: u.searchParams.get('method') ?? 'POST' };
      return res.end('block\n');
    }
    if (u.pathname === '/unblock') {
      block = null;
      return res.end('unblock\n');
    }
    if (u.pathname === '/lose') {
      lose = Number(u.searchParams.get('n') ?? 1);
      losePath = u.searchParams.get('path') ?? '';
      then = u.searchParams.get('then');
      return res.end(`lose ${lose} ${losePath}\n`);
    }
    mode = u.pathname.slice(1);
    if (mode === 'cut') for (const s of sockets) s.destroy();
    res.end(mode + '\n');
  })
  .listen(listen + 100);
