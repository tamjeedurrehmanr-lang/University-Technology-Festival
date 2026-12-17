import { publicUser } from '../services/authService.js';

export function identity(req, res) {
  res.json({ user: publicUser(req.user) });
}
