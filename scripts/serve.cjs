#!/usr/bin/env node
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 4173;
const DEFAULT_ROOT = path.resolve(__dirname, '..', 'docs');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

const HELP = `Usage: node scripts/serve.cjs [options]

Options:
  --port, -p <port>   Port to listen on (default: ${DEFAULT_PORT})
  --root <dir>       Directory to serve (default: docs)
  --host <host>      Host to bind (default: ${DEFAULT_HOST})
  -h, --help         Show this help
`;

function sendText(response, statusCode, message, extraHeaders = {}) {
  const body = Buffer.from(`${message}\n`, 'utf8');
  response.writeHead(statusCode, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  response.end(body);
}

function contentTypeFor(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  return MIME_TYPES[extension] || 'application/octet-stream';
}

function isInsideRoot(root, candidate) {
  if (candidate === root) return true;
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  return candidate.startsWith(prefix);
}

function decodeRequestPath(requestUrl) {
  const raw = String(requestUrl || '/');
  const withoutQuery = raw.split('?')[0].split('#')[0] || '/';
  let decoded;
  try {
    decoded = decodeURIComponent(withoutQuery);
  } catch {
    return { error: 400 };
  }
  if (decoded.includes('\0')) return { error: 400 };
  if (decoded.includes('\\')) return { error: 403 };
  const segments = decoded.split('/');
  if (segments.includes('..')) return { error: 403 };
  return { decoded };
}

function createServer(options = {}) {
  const root = path.resolve(options.root || DEFAULT_ROOT);

  const server = http.createServer((request, response) => {
    const method = String(request.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      sendText(response, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
      return;
    }

    const parsed = decodeRequestPath(request.url);
    if (parsed.error === 400) {
      sendText(response, 400, 'Bad request');
      return;
    }
    if (parsed.error === 403) {
      sendText(response, 403, 'Forbidden');
      return;
    }

    let relativePath = parsed.decoded.replace(/^\/+/, '');
    if (!relativePath || relativePath.endsWith('/')) {
      relativePath += 'index.html';
    }

    let filePath = path.resolve(root, relativePath);
    if (!isInsideRoot(root, filePath)) {
      sendText(response, 403, 'Forbidden');
      return;
    }

    fs.stat(filePath, (statError, stats) => {
      if (statError) {
        sendText(response, 404, 'Not found');
        return;
      }
      if (stats.isDirectory()) {
        filePath = path.join(filePath, 'index.html');
        if (!isInsideRoot(root, filePath)) {
          sendText(response, 403, 'Forbidden');
          return;
        }
        fs.stat(filePath, (indexError, indexStats) => {
          if (indexError || !indexStats.isFile()) {
            sendText(response, 404, 'Not found');
            return;
          }
          serveFile(filePath, indexStats, method, response);
        });
        return;
      }
      if (!stats.isFile()) {
        sendText(response, 404, 'Not found');
        return;
      }
      serveFile(filePath, stats, method, response);
    });
  });

  return server;
}

function serveFile(filePath, stats, method, response) {
  const headers = {
    'Content-Type': contentTypeFor(filePath),
    'Content-Length': stats.size,
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  };
  response.writeHead(200, headers);
  if (method === 'HEAD') {
    response.end();
    return;
  }

  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!response.headersSent) {
      sendText(response, 500, 'Internal server error');
    } else {
      response.destroy();
    }
  });
  stream.pipe(response);
}

function closeServer(server) {
  return new Promise((resolve) => {
    if (!server.listening) {
      resolve();
      return;
    }
    server.close(() => resolve());
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
  });
}

function startServer(options = {}) {
  const host = options.host || DEFAULT_HOST;
  const port = options.port == null ? DEFAULT_PORT : Number(options.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    return Promise.reject(new RangeError(`Invalid port: ${String(options.port)}`));
  }
  const server = createServer(options);

  return new Promise((resolve, reject) => {
    const onError = (error) => {
      server.removeListener('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      const address = server.address();
      const actualPort = address && typeof address === 'object' ? address.port : port;
      resolve({
        server,
        host,
        port: actualPort,
        url: `http://${host}:${actualPort}`,
        close: () => closeServer(server),
      });
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

async function main(argv = process.argv.slice(2)) {
  const { values } = parseArgs({
    args: argv,
    options: {
      port: { type: 'string', short: 'p' },
      root: { type: 'string' },
      host: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
    allowPositionals: false,
  });

  if (values.help) {
    process.stdout.write(HELP);
    return;
  }

  const rawPort = values.port == null ? String(DEFAULT_PORT) : String(values.port);
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new RangeError(`Invalid port: ${rawPort}`);
  }

  const root = values.root ? path.resolve(values.root) : DEFAULT_ROOT;
  let rootStats;
  try {
    rootStats = fs.statSync(root);
  } catch {
    throw new Error(`Static root does not exist: ${root}`);
  }
  if (!rootStats.isDirectory()) {
    throw new Error(`Static root is not a directory: ${root}`);
  }

  const started = await startServer({ host: values.host || DEFAULT_HOST, port, root });
  process.stdout.write(`Serving ${root}\n${started.url}\n`);
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = {
  MIME_TYPES,
  createServer,
  startServer,
};
