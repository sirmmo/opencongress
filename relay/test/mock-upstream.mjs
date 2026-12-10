// A stand-in for OpenRouter's chat completions, for tests: answers every request with a short
// letter in JSON, naming the language the prompt asked for. node relay/test/mock-upstream.mjs <port>
import http from 'node:http';
import { pathToFileURL } from 'node:url';

export function mockUpstream() {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, x-openrouter-title, http-referer', 'access-control-allow-methods': 'GET, POST' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
    if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json', ...cors }); res.end(JSON.stringify({ data: [{ id: 'mock/envoy', name: 'Mock envoy', pricing: { prompt: '0.000001', completion: '0.000004' }, supported_parameters: ['response_format'] }] })); return; }
    let body = {};
    try { body = JSON.parse(raw); } catch { /* empty */ }
    seen.push(body);
    const sys = body.messages?.[0]?.content || '';
    const it = /Write in Italian/.test(sys);
    const who = /You are ([^,]+),/.exec(sys)?.[1] || 'the envoy';
    const text = it ? `Eccellenza, scrivo a nome del mio sovrano (${who}). La proposta merita attenzione: firmiamola presto, e la pace sarà più vicina.` : `Your Excellency, I write for my sovereign (${who}). The proposal deserves attention: let us sign it soon, and peace will be nearer.`;
    res.writeHead(200, { 'content-type': 'application/json', ...cors });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ text }) } }] }));
  });
  return { server, seen };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { server } = mockUpstream();
  server.listen(Number(process.argv[2] || 8831), '127.0.0.1');
}
