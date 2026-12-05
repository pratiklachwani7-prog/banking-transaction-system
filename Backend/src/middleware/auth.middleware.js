const users = require('../models/user.model');
const jwt = require('jsonwebtoken');
const blacklist = require('../models/backlist.model');
function extractToken(req) {
  // Malformed explicit authorization never falls back to a cookie.
  const header = req.headers?.authorization;
  if (header !== undefined) return typeof header === 'string' && /^Bearer [^\s]+$/i.test(header) ? header.slice(7) : null;
  return typeof req.cookies?.token === 'string' ? req.cookies.token : null;
}
function cookieWriteAllowed(req) {
  if (req.headers?.authorization !== undefined || !req.cookies?.token || ['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
  const origin = req.headers?.origin;
  if (!origin) return req.headers?.['sec-fetch-site'] !== 'cross-site';
  return origin === (process.env.APP_ORIGIN || `${req.protocol}://${req.get('host')}`);
}
async function authenticate(req, res, next, systemOnly) {
  const token = extractToken(req);
  if (!token) return res.status(401).json({ message: 'Authentication required' });
  if (!cookieWriteAllowed(req)) return res.status(403).json({ message: 'Cross-origin cookie request rejected' });
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'], maxAge: '3d' });
    const now = Math.floor(Date.now() / 1000);
    if (typeof decoded.userId !== 'string' || !Number.isSafeInteger(decoded.exp) || !Number.isSafeInteger(decoded.iat)
      || decoded.iat > now || decoded.exp <= decoded.iat || decoded.exp - decoded.iat > 3 * 24 * 60 * 60) {
      return res.status(401).json({ message: 'Invalid session' });
    }
  } catch { return res.status(401).json({ message: 'Invalid or expired session' }); }
  if (await blacklist.findOne({ token })) return res.status(401).json({ message: 'Invalid session' });
  let user;
  try { user = systemOnly ? await users.findById(decoded.userId).select('+systemUser') : await users.findById(decoded.userId); }
  catch (error) {
    if (error.name === 'CastError') return res.status(401).json({ message: 'Invalid session' });
    throw error;
  }
  if (!user) return res.status(401).json({ message: 'Invalid session' });
  if (systemOnly && !user.systemUser) return res.status(403).json({ message: 'System role required' });
  req.user = user;
  req.token = token;
  return next();
}
function authMiddleware(req, res, next) { return authenticate(req, res, next, false); }
function authSystemUserMiddleware(req, res, next) { return authenticate(req, res, next, true); }
module.exports = { authMiddleware, authSystemUserMiddleware, extractToken, cookieWriteAllowed };
