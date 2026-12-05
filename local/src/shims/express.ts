// A very small stand-in for Express. It runs the real route files in the browser by matching a path,
// walking the middleware chain and collecting what the handlers send back.
type Next = (err?: any) => void;
type Fn = (...a: any[]) => any;

interface Layer {
  method: string | null;     // null means "any method" (app.use)
  match: (path: string) => { params: Record<string, string>; rest: string } | null;
  fns: Fn[];
  isUse: boolean;
}

function compile(path: string | RegExp, isUse: boolean) {
  if (path instanceof RegExp) {
    return (p: string) => (path.test(p) ? { params: {}, rest: p } : null);
  }
  if (path === '/' && isUse) return (p: string) => ({ params: {}, rest: p });
  const names: string[] = [];
  const src = path.replace(/[.+*?^${}()|[\]\\]/g, '\\$&').replace(/:(\w+)/g, (_m, n) => { names.push(n); return '([^/]+)'; });
  const re = new RegExp('^' + src + (isUse ? '(?=/|$)' : '/?$'));
  return (p: string) => {
    const m = re.exec(p);
    if (!m) return null;
    const params: Record<string, string> = {};
    names.forEach((n, i) => { params[n] = decodeURIComponent(m[i + 1]); });
    const rest = isUse ? p.slice(m[0].length) || '/' : p;
    return { params, rest: rest.startsWith('/') ? rest : '/' + rest };
  };
}

function call(fn: Fn, err: any, req: any, res: any, next: Next) {
  try {
    if (err) {
      if (fn.length === 4) { const r = fn(err, req, res, next); if (r && typeof r.then === 'function') r.catch(next); }
      else next(err);
      return;
    }
    if (fn.length === 4) return next();
    const r = fn(req, res, next);
    if (r && typeof r.then === 'function') r.catch(next);
  } catch (e) { next(e); }
}

function createRouter() {
  const layers: Layer[] = [];

  const router: any = (req: any, res: any, out: Next) => {
    const savedUrl = req.url;
    const savedParams = req.params;
    let i = 0;
    const next: Next = (err) => {
      req.url = savedUrl;
      req.params = savedParams;
      while (i < layers.length) {
        const layer = layers[i++];
        if (layer.method && layer.method !== req.method) continue;
        const m = layer.match(req.url);
        if (!m) continue;
        let j = 0;
        const step: Next = (e) => {
          req.url = layer.isUse ? m.rest : savedUrl;
          req.params = layer.isUse ? savedParams : m.params;
          if (j >= layer.fns.length) return next(e);
          call(layer.fns[j++], e, req, res, step);
        };
        return step(err);
      }
      out(err);
    };
    next();
  };

  const add = (method: string | null, isUse: boolean) => (...args: any[]) => {
    let path: string | RegExp = '/';
    if (typeof args[0] === 'string' || args[0] instanceof RegExp) path = args.shift();
    layers.push({ method, match: compile(path, isUse), fns: args.flat(), isUse });
    return router;
  };
  router.use = add(null, true);
  for (const m of ['get', 'post', 'put', 'patch', 'delete', 'head', 'options']) router[m] = add(m.toUpperCase(), false);
  router.all = add(null, false);
  return router;
}

export interface LocalResponse { status: number; headers: Record<string, string>; body: string }

function parseQuery(search: string) {
  const out: Record<string, any> = {};
  for (const [k, v] of new URLSearchParams(search)) {
    if (k in out) out[k] = Array.isArray(out[k]) ? [...out[k], v] : [out[k], v];
    else out[k] = v;
  }
  return out;
}

function express() {
  const root = createRouter();
  const app: any = root;
  app.disable = () => app;
  app.set = () => app;
  app.listen = () => { throw new Error('The browser build does not listen on a port'); };

  /** Run one request through the app. `jar` is the cookie jar, which handlers may read and change. */
  app.dispatch = (opts: { method: string; url: string; body?: unknown; headers?: Record<string, string>; jar: Record<string, string> }) =>
    new Promise<LocalResponse>((resolve) => {
      const [pathname, search = ''] = opts.url.split('?');
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(opts.headers ?? {})) headers[k.toLowerCase()] = v;
      const req: any = {
        method: opts.method.toUpperCase(), url: pathname, originalUrl: opts.url, path: pathname,
        query: parseQuery(search), body: opts.body ?? {}, params: {}, headers, cookies: { ...opts.jar },
        ip: 'on-device', secure: true, protocol: 'https',
        get: (h: string) => headers[h.toLowerCase()],
      };
      const out: LocalResponse = { status: 200, headers: {}, body: '' };
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(out); } };
      const res: any = {
        statusCode: 200,
        status(n: number) { out.status = n; return res; },
        sendStatus(n: number) { out.status = n; out.body = String(n); finish(); return res; },
        setHeader(k: string, v: string) { out.headers[k.toLowerCase()] = v; return res; },
        set(k: string, v: string) { return res.setHeader(k, v); },
        header(k: string, v: string) { return res.setHeader(k, v); },
        type(t: string) { return res.setHeader('content-type', t); },
        json(v: unknown) { out.headers['content-type'] = 'application/json; charset=utf-8'; out.body = JSON.stringify(v); finish(); return res; },
        send(v: unknown) {
          if (typeof v === 'object' && v !== null) return res.json(v);
          if (!out.headers['content-type']) out.headers['content-type'] = 'text/html; charset=utf-8';
          out.body = v == null ? '' : String(v); finish(); return res;
        },
        end(v?: string) { out.body = v ?? ''; finish(); return res; },
        sendFile() { out.status = 404; finish(); return res; },
        cookie(name: string, value: string) { opts.jar[name] = value; return res; },
        clearCookie(name: string) { delete opts.jar[name]; return res; },
      };
      root(req, res, (err?: any) => {
        if (err) { out.status = 500; out.body = JSON.stringify({ error: String(err?.message ?? err) }); }
        else { out.status = 404; out.body = JSON.stringify({ error: 'Not found' }); }
        finish();
      });
    });
  return app;
}

express.Router = createRouter;
express.json = () => (_req: any, _res: any, next: Next) => next();
express.urlencoded = express.json;
express.text = express.json;
express.static = express.json;
export default express;
export const Router = createRouter;
export type Request = any;
export type Response = any;
export type NextFunction = Next;
