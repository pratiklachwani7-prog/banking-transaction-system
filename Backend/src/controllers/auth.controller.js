const crypto = require('node:crypto');
const users = require('../models/user.model');
const jwt = require('jsonwebtoken');
const blacklist = require('../models/backlist.model');
const { extractToken, cookieWriteAllowed } = require('../middleware/auth.middleware');
const MAX_AGE = 3 * 24 * 60 * 60 * 1000;
function cookieOptions() {
  return { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/', maxAge: MAX_AGE };
}
function credentials(body, registration) {
  if (!body || typeof body.email !== 'string' || typeof body.password !== 'string') return null;
  const email = body.email.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !body.password.length || Buffer.byteLength(body.password, 'utf8') > 72) return null;
  if (registration && (body.password.length < 12 || typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 100)) return null;
  return { email, password: body.password, ...(registration ? { name: body.name.trim() } : {}) };
}
function session(res, user, status) {
  const token = jwt.sign({ userId: String(user._id) }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '3d', jwtid: crypto.randomUUID() });
  res.cookie('token', token, cookieOptions());
  res.set('Cache-Control', 'no-store');
  return res.status(status).json({ user: { _id: user._id, email: user.email, name: user.name }, token });
}
async function userRegisterController(req, res) {
  const input = credentials(req.body, true);
  if (!input) return res.status(400).json({ message: 'Valid email, name and password (12 characters minimum, 72 bytes maximum) required' });
  try {
    const user = await users.create(input);
    return session(res, user, 201);
  } catch (error) {
    if (error.code === 11000) return res.status(422).json({ message: 'Email already registered' });
    throw error;
  }
}
async function userLoginController(req, res) {
  const input = credentials(req.body, false);
  if (!input) return res.status(400).json({ message: 'Valid email and password required' });
  const user = await users.findOne({ email: input.email }).select('+password');
  if (!user || !await user.comparePassword(input.password)) return res.status(401).json({ message: 'Invalid email or password' });
  return session(res, user, 200);
}
async function userLogOutController(req, res) {
  if (!cookieWriteAllowed(req)) return res.status(403).json({ message: 'Cross-origin cookie request rejected' });
  const token = extractToken(req);
  if (token) {
    try {
      jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
      await blacklist.updateOne({ token }, { $setOnInsert: { token } }, { upsert: true });
    } catch (error) {
      if (!['JsonWebTokenError', 'TokenExpiredError', 'NotBeforeError'].includes(error.name) && error.code !== 11000) throw error;
    }
  }
  const { maxAge, ...options } = cookieOptions();
  res.clearCookie('token', options);
  return res.status(200).json({ message: 'User logged out successfully' });
}
async function currentSessionController(req,res) {
  const user=await users.findById(req.user._id).select('+systemUser').lean();
  if(!user)return res.status(401).json({message:'Invalid session'});
  return res.set('Cache-Control','no-store').json({user:{_id:user._id,name:user.name,email:user.email,systemUser:!!user.systemUser}});
}
module.exports = { userRegisterController, userLoginController, userLogOutController, currentSessionController };
