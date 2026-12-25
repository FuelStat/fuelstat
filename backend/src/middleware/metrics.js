// Zählt jede Anfrage für die Statistik (#126). Route als Muster (req.baseUrl + req.route.path), nicht die konkrete
// URL; ohne passende Route „(keine Route)“. Fehlercode aus dem JSON-Body (error), sonst nichts aus dem Inhalt.
const metrics = require('../services/metrics');

function requestMetrics() {
  return (req, res, next) => {
    const start = process.hrtime.bigint();
    let route = null;
    let error = null;
    // Route merken, solange Express sie kennt: beim Antworten, nicht erst nach dem Senden
    const merken = () => {
      if (route === null) route = req.route?.path ? `${req.baseUrl || ''}${req.route.path}`.replace(/^\/api\/v1/, '') || '/' : '(keine Route)';
    };
    const json = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode >= 400 && body && typeof body.error === 'string') error = body.error.slice(0, 60);
      merken();
      return json(body);
    };
    const end = res.end.bind(res);
    res.end = (...args) => {
      merken();
      return end(...args);
    };
    res.on('finish', () => {
      merken();
      metrics.recordRequest({
        method: req.method,
        route,
        status: res.statusCode,
        ms: Number(process.hrtime.bigint() - start) / 1e6,
        client: metrics.clientLabel(req),
        userId: typeof req.user?.sub === 'string' ? req.user.sub : null,
        error
      });
    });
    next();
  };
}

module.exports = { requestMetrics };
