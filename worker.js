// Cloudflare Workers / ES modules. Configure all values as secrets.
export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return new Response(null, {status: 405});
    if (!env.LINE_CHANNEL_SECRET || !env.RELAY_SECRET || env.RELAY_SECRET.length < 32 ||
        !/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(env.GAS_URL)) {
      return new Response(null, {status: 503});
    }
    const raw = await request.arrayBuffer();
    const sig = request.headers.get('x-line-signature');
    if (!sig || !/^[A-Za-z0-9+/]{43}=$/.test(sig)) return new Response(null, {status: 403});
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.LINE_CHANNEL_SECRET),
      {name: 'HMAC', hash: 'SHA-256'}, false, ['verify']);
    const signature = Uint8Array.from(atob(sig), c => c.charCodeAt(0));
    if (!await crypto.subtle.verify('HMAC', key, signature, raw)) return new Response(null, {status: 403});
    const {events} = JSON.parse(new TextDecoder().decode(raw));
    if (!Array.isArray(events)) return new Response(null, {status: 400});
    const response = await fetch(env.GAS_URL, {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({events: events.filter(e => e.type === 'postback'), relaySecret: env.RELAY_SECRET})
    });
    const ok = response.ok && (await response.text()).trim() === 'OK';
    return new Response(ok ? 'OK' : 'Upstream error', {status: ok ? 200 : 502});
  }
};
